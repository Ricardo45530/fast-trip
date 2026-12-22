/* Trip notices: automatic after ordinary interaction, no notification opt-in required. */
(()=>{'use strict';
 let audio,queue=[],busy=false,seen=new Set(),speech=null;
 function unlock(){try{const C=window.AudioContext||window.webkitAudioContext;if(C){audio??=new C();if(audio.state==='suspended')void audio.resume().catch(()=>{});}}catch{}}
 document.addEventListener('pointerdown',unlock,{passive:true});document.addEventListener('keydown',unlock,{passive:true});
 function chime(){try{if(!audio||audio.state!=='running')return;for(let i=0;i<2;i++){const osc=audio.createOscillator(),gain=audio.createGain(),start=audio.currentTime+i*.18;osc.frequency.value=i?1046:784;gain.gain.setValueAtTime(.16,start);gain.gain.exponentialRampToValueAtTime(.001,start+.15);osc.connect(gain);gain.connect(audio.destination);osc.start(start);osc.stop(start+.16);}}catch{}}
 function next(){if(busy||!queue.length)return;busy=true;const {text,file}=queue.shift();chime();let finished=false;const done=()=>{if(finished)return;finished=true;busy=false;speech=null;next();};
 const fallback=()=>{if(!file){done();return;}try{const a=new Audio(file);a.onended=done;a.onerror=done;a.play().catch(done);setTimeout(done,30000);}catch{done();}};
 setTimeout(()=>{try{if(!window.speechSynthesis||!window.SpeechSynthesisUtterance){fallback();return;}speech=new SpeechSynthesisUtterance(text);speech.lang='es-EC';speech.rate=.93;const voices=speechSynthesis.getVoices();speech.voice=voices.find(v=>v.lang==='es-EC')||voices.find(v=>v.lang.startsWith('es'))||null;speech.onend=done;speech.onerror=fallback;speechSynthesis.speak(speech);setTimeout(done,45000);}catch{fallback();}},380);}
 window.FTTripVoice={announce(key,text,file){if(seen.has(key))return;seen.add(key);if(seen.size>500)seen.clear();queue.push({text,file});next();},replay(text,file){unlock();queue.push({text,file});next();}};
})();
