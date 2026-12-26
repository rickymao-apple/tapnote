import test from 'node:test'
import assert from 'node:assert/strict'
import {arrange,check,context,demo,end,estimate,fresh,freq,keyOf,move,note,progression,protect,quantize,spliceTake,styles,takeNotes,track,ordered,audible} from '../src/core.mjs'
import {eventsFor,transcribe} from '../src/sound.mjs'
import {midi,parseMidi,wav,zip} from '../src/formats.mjs'
import {taskFor,proposals,changes,applyOps} from '../src/assist.mjs'
import {listSongs,persist,removeSong} from '../src/storage.mjs'
test('v1 compatibility and bounds',()=>{
 const p=check({bpm:100,tracks:[{name:'老工程',sound:3,vol:40,notes:[{m:50,t:.125,d:.75}]}]})
 assert.equal(p.tracks[0].notes[0].v,94)
 assert.deepEqual(check(JSON.parse(JSON.stringify(p))),p)
 assert.throws(()=>check({bpm:100,tracks:[]}))
 p.tracks[0].notes[0].t=-1
 assert.throws(()=>check(p))
})
test('tap a phrase at 120 bpm, tune Twinkle without timing edits and restore after quantization',()=>{
 const phrase=[60,60,67,67,69,69,67],events=phrase.map((_,i)=>({m:64,t:i*.5,d:i===6?.91:.416,v:89}))
 const ns=takeNotes(events,120,0,0)
 assert.equal(estimate(events),120)
 const times=ns.map(n=>[n.t,n.d])
 ns.forEach((n,i)=>move([n],.45,phrase[i]-64,true))
 assert.deepEqual(ns.map(n=>n.m),phrase)
 assert.deepEqual(ns.map(n=>[n.t,n.d]),times)
 quantize(ns,.25);assert.equal(ns[0].d,.75)
 quantize(ns,.5);quantize(ns,0);assert.deepEqual(ns.map(n=>[n.t,n.d]),times)
 assert.deepEqual(context(ns,ns[3].id).map(n=>n.m),phrase.slice(1,6))
 assert.equal(context(ns,ns[0].id).length,3)
})
test('insert, layer, overwrite and trim tails',()=>{
 const a=note(60,0,4),b=note(66,4,1),n=note(48,1,2)
 assert.deepEqual(spliceTake([a,b],[n],1,'replace').map(x=>[x.t,x.d]),[[0,1],[1,2],[3,1],[4,1]])
 assert.equal(end(spliceTake([a,b],[n],1,'insert')),7)
 assert.equal(end(spliceTake([a,b],[n],1,'layer')),5)
 assert.equal(a.d,4)
})
test('multiselect movement and resize are constrained',()=>{
 const ns=[note(2,0,1),note(5,2,.5)]
 move(ns,-1,-4);assert.deepEqual(ns.map(n=>[n.m,n.t]),[[0,0],[3,2]])
 move(ns,.75,16,false,'left');assert.equal(ns[1].d,.01)
 move(ns,.25,16,false,'right');assert.equal(ns[0].d,.76)
})
for(let style of styles)test(style+' arrangement preserves manual edits and independent tracks',()=>{
 const p=demo(),a=p.tracks[0]
 const alt=progression(a.notes,2)
 assert.equal(alt.length,8)
 assert.ok(keyOf(a.notes)>=0)
 const q=arrange(p,a.id,style,alt)
 const target=q.tracks.find(x=>x.role==='chord')
 target.notes[0].m=91;protect(target,[target.notes[0]])
 q.tracks.push(track('Manual',10));let after=arrange(q,a.id,'Jazz',progression(a.notes))
 assert.equal(after.tracks[1].notes[0].m,91)
 assert.deepEqual(after.tracks[0],a);assert.deepEqual(after.tracks.find(x=>x.id===q.tracks.at(-1).id),q.tracks.at(-1))
 assert.deepEqual(check(q),q)
})
test('MIDI round trip includes channels, names, pitches, velocities and active time range',()=>{
 let p=demo();let buf=midi(p.tracks,p.bpm)
 const q=parseMidi(buf)
 assert.equal(q.bpm,p.bpm)
 q.tracks.forEach((a,i)=>{
  assert.equal(a.name,p.tracks[i].name);assert.equal(a.sound,p.tracks[i].sound)
  let old=ordered(p.tracks[i].notes)
  ordered(a.notes).forEach((n,j)=>{
   assert.equal(n.m,old[j].m);assert.equal(n.v,old[j].v)
   assert.ok(Math.abs(n.d-old[j].d)<.003)
  })
 })
 assert.throws(()=>parseMidi(buf.slice(0,buf.length-1)))
 assert.throws(()=>parseMidi([0,0,0]))
 p.tracks[1].solo=true;assert.equal(audible(p).length,1)
 const cut=parseMidi(midi(audible(p),p.bpm,1,2))
 assert.equal(cut.tracks.length,1);assert.equal(end(cut.tracks[0].notes),1)
})
test('WAV stereo layout, clipping and ZIP header',async()=>{
 const b=wav({length:3,sampleRate:44100,getChannelData:i=>i?[0,.4,1]:[-2,0,2]})
 assert.equal(b.length,56)
 assert.equal(new DataView(b.buffer).getInt16(44,true),-32767)
 assert.equal(Buffer.from(b).toString('utf8',8,12),'WAVE')
 assert.equal(Buffer.from(await zip([['A.wav',b]]).arrayBuffer()).toString('utf8',0,2),'PK')
})
test('monophonic pitch detection from sampled singing-like tones + silence at 44.1 & 48 kHz',()=>{
 for(let sr of [44100,48000]){
 const m=[57,60,64,67,72],a=new Float32Array(sr*3)
 for(let [j,k] of m.entries())for(let i=0;i<sr*.38;i++){
  let x=2*Math.PI*i*freq(k)/sr
  a[Math.round((j*.55+.1)*sr)+i]=.28*Math.sin(x+.27*Math.sin(i*31/sr))+.12*Math.sin(2*x)+.03*Math.sin(3*x)
 }
 const n=transcribe(a,sr,120)
 assert.deepEqual(n.map(x=>x.m),m)
 assert.ok(Math.abs(n[1].t-1.3)<.09)
 assert.equal(transcribe(new Float32Array(sr),sr,100).length,0)
 }
})
test('AI edit candidates are validated and applied only to selected notes',()=>{
 const p=demo(),old=structuredClone(p),a=p.tracks[0],ids=new Set(a.notes.slice(1,3).map(n=>n.id))
 const task=taskFor(p,a,ids,null,'edit',2,'Pop','test',true)
 assert.equal(task.request.replace.length,2)
 const raw=JSON.stringify({variants:[{tracks:[{sound:0,notes:[[55,3,.1,80],[60,5,.6,81]]}]}]})
 const options=proposals(task,raw),ops=changes(task,options[0])
 assert.equal(ops.length,2)
 const q=applyOps(p,a.id,[ops[0]])
 assert.deepEqual(p,old);assert.equal(q.tracks[0].notes.at(-1).t,a.notes[1].t)
 assert.ok(q.tracks[0].notes.some(n=>n.id===a.notes[2].id))
 assert.throws(()=>proposals(task,raw.replace('55','999')))
 assert.throws(()=>proposals(task,'malformed'))
})
test('AI continuation and accompaniment keep source intact',()=>{
 for(const mode of ['extend','arrange']){
 const p=demo(),a=p.tracks[0],task=taskFor(p,a,new Set(),null,mode,4,'Jazz','continue',false)
 const res=proposals(task,JSON.stringify({variants:[{tracks:[{sound:4,notes:[[72,task.request.from,1,90]]}]}]}))
 const q=applyOps(p,a.id,changes(task,res[0]))
 if(mode==='extend')assert.equal(q.tracks[0].notes.length,a.notes.length+1)
 else assert.equal(q.tracks.length,p.tracks.length+1)
 }
})
test('project history, snapshot isolation and delete in session fallback',async()=>{
 let a=fresh();await persist(a);a.name='v2';await persist(a,true)
 assert.equal(listSongs()[0].versions[0].project.name,'Untitled')
 await removeSong(a.id);assert.equal(listSongs().length,0)
})
test('8192 note project can be serialized, cropped and exported',()=>{
 let q=fresh()
 q.tracks[0].notes=Array.from({length:8192},(_,i)=>note(36+i%48,i*.25,.125))
 assert.equal(eventsFor(q.tracks,120,124).length,16)
 assert.equal(parseMidi(midi(check(q).tracks,110)).tracks[0].notes.length,8192)
})
test('MIDI running status and implicit velocity-zero releases',()=>{
 const bytes=Uint8Array.from([77,84,104,100,0,0,0,6,0,0,0,1,0,96,77,84,114,107,0,0,0,17,0,144,60,100,0,64,97,96,60,0,0,64,0,0,255,47,0])
 const q=parseMidi(bytes)
 assert.deepEqual(q.tracks[0].notes.map(n=>[n.m,n.t,n.d]),[[60,0,1],[64,0,1]])
})
test('malformed JSON and large out-of-range requests do not mutate the song',()=>{
 const p=demo(),original=structuredClone(p)
 for(const k of [null,{},1,[2,3]])assert.throws(()=>check(k))
 const a=p.tracks[0]
 const task=taskFor(p,a,new Set(),null,'extend',2,'Pop','',false)
 assert.throws(()=>proposals(task,'{"variants":[{"tracks":[{"sound":1,"notes":[[64,0,1,100]]}]}]}'))
 assert.deepEqual(p,original)
})
