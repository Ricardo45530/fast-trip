package ec.fasttrip.conductor;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.os.SystemClock;
import android.util.Base64;
import org.json.*;
import okhttp3.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

/** Journey-scoped receive-only private radio. No microphone, files or persistent audio. */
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
 private WebSocket socket;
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
 private void resetSocket(){WebSocket old=socket;socket=null;open=false;ready=false;joins.clear();joined.clear();releaseAudio();if(old!=null)old.cancel();}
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
    ready=!joined.isEmpty();
    if(lastPacket!=0&&SystemClock.elapsedRealtime()-lastPacket>1000)releaseAudio();
   }
  }catch(Exception ignored){ready=false;lastAuthorized=0;resetSocket();}
 }
 private void message(String text,long received){
  try{
   JSONObject m=new JSONObject(text);String t=m.optString("topic"),event=m.optString("event");JSONObject p=m.optJSONObject("payload");
   if("phx_reply".equals(event)&&joins.containsKey(t)&&Objects.equals(joins.get(t),m.optString("ref"))){
    if(p!=null&&"ok".equals(p.optString("status")))joined.add(t);else{joins.remove(t);joined.remove(t);}ready=!joined.isEmpty();return;
   }
   if("phx_error".equals(event)||"phx_close".equals(event)){joins.remove(t);joined.remove(t);ready=!joined.isEmpty();return;}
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
 void stop(){closed=true;ready=false;lastAuthorized=0;talking=false;try{worker.execute(()->{resetSocket();http.dispatcher().executorService().shutdown();http.connectionPool().evictAll();});}catch(RejectedExecutionException ignored){}worker.shutdown();}
}
