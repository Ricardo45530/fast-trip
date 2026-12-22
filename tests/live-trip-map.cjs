const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const state={markers:[],lines:[],removed:0,fit:0};
const fakeMap={
 setView(){return this},invalidateSize(){},fitBounds(){state.fit++},getBounds(){return {contains:()=>true}},panTo(){},remove(){state.removed++}
};
const L={
 map:()=>fakeMap,tileLayer:()=>({addTo(){}}),divIcon:o=>o,
 marker:(position,opts)=>{const node={position,opts,removed:false,bindTooltip(){return this},addTo(){state.markers.push(this);return this},setLatLng(p){this.position=p;return this},setTooltipContent(){return this},getElement(){return null},remove(){this.removed=true}};return node},
 polyline:(trace,opts)=>({trace,opts,addTo(){state.lines.push(this);return this},setLatLngs(t){this.trace=t},remove(){this.removed=true}})
};
const context=vm.createContext({window:{L},L,Date});
vm.runInContext(fs.readFileSync('assets/live-trip-map.js','utf8')+'\nthis.api=liveTripMap;',context);
const api=context.api,canvas={clientWidth:320,hidden:true};
const a={lat:-2.18,lng:-79.89},b={lat:-2.19,lng:-79.88};
const map=api.create(canvas,{defaultCenter:[-2.17,-79.92]});
map.update({status:'accepted',vehicle:a,pickup:b,fresh:true,trail:[b,a]});
assert.equal(canvas.hidden,false);assert.equal(state.markers.length,2);assert.equal(state.lines.length,1);
assert.equal(state.markers[1].opts.icon.html,'🚘');
map.update({status:'accepted',vehicle:b,pickup:b,fresh:true,trail:[b,a,b]});
assert.equal(state.markers.length,2);assert.equal(state.lines[0].trace.length,3);
map.update({status:'in_progress',vehicle:b,fresh:false,trail:[]});
assert.equal(state.lines[0].removed,true);assert.equal(state.markers[0].removed,true);
assert.equal(api.isFresh(new Date().toISOString()),true);
assert.equal(api.isFresh(new Date(Date.now()-121000).toISOString()),false);
assert.equal(api.isFresh(new Date(Date.now()+60000).toISOString()),false);
map.clear();assert.equal(canvas.hidden,true);assert.equal(state.removed,1);
console.log('Shared GPS map: marker reuse, real trace, cleanup, stale timestamps OK');
