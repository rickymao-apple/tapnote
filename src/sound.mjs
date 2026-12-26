import {clamp,voices,freq,limit,note,audible,ordered} from './core.mjs'
import {wav} from './formats.mjs'

export function detect(x,sr=8000){
 let power=0
 for(let y of x)power+=y*y
 if(power/x.length<.00008)return -1
 const max=Math.min(Math.floor(sr/70),x.length>>1),min=Math.floor(sr/1150),scores=[]
 let best=0
 for(let k=min;k<=max;k++){
  let sum=0,div=0
  for(let i=0;i<x.length-k;i++){sum+=x[i]*x[i+k];div+=x[i]**2+x[i+k]**2}
  scores[k]=2*sum/div
  best=Math.max(best,scores[k])
 }
 if(best<.78)return -1
 for(let k=min+1;k<max;k++)if(scores[k]>best*.94&&scores[k]>scores[k-1]&&scores[k]>=scores[k+1]){
  const shift=(scores[k-1]-scores[k+1])/(2*(scores[k-1]+scores[k+1]-2*scores[k])||1)
  return Math.round(69+12*Math.log2(sr/(k+shift)/440))
 }
 return -1
}
export function transcribe(input,sr,bpm,offset=0){
 const step=Math.max(1,Math.floor(sr/8000)),rate=sr/step
 const down=new Float32Array(Math.floor(input.length/step))
 for(let i=0;i<down.length;i++)for(let k=0;k<step;k++)down[i]+=input[i*step+k]/step
 const hop=Math.round(rate*.02),p=[]
 for(let j=0;j+hop*3<=down.length;j+=hop)p.push(detect(down.subarray(j,j+hop*3),rate))
 const stable=p.map((m,i)=>p[i-1]===p[i+1]&&i&&i<p.length-1?p[i-1]:m)
 const ns=[],unit=hop/rate*bpm/60
 for(let i=0;i<stable.length;){
  let j=i+1
  while(j<stable.length&&stable[j]===stable[i])j++
  if(stable[i]>=0&&j-i>=4&&offset+(j+1)*unit<limit)ns.push(note(stable[i],offset+i*unit,(j-i)*unit,93))
  i=j
 }
 return ns
}
let ctx,decoder,mainBus,playingBus,transport,interval
const buffers=new Map(),processing=new Map(),impulses=new WeakMap(),noises=new WeakMap()
export function audio(){
 if(!ctx){
  ctx=new AudioContext({latencyHint:'interactive'})
  mainBus=ctx.createDynamicsCompressor();mainBus.connect(ctx.destination)
 }
 if(ctx.state==='suspended')ctx.resume().catch(()=>{})
 return ctx
}
const family=a=>a.sound===15?a.sample:voices[a.sound][4]
function bytes64(str){let b=atob(str);return Uint8Array.from(b,c=>c.charCodeAt(0)).buffer}
export async function loadVoice(a){
 const key=family(a)
 if(!key||buffers.has(key))return
 if(processing.has(key))return processing.get(key)
 const list=a.sound===15?{60:a.sample.split(',')[1]}:SAMPLES[key]
 if(!list)return
 const todo=Promise.all(Object.entries(list).map(async ([m,s])=>{
  try{
   const b=await (decoder??=new OfflineAudioContext(1,1,44100)).decodeAudioData(bytes64(s))
   const samples=b.getChannelData(0)
   let pos=0,peak=.04
   for(let i=0;i<samples.length;i++){let v=Math.abs(samples[i]);if(v>.003&&!pos)pos=i;if(v>peak)peak=v}
   return {m:+m,b,offset:Math.max(0,pos/b.sampleRate-.004),gain:Math.min(5,.82/peak)}
  }catch{return null}
 })).then(rows=>{let valid=rows.filter(Boolean);if(valid.length)buffers.set(key,valid);processing.delete(key);return valid.length})
 processing.set(key,todo);return todo
}
function noiseFor(c,room=false){
 const map=room?impulses:noises
 if(!map.has(c)){
  const b=c.createBuffer(room?2:1,Math.floor(c.sampleRate*(room?1.7:.46)),c.sampleRate)
  let seed=84
  for(let k=0;k<b.numberOfChannels;k++){
   let s=b.getChannelData(k)
   for(let j=0;j<s.length;j++){
    seed=seed*16807%2147483647
    s[j]=(seed/1073741824-1)*(room?(1-j/s.length)**3:1)
   }
  }
  map.set(c,b)
 }
 return map.get(c)
}
function mixer(c,dest){
 const output=c.createGain();output.connect(dest)
 let verb
 const lanes=new WeakMap()
 return {output,channel(a){
  const prior=lanes.get(a)
  if(prior&&prior.vol===a.vol&&prior.pan===a.pan&&prior.room===a.room)return prior.node
  const pan=c.createStereoPanner(),vol=c.createGain()
  vol.gain.value=a.vol/100;pan.pan.value=a.pan/100;pan.connect(vol);vol.connect(output)
  if(a.room>0){
   if(!verb){verb=c.createConvolver();verb.buffer=noiseFor(c,true);verb.connect(output)}
   const send=c.createGain();send.gain.value=a.room*.006;vol.connect(send);send.connect(verb)
  }
  lanes.set(a,{node:pan,vol:a.vol,pan:a.pan,room:a.room});return pan
 }}
}
function sound(c,mix,a,n,at,duration,cut=false){
 const env=c.createGain(),m=n.m,kit=a.sound===12
 const level=Math.max(.0001,.31*(n.v/110)**1.45)
 const d=kit?(m<=36?.36:m===42?.09:.26):Math.max(.012,duration+(cut?0:a.sustain/1000))
 const atk=Math.min(d/2,Math.max(.003,a.attack/1000)),tail=kit?.035:cut?.015:a.release/1000
 const until=at+d+tail,sources=[]
 env.connect(mix.channel(a))
 env.gain.setValueAtTime(0,at);env.gain.linearRampToValueAtTime(level,at+atk)
 env.gain.exponentialRampToValueAtTime(level*(kit?.002:[1,9].includes(a.sound)?.12:.84),at+d)
 env.gain.linearRampToValueAtTime(0,until)
 function add(s,gain=1,offset=0,filter=null){
  const g=c.createGain();g.gain.value=gain
  if(filter){s.connect(filter);filter.connect(g)}else s.connect(g)
  g.connect(env);if(s.buffer)s.start(at,offset);else s.start(at)
  s.stop(until+.02);sources.push(s)
 }
 function osc(type,hz,v,to=0){
  let o=c.createOscillator();o.type=type;o.frequency.setValueAtTime(hz,at)
  if(to)o.frequency.exponentialRampToValueAtTime(to,at+.13)
  add(o,v)
 }
 const picks=buffers.get(family(a))
 if(kit){
  if(m<=36)osc('sine',146,1.6,44)
  else{
   const snare=m===38||m===40
   if(snare)osc('triangle',210,.66,115)
   let s=c.createBufferSource();s.buffer=noiseFor(c)
   const f=c.createBiquadFilter();f.type='highpass';f.frequency.value=snare?900:6300
   add(s,snare?1.06:.64,0,f)
  }
 }else if(picks?.length){
  const v=picks.reduce((u,x)=>Math.abs(x.m-m)<Math.abs(u.m-m)?x:u)
  const s=c.createBufferSource();s.buffer=v.b;s.playbackRate.value=2**((m-v.m)/12)
  if([6,7,11,14].includes(a.sound)&&v.b.duration>.7){
   s.loop=true;s.loopStart=v.b.duration*.29;s.loopEnd=v.b.duration*.66
  }
  const f=c.createBiquadFilter();f.type='lowpass';f.frequency.value=Math.min(20000,2700+n.v*115)
  add(s,v.gain,v.offset,f)
  if(a.sound===6){let second=c.createBufferSource();second.buffer=v.b;second.playbackRate.value=s.playbackRate.value*.995;add(second,v.gain*.42,v.offset)}
 }else{
  const hz=freq(m)
  osc(a.sound===8?'sawtooth':a.sound===3?'square':a.sound===1?'sine':'triangle',hz,.67)
  osc('sine',hz*(a.sound===9?4.016:a.sound===10?1.005:2),.26)
  osc('sine',hz*(a.sound===1?3.01:a.sound===9?6.02:.997),.14)
 }
 return ()=>{
  const now=c.currentTime
  env.gain.cancelScheduledValues(now);env.gain.setTargetAtTime(0,now,.009)
  sources.forEach(s=>{try{s.stop(now+.05)}catch{}})
 }
}
let monitor
export function preview(a,m,d=.42,v=94){
 let c=audio();loadVoice(a)
 if(!monitor)monitor=mixer(c,mainBus)
 return sound(c,monitor,a,{m,v},c.currentTime,d)
}
export function stop(){
 clearInterval(interval);transport=null
 if(playingBus){
  const bus=playingBus.output;bus.gain.setTargetAtTime(0,ctx.currentTime,.005)
  setTimeout(()=>bus.disconnect(),55);playingBus=null
 }
}
export function position(){
 if(!transport)return null
 const {start,sec,from,to,loop}=transport
 let elapsed=Math.max(0,(ctx.currentTime-start)/sec)
 return {beat:from+(loop?elapsed%(to-from):Math.min(elapsed,to-from)),done:!loop&&elapsed>=to-from}
}
export function eventsFor(tracks,from,to){
 const list=[]
 for(const a of tracks)for(const n of a.notes){
  if(n.t>=to||n.t+n.d<=from)continue
  const t=Math.max(from,n.t)
  list.push({a,n,t,d:Math.min(n.t+n.d,to)-t})
 }
 return list.sort((a,b)=>a.t-b.t)
}
export function play(p,from,to,loop=false,metro=false,startAt=from){
 stop()
 const c=audio(),lanes=audible(p),sec=60/p.bpm
 if(to-from<.01)return
 lanes.forEach(loadVoice)
 const start=c.currentTime+.035-(startAt-from)*sec
 playingBus=mixer(c,mainBus);transport={start,sec,from,to,loop}
 let ev=eventsFor(lanes,from,to)
 if(metro){
  const a={vol:52,room:0,pan:0,sound:9,attack:1,release:20,sustain:0}
  for(let t=Math.ceil(from);t<to;t++)ev.push({a,n:{m:t%4?84:91,v:89},t,d:.09})
  ev.sort((a,b)=>a.t-b.t)
 }
 let i=0,cycle=0,first=true
 function tick(){
  if(!ev.length)return
  let now=c.currentTime
  const period=(to-from)*sec
  if(loop&&now>start+(cycle+1)*period){cycle=Math.floor((now-start)/period);i=0;first=false}
  while(true){
   if(i>=ev.length){if(!loop)break;i=0;cycle++;first=false}
   const {a,n,t,d}=ev[i]
   let at=start+cycle*period+(t-from)*sec
   if(at>now+.125)break
   let skip=first?Math.max(0,(startAt-t)*sec):0
   skip=Math.max(skip,now-at)
   if(d*sec-skip>.001)sound(c,playingBus,a,n,at+skip,d*sec-skip,loop&&t+d>=to-1e-5)
   i++
  }
 }
 tick();interval=setInterval(tick,28)
}
export async function renderAudio(p,tracks,from,to){
 const rate=44100,sec=60/p.bpm
 if((to-from)*sec>600)throw Error('WAV ≤ 10 min')
 await Promise.all(tracks.map(loadVoice))
 const c=new OfflineAudioContext(2,Math.ceil(((to-from)*sec+1.5)*rate),rate)
 const comp=c.createDynamicsCompressor();comp.connect(c.destination)
 const mix=mixer(c,comp)
 for(const {a,n,t,d} of eventsFor(tracks,from,to))sound(c,mix,a,n,(t-from)*sec,d*sec)
 return wav(await c.startRendering())
}
