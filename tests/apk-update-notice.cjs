const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../assets/apk-update-notice.js'),'utf8');
async function run(role,installed,version,safe){
 const status={},link={},box={hidden:true,setAttribute(){},querySelector:s=>s==='strong'?status:link};
 const events={},intervals=[];let prevented=false;
 const context={window:{FastTripAppVersion:{installed:()=>installed},ftCanAutoRefresh:async()=>safe,addEventListener(){}},document:{hidden:false,createElement:()=>box,querySelector:()=>({prepend(){}}),addEventListener(){}},location:{pathname:'/'+role+'/'},navigator:{userAgent:'Android'},fetch:async url=>{assert(url.includes('/updates/'+role+'.json'));return {ok:true,json:async()=>({role,version})}},setInterval:fn=>intervals.push(fn),Date};
 vm.runInNewContext(source,context);await new Promise(setImmediate);await new Promise(setImmediate);
 if(link.onclick)link.onclick({preventDefault(){prevented=true}});
 return {box,status,link,prevented};
}
(async()=>{
 let d=await run('conductor','1.0.21','1.0.22',false);assert(!d.box.hidden);assert(d.prevented);assert(d.link.href.includes('conductor-v1.0.22/FAST-TRIP-Conductor.apk'));
 let p=await run('pasajeros','1.0.17','1.0.18',true);assert(!p.box.hidden);assert(!p.prevented);assert(p.link.href.includes('pasajeros-v1.0.18/FAST-TRIP-Pasajeros.apk'));
 let current=await run('conductor','1.0.22','1.0.22',true);assert(current.box.hidden);
 console.log('PASS role-specific update feed, safe notification during journey, correct release link, no redundant update.');
})().catch(e=>{console.error(e);process.exit(1)});
