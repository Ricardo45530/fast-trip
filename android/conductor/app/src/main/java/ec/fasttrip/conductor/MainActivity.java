package ec.fasttrip.conductor;
import android.Manifest;
import ec.fasttrip.season.LauncherIconReceiver;
import ec.fasttrip.update.DirectUpdates;
import android.app.Activity;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.WebView;
import android.webkit.ValueCallback;
import android.webkit.PermissionRequest;

import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebResourceRequest;
import android.widget.Toast;
public class MainActivity extends Activity {
 private static final int CHOOSE_PHOTO = 41;
 private static final String[] PHOTO_TYPES = {"image/jpeg", "image/png", "image/webp", "application/pdf"};
 private WebView web;
 private volatile boolean foreground=false;
 private boolean notificationAsked=false;
 private class LocationBridge {
  @android.webkit.JavascriptInterface public void announce(String key,String text){runOnUiThread(()->{if(foreground&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))ec.fasttrip.background.TripAudio.announce(MainActivity.this,key,text);});}
  @android.webkit.JavascriptInterface public void start(String token,String key){runOnUiThread(()->{
   boolean ok=false;
   if(foreground&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl()))&&token!=null&&token.length()<16384&&key!=null&&key.length()<4096){
    try{if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED&&!notificationAsked){notificationAsked=true;requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},44);}Intent service=new Intent(MainActivity.this,JourneyLocationService.class).setAction(JourneyLocationService.START).putExtra("token",token).putExtra("apiKey",key);
     if(android.os.Build.VERSION.SDK_INT>=26)startForegroundService(service);else startService(service);ok=true;
    }catch(Exception ignored){}
   }
   final boolean requested=ok;
   if(web!=null)new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(()->{if(web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))web.evaluateJavascript("window.ftNativeGPSResult?.("+(requested&&JourneyLocationService.running())+")",null);},1800);
  });}
  @android.webkit.JavascriptInterface public void refresh(String token){runOnUiThread(()->{if(JourneyLocationService.running()&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl()))&&token!=null&&token.length()<16384){try{startService(new Intent(MainActivity.this,JourneyLocationService.class).setAction(JourneyLocationService.REFRESH).putExtra("token",token));}catch(Exception ignored){}}});}
  @android.webkit.JavascriptInterface public boolean running(){return JourneyLocationService.running();}
  @android.webkit.JavascriptInterface public boolean radioRunning(){return JourneyLocationService.radioRunning();}
  @android.webkit.JavascriptInterface public String radioIdentity(){return JourneyLocationService.radioIdentity();}
  @android.webkit.JavascriptInterface public boolean radioReady(){return JourneyLocationService.radioReady();}
  @android.webkit.JavascriptInterface public void radioConnect(String id){runOnUiThread(()->{if(JourneyLocationService.running()&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl()))&&id!=null&&id.matches("[0-9a-f-]{36}")){try{startService(new Intent(MainActivity.this,JourneyLocationService.class).setAction(JourneyLocationService.RADIO_CONNECT).putExtra("radioToken",id));}catch(Exception ignored){}}});}
  @android.webkit.JavascriptInterface public String radioStartTransmission(boolean urgent){
   if(!foreground)return "channel";
   if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
    runOnUiThread(()->{if(foreground&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},45);});
    return "permission";
   }
   // Validate the trusted page and foreground again on the Activity's UI thread.
   runOnUiThread(()->{if(foreground&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))JourneyLocationService.radioStartTransmission(urgent);});
   return "opening";
  }
  @android.webkit.JavascriptInterface public String radioTransmissionState(){return JourneyLocationService.radioTransmissionState();}
  @android.webkit.JavascriptInterface public void radioStopTransmission(){JourneyLocationService.radioStopTransmission();runOnUiThread(JourneyLocationService::radioStopTransmission);}
  @android.webkit.JavascriptInterface public void radioTalking(boolean active){runOnUiThread(()->{if(web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))JourneyLocationService.radioTalking(active);});}
  @android.webkit.JavascriptInterface public void radioStop(){runOnUiThread(()->{if(JourneyLocationService.running()&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))try{startService(new Intent(MainActivity.this,JourneyLocationService.class).setAction(JourneyLocationService.RADIO_STOP));}catch(Exception ignored){}});}
  @android.webkit.JavascriptInterface public boolean pausedByUser(){return JourneyLocationService.pausedByUser();}
  @android.webkit.JavascriptInterface public void clearManualPause(){if(web!=null&&foreground)JourneyLocationService.clearManualPause();}
  @android.webkit.JavascriptInterface public void stop(){runOnUiThread(()->stopService(new Intent(MainActivity.this,JourneyLocationService.class)));}
 }

 private ValueCallback<Uri[]> photoCallback;
 private PermissionRequest cameraRequest;
 private PermissionRequest microphoneRequest;
 private GeolocationPermissions.Callback locationCallback;
 private String locationOrigin;
 private boolean trusted(Uri uri){return "https".equals(uri.getScheme())&&"ricardo45530.github.io".equals(uri.getHost())&&uri.getPath()!=null&&uri.getPath().startsWith("/fast-trip/conductor/");}

 private boolean openExternal(Uri uri, String packageName) {
  Intent intent = new Intent(Intent.ACTION_VIEW, uri);
  if (packageName != null) intent.setPackage(packageName);
  try {
   startActivity(intent);
   return true;
  } catch (ActivityNotFoundException | SecurityException ignored) {
   return false;
  }
 }

 private boolean navigate(Uri uri) {
  if (trusted(uri)) return false;

  String scheme = uri.getScheme();
  if("https".equals(scheme)&&"github.com".equals(uri.getHost())&&uri.getPath()!=null&&uri.getPath().matches("/Ricardo45530/fast-trip/releases/download/conductor-v[0-9]+\\.[0-9]+\\.[0-9]+/FAST-TRIP-Conductor\\.apk")){
   if(DirectUpdates.requestInstall(this))return true;
  }
  if (("https".equals(scheme) || "intent".equals(scheme))
      && "www.google.com".equals(uri.getEncodedAuthority())
      && "/maps/dir/".equals(uri.getEncodedPath())
      && "1".equals(uri.getQueryParameter("api"))) {
   // Only reuse the Maps directions query. Ignore any intent fragment or extras.
   Uri mapsUrl = uri.buildUpon().scheme("https").fragment(null).build();
   if (!openExternal(mapsUrl, "com.google.android.apps.maps") && !openExternal(mapsUrl, null)) {
    Toast.makeText(this, "No se encontró una aplicación para abrir Google Maps.", Toast.LENGTH_LONG).show();
   }
   return true;
  }
  if ("https".equals(scheme) || "tel".equals(scheme)) openExternal(uri, null);
  return true;
 }

 @Override public void onCreate(Bundle state){
  super.onCreate(state);
  LauncherIconReceiver.refresh(this);web=new WebView(this);web.getSettings().setJavaScriptEnabled(true);web.getSettings().setMediaPlaybackRequiresUserGesture(false);web.getSettings().setDomStorageEnabled(true);web.getSettings().setGeolocationEnabled(true);web.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);web.getSettings().setAllowFileAccess(false);web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  web.addJavascriptInterface(new LocationBridge(),"FastTripLocation");
  web.addJavascriptInterface(new Object(){@android.webkit.JavascriptInterface public String installed(){try{return getPackageManager().getPackageInfo(getPackageName(),0).versionName;}catch(Exception e){return "";}}},"FastTripAppVersion");
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
    return request.isForMainFrame() && navigate(request.getUrl());
   }

   @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
    return navigate(Uri.parse(url));
   }
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
    if (view.getUrl() == null || !trusted(Uri.parse(view.getUrl()))) return false;
    if (photoCallback != null) photoCallback.onReceiveValue(null);
    photoCallback = callback;
    Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
        .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, PHOTO_TYPES);
    try {
     startActivityForResult(picker, CHOOSE_PHOTO);
    } catch (ActivityNotFoundException | SecurityException e) {
     photoCallback = null;
     callback.onReceiveValue(null);
     Toast.makeText(MainActivity.this, "No se pudo abrir el selector de fotos.", Toast.LENGTH_LONG).show();
    }
    return true;
   }
   @Override public void onPermissionRequest(PermissionRequest request) {
    if (web == null || web.getUrl() == null || !trusted(Uri.parse(web.getUrl()))
        || !"https://ricardo45530.github.io".equals(request.getOrigin().toString().replaceAll("/$", ""))
        || request.getResources().length != 1) {
     request.deny();
     return;
    }
    String resource=request.getResources()[0];
    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
     if (!foreground) { request.deny(); return; }
     if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED) {
      request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE}); return;
     }
     if (microphoneRequest!=null || cameraRequest!=null) { request.deny(); return; }
     microphoneRequest=request;
     requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},43);
     return;
    }
    if (!PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) { request.deny(); return; }
    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
     request.grant(request.getResources());
     return;
    }
    if (cameraRequest != null || microphoneRequest != null) { request.deny(); return; }
    cameraRequest = request;
    requestPermissions(new String[]{Manifest.permission.CAMERA},42);
   }
   @Override public void onPermissionRequestCanceled(PermissionRequest request) {
    if (request == cameraRequest) cameraRequest = null;
    if (request == microphoneRequest) microphoneRequest = null;
   }
   @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback callback){
    if(!"https://ricardo45530.github.io".equals(origin.replaceAll("/$",""))||!trusted(Uri.parse(web.getUrl()==null?"":web.getUrl()))){callback.invoke(origin,false,false);return;}
    if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED||checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED){callback.invoke(origin,true,false);return;}
    if(locationCallback!=null)locationCallback.invoke(locationOrigin,false,false);locationOrigin=origin;locationCallback=callback;requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION},40);
   }
  });
  setContentView(web);web.loadUrl("https://ricardo45530.github.io/fast-trip/conductor/?v=pin-20261220");
 }
 @Override protected void onResume() {
  super.onResume();foreground=true;ec.fasttrip.background.TripMonitor.foreground=true;
  DirectUpdates.resume(this);if(web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))web.evaluateJavascript("window.ftResumeJourney?.()",null);
 }

 @Override protected void onPause() {
  foreground=false;ec.fasttrip.background.TripMonitor.foreground=false;JourneyLocationService.radioStopTransmission();JourneyLocationService.radioTalking(false);DirectUpdates.pause();
  if(web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl()))) web.evaluateJavascript("window.ftRadioDriver?.cancelRecording?.()",null);
  super.onPause();
 }

 @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);
  if(request==44&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))web.evaluateJavascript("window.ftResumeJourney?.()",null);
  if (request==43 && microphoneRequest!=null) {
   PermissionRequest pending=microphoneRequest; microphoneRequest=null;
   if (results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED && web!=null && web.getUrl()!=null && trusted(Uri.parse(web.getUrl())) && "https://ricardo45530.github.io".equals(pending.getOrigin().toString().replaceAll("/$",""))) pending.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
   else pending.deny();
  }
  if (request==42 && cameraRequest!=null) {
   PermissionRequest pending=cameraRequest;
   cameraRequest=null;
   if (results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED
       && web!=null && web.getUrl()!=null && trusted(Uri.parse(web.getUrl()))) pending.grant(pending.getResources());
   else pending.deny();
  }
  if(request==40&&locationCallback!=null){boolean allowed=false;for(int result:results)if(result==PackageManager.PERMISSION_GRANTED)allowed=true;locationCallback.invoke(locationOrigin,allowed,false);locationCallback=null;locationOrigin=null;}}
 @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
  super.onActivityResult(requestCode, resultCode, data);
  if (requestCode != CHOOSE_PHOTO || photoCallback == null) return;
  ValueCallback<Uri[]> callback = photoCallback;
  photoCallback = null;
  Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
  Uri[] selection = null;
  if (uri != null && "content".equals(uri.getScheme()) && web != null && web.getUrl() != null
      && trusted(Uri.parse(web.getUrl()))) {
   try {
    String mimeType = getContentResolver().getType(uri);
    if ("image/jpeg".equals(mimeType) || "image/png".equals(mimeType) || "image/webp".equals(mimeType) || "application/pdf".equals(mimeType)) {
     selection = new Uri[]{uri};
    }
   } catch (SecurityException ignored) {}
  }
  callback.onReceiveValue(selection);
 }

 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override protected void onDestroy(){if(microphoneRequest!=null){microphoneRequest.deny();microphoneRequest=null;}if(cameraRequest!=null){cameraRequest.deny();cameraRequest=null;}if(photoCallback!=null){photoCallback.onReceiveValue(null);photoCallback=null;}if(locationCallback!=null)locationCallback.invoke(locationOrigin,false,false);if(web!=null)web.destroy();super.onDestroy();}
}
