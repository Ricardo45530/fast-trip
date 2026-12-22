package ec.fasttrip.background;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.Locale;

/** Automatic in-app trip audio, independent of notification permission. */
public final class TripAudio {
 private static final Handler main=new Handler(Looper.getMainLooper());
 private static final ArrayDeque<String> queue=new ArrayDeque<>();
 private static final HashSet<String> seen=new HashSet<>();
 private static TextToSpeech voice;
 private static boolean ready=false,initializing=false,playing=false;
 private static Context app;
 private static long serial=0;
 private TripAudio(){}
 public static void announce(Context ctx,String key,String text){
  if(ctx==null||key==null||!key.matches("(?i)[0-9a-f-]{36}:[a-z-]{2,30}")||text==null||text.trim().isEmpty()||text.length()>1100)return;
  main.post(()->{
   app=ctx.getApplicationContext();SharedPreferences prefs=app.getSharedPreferences("ft_trip_audio_events",Context.MODE_PRIVATE);
   if(seen.contains(key)||prefs.contains(key))return;
   long now=System.currentTimeMillis();SharedPreferences.Editor edit=prefs.edit();
   if(prefs.getAll().size()>300)for(String k:prefs.getAll().keySet())if(now-prefs.getLong(k,0)>86400000L)edit.remove(k);
   edit.putLong(key,now).apply();seen.add(key);if(seen.size()>500)seen.clear();
   queue.add(text);init();next();
  });
 }
 private static void init(){
  if(ready||initializing||voice!=null)return;initializing=true;
  try{voice=new TextToSpeech(app,status->main.post(()->{
   initializing=false;
   if(status==TextToSpeech.SUCCESS&&voice!=null){
    int lang=voice.setLanguage(new Locale("es","EC"));
    if(lang<0)lang=voice.setLanguage(new Locale("es","ES"));
    ready=lang>=0;
    if(ready){
     voice.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
     voice.setSpeechRate(.93f);
     voice.setOnUtteranceProgressListener(new UtteranceProgressListener(){public void onStart(String id){}public void onDone(String id){done(id);}public void onError(String id){done(id);}});
    }
   }
   next();
  }));}catch(Exception e){initializing=false;next();}
  main.postDelayed(()->{if(initializing){initializing=false;next();}},4500);
 }
 private static void done(String id){main.post(()->{if(id.equals("ft-"+serial)){playing=false;next();}});}
 private static void next(){
  if(playing||initializing||queue.isEmpty())return;playing=true;String text=queue.removeFirst();long n=++serial;
  try{ToneGenerator tone=new ToneGenerator(AudioManager.STREAM_MUSIC,75);tone.startTone(ToneGenerator.TONE_PROP_BEEP2,280);main.postDelayed(tone::release,360);}catch(Exception ignored){}
  main.postDelayed(()->{
   if(ready&&voice!=null){try{if(voice.speak(text,TextToSpeech.QUEUE_FLUSH,null,"ft-"+n)==TextToSpeech.SUCCESS){main.postDelayed(()->done("ft-"+n),45000);return;}}catch(Exception ignored){}}
   done("ft-"+n);
  },380);
 }
}
