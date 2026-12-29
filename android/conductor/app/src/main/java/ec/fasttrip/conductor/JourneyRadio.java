package ec.fasttrip.conductor;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.SystemClock;
import android.util.Base64;
import org.json.*;
import okhttp3.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

/** Journey-scoped private two-way radio. Microphone only during explicit foreground transmission; no files or persistent audio. */
final class JourneyRadio {
 private static final String HOST="ftiuzwwshcocvkvtdngm.supabase.co";
 private final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
 private final OkHttpClient http=new OkHttpClient.Builder().connectTimeout(6,TimeUnit.SECONDS).readTimeout(6,TimeUnit.SECONDS).pingInterval(15,TimeUnit.SECONDS).build();
 private final AtomicLong refs=new AtomicLong(), pendingMessages=new AtomicLong();
 private final Map<String,String> joins=new HashMap<>();
 private final Set<String> joined=new HashSet<>();
 private volatile boolean closed=false,ready=false,talking=false;
 private volatile String access;
 private final String api,radioToken;
 private volatile long lastAuthorized=0;
 private volatile WebSocket socket;
 private volatile String txTopic="",txJoin="",txState="idle";
 private volatile AudioRecord recorder;
 private final AtomicLong txGeneration=new AtomicLong();
 private boolean open=false;
 private long lastHeartbeat=0,lastPacket=0;
 private AudioTrack audio;
 private String turn="",topic="";
 private int lastSeq=-1;
 private boolean priority=false;
 JourneyRadio(String access,String api,String radioToken){this.access=access;this.api=api;this.radioToken=radioToken;}
 boolean running(){return !closed;}
 boolean ready(){return !closed&&ready&&SystemClock.elapsedRealtime()-lastAuthorized<16000;}
 String identity(){return radioToken;}
 boolean matches(String id){return radioToken.equals(id);}
 void refresh(String next){if(next==null||next.equals(access)||closed)return;access=next;enqueue(()->{if(open)for(String t:new ArrayList<>(joined))send(t,"access_token",json("access_token",access),nextRef(),joins.get(t));});}
 String transmissionState(){return txState;}
 synchronized String startTransmission(boolean urgent){
  if(!ready()||txTopic.isEmpty())return "channel";
  if("opening".equals(txState)||"talking".equals(txState))return txState;
  final long generation=txGeneration.incrementAndGet();
  final String channel=txTopic,join=txJoin;
  final WebSocket ws=socket;
  txState="opening";talking(true);
  new Thread(()->capture(generation,channel,join,ws,urgent),"FAST-Radio-Mic").start();
  return "opening";
 }
 synchronized void stopTransmission(){
  txGeneration.incrementAndGet();txState="idle";talking(false);
  AudioRecord r=recorder;if(r!=null)try{r.stop();}catch(Exception ignored){}
 }
 private boolean canTransmit(long g,String channel,WebSocket ws){
  return txGeneration.get()==g&&ready()&&ws!=null&&ws==socket&&channel.equals(txTopic);
 }
 private void capture(long g,String channel,String join,WebSocket ws,boolean urgent){
  AudioRecord input=null;String end="idle";
  try{
   if(!canTransmit(g,channel,ws)){end="channel";return;}
   int min=AudioRecord.getMinBufferSize(8000,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT);
   if(min<=0){end="unavailable";return;}
   input=new AudioRecord(MediaRecorder.AudioSource.MIC,8000,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT,Math.max(min,6400));
   synchronized(this){
    if(!canTransmit(g,channel,ws)){end="channel";return;}
    if(input.getState()!=AudioRecord.STATE_INITIALIZED){end="unavailable";return;}
    recorder=input;input.startRecording();
    if(input.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING){end="unavailable";return;}
    txState="talking";
   }
   final String id=UUID.randomUUID().toString();long deadline=SystemClock.elapsedRealtime()+30000;
   byte[] frame=new byte[3200];int pos=0,seq=0;
   while(canTransmit(g,channel,ws)&&SystemClock.elapsedRealtime()<deadline){
    int n=input.read(frame,pos,frame.length-pos);
    if(n<=0){end="unavailable";break;}
    pos+=n;if(pos<frame.length)continue;pos=0;
    if(!canTransmit(g,channel,ws))break;
    if(ws.queueSize()>24000){end="channel";break;}
    JSONObject voice=json("turn",id,"seq",seq++,"priority",urgent,"sender","driver","data",Base64.encodeToString(frame,Base64.NO_WRAP));
    if(!ws.send(json("topic",channel,"event","broadcast","payload",json("type","broadcast","event","ft_voice","payload",voice),"ref",nextRef(),"join_ref",join).toString())){end="channel";break;}
   }
   Arrays.fill(frame,(byte)0);
   if(!canTransmit(g,channel,ws))end="channel";
  }catch(SecurityException e){end="permission";}catch(Exception e){end="unavailable";}
  finally{
   synchronized(this){
    if(recorder==input)recorder=null;
    if(input!=null){try{input.stop();}catch(Exception ignored){}try{input.release();}catch(Exception ignored){}}
    if(txGeneration.get()==g){txState=end;talking(false);}
   }
  }
 }
 private void updateReady(){
  ready=!joined.isEmpty();
  String next=ready?joined.iterator().next():"";
  if(!next.equals(txTopic)&&("opening".equals(txState)||"talking".equals(txState)))stopTransmission();
  txJoin=ready?joins.get(next):"";txTopic=next;
 }
 void talking(boolean value){talking=value;if(value)enqueue(this::releaseAudio);}
 void start(){worker.scheduleWithFixedDelay(this::tick,0,5,TimeUnit.SECONDS);}
 private void enqueue(Runnable r){if(!closed)try{worker.execute(()->{if(!closed)try{r.run();}catch(Exception ignored){}});}catch(RejectedExecutionException ignored){}}
 private String nextRef(){return Long.toString(refs.incrementAndGet());}
 private static JSONObject json(Object... values){JSONObject j=new JSONObject();try{for(int i=0;i<values.length;i+=2)j.put((String)values[i],values[i+1]);}catch(JSONException e){throw new IllegalArgumentException(e);}return j;}
 private static boolean topicValid(String s){return s.matches("ft-radio-live:[0-9a-f-]{36}:[0-9a-f-]{36}");}
 private void send(String t,String event,JSONObject p,String ref,String joinRef){
  if(socket!=null&&open)socket.send(json("topic",t,"event",event,"payload",p,"ref",ref,"join_ref",joinRef==null?JSONObject.NULL:joinRef).toString());
 }
 private void connect(){
  if(closed||socket!=null)return;
  HttpUrl url=new HttpUrl.Builder().scheme("https").host(HOST).addPathSegments("realtime/v1/websocket").addQueryParameter("apikey",api).addQueryParameter("vsn","1.0.0").build();
  Request req=new Request.Builder().url(url).build();
  socket=http.newWebSocket(req,new WebSocketListener(){
   @Override public void onOpen(WebSocket ws,Response response){enqueue(()->{if(ws!=socket)return;open=true;lastHeartbeat=0;});}
   @Override public void onMessage(WebSocket ws,String text){long received=SystemClock.elapsedRealtime();if(text.length()>16000||closed)return;if(pendingMessages.incrementAndGet()>40){pendingMessages.decrementAndGet();return;}enqueue(()->{try{if(ws==socket)message(text,received);}finally{pendingMessages.decrementAndGet();}});}
   @Override public void onClosed(WebSocket ws,int code,String reason){enqueue(()->{if(ws==socket)resetSocket();});}
   @Override public void onFailure(WebSocket ws,Throwable failure,Response response){enqueue(()->{if(ws==socket)resetSocket();});}
  });
 }
 private void resetSocket(){stopTransmission();txTopic="";txJoin="";WebSocket old=socket;socket=null;open=false;ready=false;joins.clear();joined.clear();releaseAudio();if(old!=null)old.cancel();}
 private void tick(){
  if(closed)return;
  try{
   connect();if(!open)return;
   long now=SystemClock.elapsedRealtime();
   if(now-lastHeartbeat>=15000){send("phoenix","heartbeat",new JSONObject(),nextRef(),null);lastHeartbeat=now;}
   String auth=access;
   Request req=new Request.Builder().url("https://"+HOST+"/rest/v1/rpc/ft_radio_live_peers").header("apikey",api).header("Authorization","Bearer "+auth).post(RequestBody.create(json("p_token",radioToken,"p_op","poll").toString(),MediaType.get("application/json"))).build();
   try(Response res=http.newCall(req).execute()){
    if(closed)return;
    if(!res.isSuccessful()||res.body()==null){ready=false;lastAuthorized=0;resetSocket();return;}
    JSONObject result=new JSONObject(res.body().string());
    if(!result.optBoolean("active")){ready=false;lastAuthorized=0;resetSocket();return;}
    lastAuthorized=SystemClock.elapsedRealtime();
    JSONArray peers=result.optJSONArray("peers");Set<String> valid=new HashSet<>();
    if(peers!=null)for(int i=0;i<peers.length();i++){JSONObject p=peers.optJSONObject(i);if(p==null)continue;String t=p.optString("topic");if(topicValid(t)&&t.endsWith(":"+radioToken))valid.add("realtime:"+t);}
    for(String t:new ArrayList<>(joins.keySet()))if(!valid.contains(t)){send(t,"phx_leave",new JSONObject(),nextRef(),joins.get(t));joins.remove(t);joined.remove(t);}
    for(String t:valid)if(!joins.containsKey(t)){
     String ref=nextRef();joins.put(t,ref);
     JSONObject config=json("private",true,"broadcast",json("ack",false,"self",false),"presence",json("enabled",false),"postgres_changes",new JSONArray());
     send(t,"phx_join",json("config",config,"access_token",access),ref,ref);
    }
    updateReady();
    if(lastPacket!=0&&SystemClock.elapsedRealtime()-lastPacket>1000)releaseAudio();
   }
  }catch(Exception ignored){ready=false;lastAuthorized=0;resetSocket();}
 }
 private void message(String text,long received){
  try{
   JSONObject m=new JSONObject(text);String t=m.optString("topic"),event=m.optString("event");JSONObject p=m.optJSONObject("payload");
   if("phx_reply".equals(event)&&joins.containsKey(t)&&Objects.equals(joins.get(t),m.optString("ref"))){
    if(p!=null&&"ok".equals(p.optString("status")))joined.add(t);else{joins.remove(t);joined.remove(t);}updateReady();return;
   }
   if("phx_error".equals(event)||"phx_close".equals(event)){joins.remove(t);joined.remove(t);updateReady();return;}
   if(SystemClock.elapsedRealtime()-received>=700||!ready()||talking||!joined.contains(t)||!"broadcast".equals(event)||p==null||!"ft_voice".equals(p.optString("event")))return;
   JSONObject voice=p.optJSONObject("payload");if(voice==null||!"admin".equals(voice.optString("sender")))return;
   String id=voice.optString("turn"),data=voice.optString("data");int seq=voice.optInt("seq",-1);boolean urgent=voice.optBoolean("priority");
   if(!id.matches("[a-f0-9-]{36}")||seq<0||seq>300||data.length()!=4268)return;
   long now=SystemClock.elapsedRealtime();
   if(now-lastPacket<850&&(!id.equals(turn)||!t.equals(topic))&&(!urgent||priority))return;
   if(!id.equals(turn)||!t.equals(topic)||now-lastPacket>850){releaseAudio();turn=id;topic=t;priority=urgent;}
   if(seq<=lastSeq)return;byte[] bytes=Base64.decode(data,Base64.DEFAULT);if(bytes.length!=3200)return;
   lastSeq=seq;lastPacket=now;
   if(audio==null){
    int min=AudioTrack.getMinBufferSize(8000,AudioFormat.CHANNEL_OUT_MONO,AudioFormat.ENCODING_PCM_16BIT);
    if(min<=0)return;
    audio=new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()).setAudioFormat(new AudioFormat.Builder().setSampleRate(8000).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).setBufferSizeInBytes(Math.max(min,6400)).setTransferMode(AudioTrack.MODE_STREAM).build();
    if(audio.getState()!=AudioTrack.STATE_INITIALIZED){releaseAudio();return;}audio.play();
   }
   // Bounded realtime buffer; discard overflow instead of storing or replaying later.
   int n=audio.write(bytes,0,bytes.length,AudioTrack.WRITE_NON_BLOCKING);if(n<0)releaseAudio();
  }catch(Exception ignored){releaseAudio();}
 }
 private void releaseAudio(){if(audio!=null){try{audio.pause();audio.flush();audio.release();}catch(Exception ignored){}audio=null;}turn="";topic="";lastSeq=-1;lastPacket=0;priority=false;}
 void stop(){stopTransmission();closed=true;ready=false;lastAuthorized=0;talking=false;try{worker.execute(()->{resetSocket();http.dispatcher().executorService().shutdown();http.connectionPool().evictAll();});}catch(RejectedExecutionException ignored){}worker.shutdown();}
}
