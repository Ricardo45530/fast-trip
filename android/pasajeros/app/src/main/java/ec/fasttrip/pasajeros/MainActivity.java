package ec.fasttrip.pasajeros;

import android.Manifest;
import ec.fasttrip.season.LauncherIconReceiver;
import ec.fasttrip.update.DirectUpdates;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.view.WindowInsets;
import android.window.OnBackInvokedDispatcher;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceError;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

public class MainActivity extends Activity {
 private static final String HOME="https://ricardo45530.github.io/fast-trip/pasajeros/?app=1.0.7";
 private WebView web;
 private boolean foreground=false,notificationAsked=false;
 private final java.util.concurrent.ThreadPoolExecutor geocodeWorker=new java.util.concurrent.ThreadPoolExecutor(1,1,0L,java.util.concurrent.TimeUnit.MILLISECONDS,new java.util.concurrent.ArrayBlockingQueue<>(1),new java.util.concurrent.ThreadPoolExecutor.AbortPolicy());
 private boolean validGeocodeId(String id){return id!=null&&id.matches("[0-9a-f-]{36}");}
 private void deliverGeocode(String id,org.json.JSONArray results){runOnUiThread(()->{if(web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))web.evaluateJavascript("window.ftNativeGeocodeResult?.("+org.json.JSONObject.quote(id)+","+results.toString()+")",null);});}
 private org.json.JSONArray addresses(java.util.List<android.location.Address> values){
  org.json.JSONArray result=new org.json.JSONArray();if(values==null)return result;
  for(android.location.Address item:values){
   try{
    if(item==null||!item.hasLatitude()||!item.hasLongitude()||!"EC".equalsIgnoreCase(item.getCountryCode()))continue;
    double lat=item.getLatitude(),lng=item.getLongitude();if(!Double.isFinite(lat)||!Double.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)continue;
    String label=item.getMaxAddressLineIndex()>=0?item.getAddressLine(0):null;
    String name=item.getFeatureName(),street=item.getThoroughfare();
    if(label==null||label.trim().isEmpty())label=name;if(label==null||label.trim().isEmpty())continue;
    result.put(new org.json.JSONObject().put("lat",lat).put("lng",lng).put("name",name==null?"":name).put("street",street==null?"":street).put("label",label));
    if(result.length()>=5)break;
   }catch(Exception ignored){}
  }return result;
 }
 @SuppressWarnings("deprecation")
 private void geocode(String id,String query,Double lat,Double lng){
  if(!validGeocodeId(id)||!foreground||web==null||web.getUrl()==null||!trusted(Uri.parse(web.getUrl())))return;
  if(!android.location.Geocoder.isPresent()){deliverGeocode(id,new org.json.JSONArray());return;}
  try{geocodeWorker.execute(()->{
   try{android.location.Geocoder coder=new android.location.Geocoder(MainActivity.this,new java.util.Locale("es","EC"));
    java.util.List<android.location.Address> values;
    if(lat!=null&&lng!=null)values=coder.getFromLocation(lat,lng,1);
    else values=coder.getFromLocationName(query+", Ecuador",5,-3.5,-81.5,-0.5,-78.0);
    deliverGeocode(id,addresses(values));
   }catch(Exception ignored){deliverGeocode(id,new org.json.JSONArray());}
  });}catch(java.util.concurrent.RejectedExecutionException ignored){deliverGeocode(id,new org.json.JSONArray());}
 }
 private class TripBridge {
  @android.webkit.JavascriptInterface public void announce(String key,String text){runOnUiThread(()->{if(foreground&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))ec.fasttrip.background.TripAudio.announce(MainActivity.this,key,text);});}
  @android.webkit.JavascriptInterface public void searchGeocode(String id,String query){if(query==null||query.trim().length()<3||query.length()>250)return;runOnUiThread(()->geocode(id,query.trim(),null,null));}
  @android.webkit.JavascriptInterface public void reverseGeocode(String id,double lat,double lng){if(!Double.isFinite(lat)||!Double.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return;runOnUiThread(()->geocode(id,null,lat,lng));}

  @android.webkit.JavascriptInterface public void start(String token,String key,String trip){runOnUiThread(()->{if(!foreground||web==null||web.getUrl()==null||!trusted(Uri.parse(web.getUrl()))||token==null||token.length()>16384||key==null||key.length()>4096||trip==null||trip.length()!=36)return;try{if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED&&!notificationAsked){notificationAsked=true;requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},44);}Intent service=new Intent(MainActivity.this,PassengerTripService.class).setAction(PassengerTripService.START).putExtra("token",token).putExtra("apiKey",key).putExtra("tripId",trip);if(Build.VERSION.SDK_INT>=26)startForegroundService(service);else startService(service);}catch(Exception ignored){}});}
  @android.webkit.JavascriptInterface public void refresh(String token){runOnUiThread(()->{if(PassengerTripService.running()&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl()))&&token!=null&&token.length()<16384)try{startService(new Intent(MainActivity.this,PassengerTripService.class).setAction(PassengerTripService.REFRESH).putExtra("token",token));}catch(Exception ignored){}});}
  @android.webkit.JavascriptInterface public boolean running(){return PassengerTripService.running();}
  @android.webkit.JavascriptInterface public void stop(){runOnUiThread(()->stopService(new Intent(MainActivity.this,PassengerTripService.class)));}
 }
 private android.webkit.ValueCallback<Uri[]> fileCallback;
 private GeolocationPermissions.Callback locationCallback;
 private String locationOrigin;
 private PermissionRequest cameraRequest;
 private boolean trusted(Uri uri){return "https".equals(uri.getScheme()) && "ricardo45530.github.io".equals(uri.getHost()) && uri.getPath()!=null && uri.getPath().startsWith("/fast-trip/pasajeros/");}
 @Override public void onCreate(Bundle state){
  super.onCreate(state);
  LauncherIconReceiver.refresh(this);
  getWindow().setStatusBarColor(0xff090b0d);getWindow().setNavigationBarColor(0xff090b0d);
  web=new WebView(this);web.addJavascriptInterface(new TripBridge(),"FastTripPassenger");WebSettings settings=web.getSettings();
  settings.setJavaScriptEnabled(true);settings.setMediaPlaybackRequiresUserGesture(false);settings.setDomStorageEnabled(true);settings.setGeolocationEnabled(true);
  settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return navigate(request.getUrl());}
   @Override public boolean shouldOverrideUrlLoading(WebView view,String url){return navigate(Uri.parse(url));}
   @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError error){
    if(request.isForMainFrame()){view.loadDataWithBaseURL(null,"<html lang='es'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='background:#090b0d;color:#e8c477;font:18px sans-serif;padding:36px'><h2>FAST TRIP</h2><p>No se pudo conectar. Revisa tu señal y vuelve a intentar.</p><a style='color:#e8c477' href='"+HOME+"'>Volver a intentar</a></body></html>","text/html","UTF-8",null);}
   }
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView view,android.webkit.ValueCallback<Uri[]> callback,FileChooserParams params){
    if(view.getUrl()==null||!trusted(Uri.parse(view.getUrl())))return false;
    if(fileCallback!=null)fileCallback.onReceiveValue(null);fileCallback=callback;
    try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/jpeg","image/png","image/webp","application/pdf"}),43);}catch(Exception e){fileCallback=null;callback.onReceiveValue(null);}return true;
   }
   @Override public void onPermissionRequest(PermissionRequest request){runOnUiThread(()->{
    if(!trusted(Uri.parse(web.getUrl()==null?"":web.getUrl())) || !"https://ricardo45530.github.io".equals(request.getOrigin().toString().replaceAll("/$",""))){request.deny();return;}
    boolean video=false;for(String resource:request.getResources())if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource))video=true;
    if(!video){request.deny();return;}
    if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED){request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});return;}
    if(cameraRequest!=null)cameraRequest.deny();cameraRequest=request;requestPermissions(new String[]{Manifest.permission.CAMERA},41);
   });}
   @Override public void onPermissionRequestCanceled(PermissionRequest request){if(cameraRequest==request)cameraRequest=null;}

   @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback callback){
    if(!"https://ricardo45530.github.io".equals(origin) && !"https://ricardo45530.github.io/".equals(origin)){callback.invoke(origin,false,false);return;}
    if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED){callback.invoke(origin,true,false);return;}
    if(locationCallback!=null)locationCallback.invoke(locationOrigin,false,false);
    locationOrigin=origin;locationCallback=callback;
    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION},40);
   }
  });
  if(Build.VERSION.SDK_INT>=30){
   getWindow().setDecorFitsSystemWindows(false);
   web.setOnApplyWindowInsetsListener((view,insets)->{
    android.graphics.Insets bars=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
    view.setPadding(bars.left,bars.top,bars.right,bars.bottom);
    return insets;
   });
  }
  if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::handleBack);
  web.addJavascriptInterface(new Object(){@android.webkit.JavascriptInterface public String installed(){try{return getPackageManager().getPackageInfo(getPackageName(),0).versionName;}catch(Exception e){return "";}}},"FastTripAppVersion");
  setContentView(web);web.requestApplyInsets();web.loadUrl(HOME);
 }
 private boolean navigate(Uri uri){
  if(trusted(uri))return false;
  // Un enlace de actualización jamás debe abrir el panel ni el paquete de otro rol.
  String host=uri.getHost(),path=uri.getPath();
  if("https".equals(uri.getScheme())&&"github.com".equals(host)&&path!=null&&path.startsWith("/Ricardo45530/fast-trip/releases")){
   if(path.matches("/Ricardo45530/fast-trip/releases/download/pasajeros-v[0-9]+\\.[0-9]+\\.[0-9]+/FAST-TRIP-Pasajeros\\.apk")){
    if(DirectUpdates.requestInstall(this))return true;
    // Versiones sin actualizador nativo: conservar exclusivamente el enlace del APK de Pasajeros.
   }else{
    Toast.makeText(this,"Esta aplicación solo admite actualizaciones de FAST TRIP Pasajeros.",Toast.LENGTH_LONG).show();return true;
   }
  }
  if("https".equals(uri.getScheme())&&"ricardo45530.github.io".equals(host)&&path!=null&&(path.equals("/fast-trip")||path.equals("/fast-trip/")||path.equals("/fast-trip/index.html")||path.startsWith("/fast-trip/conductor")||path.startsWith("/fast-trip/admin"))){
   Toast.makeText(this,"Estás en FAST TRIP Pasajeros.",Toast.LENGTH_SHORT).show();return true;
  }
  String scheme=uri.getScheme();
  if("https".equals(scheme)||"mailto".equals(scheme)||"tel".equals(scheme)){
   try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(ActivityNotFoundException e){Toast.makeText(this,"No hay una aplicación disponible para abrir este enlace.",Toast.LENGTH_LONG).show();}
  }
  return true;
 }
 @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){
  super.onRequestPermissionsResult(request,permissions,results);
  if(request==41 && cameraRequest!=null){if(results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED)cameraRequest.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});else cameraRequest.deny();cameraRequest=null;}
  if(request==40 && locationCallback!=null){boolean allowed=false;for(int result:results)if(result==PackageManager.PERMISSION_GRANTED)allowed=true;locationCallback.invoke(locationOrigin,allowed,false);locationCallback=null;locationOrigin=null;}
 }
 @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request!=43||fileCallback==null)return;android.webkit.ValueCallback<Uri[]> cb=fileCallback;fileCallback=null;Uri uri=result==RESULT_OK&&data!=null?data.getData():null;Uri[] selected=null;if(uri!=null&&"content".equals(uri.getScheme())&&web!=null&&web.getUrl()!=null&&trusted(Uri.parse(web.getUrl())))try{String mime=getContentResolver().getType(uri);if("image/jpeg".equals(mime)||"image/png".equals(mime)||"image/webp".equals(mime)||"application/pdf".equals(mime))selected=new Uri[]{uri};}catch(Exception ignored){}cb.onReceiveValue(selected);}
 @Override public void onBackPressed(){handleBack();}
 private void handleBack(){
  web.evaluateJavascript("(function(){var d=document.getElementById('actionDialog');if(d&&d.open){d.close();return true;}if(typeof activeScreen!=='undefined' && activeScreen!=='welcome' && activeScreen!=='reset'){screen('welcome');return true;}return false;})()",result->{if(!"true".equals(result)){if(web.canGoBack())web.goBack();else finish();}});
 }
 @Override protected void onResume(){super.onResume();foreground=true;ec.fasttrip.background.TripMonitor.foreground=true;DirectUpdates.resume(this);if(web!=null)web.evaluateJavascript("if(typeof currentUser!=='undefined' && currentUser && typeof loadTrips==='function')loadTrips();",null);}
 @Override protected void onPause(){foreground=false;ec.fasttrip.background.TripMonitor.foreground=false;DirectUpdates.pause();if(web!=null)web.evaluateJavascript("if(typeof passengerFlow!=='undefined')passengerFlow.stopCamera();",null);super.onPause();}
 @Override protected void onDestroy(){geocodeWorker.shutdownNow();if(fileCallback!=null){fileCallback.onReceiveValue(null);fileCallback=null;}if(cameraRequest!=null)cameraRequest.deny();if(locationCallback!=null)locationCallback.invoke(locationOrigin,false,false);if(web!=null){web.stopLoading();web.destroy();}super.onDestroy();}
}
