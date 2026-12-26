// Run the bundled controller against a simulated DOM and Web Audio clock.
// Set TAPNOTE_PAINT=1 with @napi-rs/canvas installed to capture real score pixels.
import {createRequire} from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const need=createRequire(import.meta.url)
let doc={},time=0,aframe,storage={}
let started=0,events=[],next=0,callbacks={},downloaded=0
const noop=()=>{},w=+process.env.ROLL_WIDTH||1020,h=+process.env.ROLL_HEIGHT||472
const mocks=new Proxy({},{get:()=>noop})
class El{
 constructor(id){
  this.id=id;this.style={setProperty:noop};this.classList={add:noop,remove:noop,toggle:noop};this.value='';this.dataset={};this.hidden=false
  this.clientWidth=w;this.clientHeight=id==='detail'?104:h;this.scrollWidth=3600;this.offsetWidth=440;this.offsetHeight=400
  this.firstElementChild={style:{}};this.isConnected=true;this.textContent=''
 }
 set innerHTML(s){
  this.contentRaw=s
  for(const [_,tag,key,attr] of s.matchAll(/<([a-z0-9]+)[^>]*? id="(\w+)"([^>]*)>/gi)){
   const el=doc[key]=new El(key);el.value=attr.match(/value="([^"]*)"/)?.[1]||'';el.checked=attr.includes('checked')
   if(tag==='select')el.value=s.split('id="'+key+'"')[1].split('</select>')[0].match(/value="([^"]*)" selected/)?.[1]||'0'
  }
 }
 get innerHTML(){return this.contentRaw}
 getContext(){
  if(!process.env.TAPNOTE_PAINT)return mocks
  this.c??=need('@napi-rs/canvas').createCanvas(this.clientWidth,this.clientHeight)
  return this.c.getContext('2d')
 }
 click(){return this.onclick?.({target:this,detail:0})}
 append(el){doc[el.id]=el}
 remove(){delete doc[this.id]}
 setPointerCapture(){}
 hasPointerCapture(){return true}
 addEventListener(k,f){this[k+'Cb']=f}
 setAttribute(){}
 select(){} focus(){} blur(){}
 matches(){return false}
 closest(){return null}
 contains(){return true}
 replaceChildren(){}
 getBoundingClientRect(){return {left:0,top:0,bottom:20}}
 showModal(){this.open=true}
 close(){this.open=false;this.closeCb?.()}
}
function node(){
 const param=()=>({setValueAtTime:noop,linearRampToValueAtTime:noop,exponentialRampToValueAtTime:noop,cancelScheduledValues:noop,setTargetAtTime:noop})
 return {gain:param(),pan:param(),frequency:param(),playbackRate:param(),connect:x=>x,disconnect:noop,start:t=>{events.push(t);started++},stop:noop}
}
class Audio{
 get currentTime(){return time/1000}
 sampleRate=44100
 createDynamicsCompressor=node;createStereoPanner=node;createGain=node;createOscillator=node;createBiquadFilter=node;createBufferSource=node;createConvolver=node
 createBuffer(n,l){return {getChannelData:()=>new Float32Array(l)}}
 async decodeAudioData(){return {getChannelData:()=>new Float32Array([.2,.3]),duration:1}}
 async startRendering(){return {getChannelData:()=>new Float32Array(12),length:12,sampleRate:44100}}
}
const template=fs.readFileSync(new URL('../src/shell.html',import.meta.url),'utf8')
for(let [,k] of template.matchAll(/ id="(\w+)"/g))doc[k]=new El(k)
const body=new El('body'),root=new El('html')
const document={body,documentElement:root,getElementById:id=>doc[id],createElement:()=>new El(),addEventListener:noop}
const window={addEventListener:noop,devicePixelRatio:1}
const sandbox={console,window,document,innerWidth:w+236,innerHeight:h+300,performance:{now:()=>time},localStorage:{getItem:k=>storage[k],setItem:(k,v)=>storage[k]=v},crypto:globalThis.crypto,structuredClone,TextEncoder,TextDecoder,Blob,atob,AudioContext:Audio,OfflineAudioContext:Audio,ResizeObserver:class{observe(){}},requestAnimationFrame:f=>{aframe=f},setInterval:f=>{callbacks[++next]=f;return next},clearInterval:i=>delete callbacks[i],setTimeout:noop,clearTimeout:noop,URL:{createObjectURL:()=>{downloaded++;return 'blob:test'}},location:{protocol:'file:'}}
const path=new URL('../src/',import.meta.url)
const modules=['core','formats','sound','assist','storage','app'].map(m=>fs.readFileSync(new URL(m+'.mjs',path),'utf8').replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n')
const code='const ICONS='+fs.readFileSync(new URL('icons.json',path))+",SAMPLES={piano:{60:'AAA='}};\n"+modules
const engine=vm.createContext(sandbox),run=s=>vm.runInContext(s,engine)
run(code)
await new Promise(r=>setImmediate(r))
const key=(k,rest={})=>{engine.keyEvt={target:doc.roll,key:k,code:k===' '?'Space':'Key',preventDefault:noop,...rest};run('shortcuts(keyEvt)')}
const pointer=(x,y)=>({clientX:x,clientY:y,currentTarget:doc.roll,pointerId:1,preventDefault:noop,target:doc.roll})
test('boot, render piano roll and inspect all icon references',()=>{
 assert.equal(doc.toast.textContent,'')
 assert.match(doc.header.innerHTML,/Tapnote/)
 for(const el of ['tools','tracks','transport','header','bottom'])assert.doesNotMatch(doc[el].innerHTML,/undefined/)
 if(process.env.TAPNOTE_PAINT)for(const k of ['roll','detail'])fs.writeFileSync('../work/'+k+w+'.png',doc[k].c.toBuffer('image/png'))
 doc.pro.click();assert.ok(doc.room);doc.simple.click()
 doc.lang.click();assert.match(doc.tools.innerHTML,/Find melody/);doc.lang.click()
})
test('new project, play tap events, finish, lock timing, edit, undo and redo',()=>{
 run('switchTo(fresh())')
 for(let j=0;j<7;j++){time=j*500;key(' ');time+=300;run('tapUp()')}
 key('Enter')
 assert.equal(run('current().notes.length'),7)
 const original=run('JSON.stringify(current().notes.map(n=>[n.t,n.d]))')
 key('f');key('ArrowRight');key('ArrowUp')
 assert.equal(run('current().notes[1].m'),65)
 assert.equal(run('JSON.stringify(current().notes.map(n=>[n.t,n.d]))'),original)
 key('z',{metaKey:true});assert.equal(run('current().notes[1].m'),64)
 key('z',{metaKey:true,shiftKey:true});assert.equal(run('current().notes[1].m'),65)
 key('Enter',{shiftKey:true});assert.equal(run('playKind'),'context')
 assert.ok(started>7)
 doc.stop.click();key('f')
})
test('pointer draw, select, resize, transpose, copy/paste and velocity',()=>{
 const el=doc.roll
 el.onpointerdown(pointer(520,134));el.onpointermove(pointer(626,134));el.onlostpointercapture()
 assert.equal(run('current().notes.length'),8)
 const old=run('selected()[0].m')
 el.onpointerdown(pointer(531,134));el.onpointermove(pointer(549,112));el.onlostpointercapture()
 assert.equal(run('selected()[0].m'),old+1)
 const length=run('selected()[0].d'),r=run('xx(selected()[0].t+selected()[0].d)')
 el.onpointerdown(pointer(r-3,112));el.onpointermove(pointer(r+32,112));el.onlostpointercapture()
 assert.ok(run('selected()[0].d')>length)
 key('c',{ctrlKey:true});run('seek(12)');key('v',{ctrlKey:true})
 assert.equal(run('current().notes.length'),9)
 const pt={...pointer(run('xx(12)+3'),64),currentTarget:doc.detail}
 doc.detail.onpointerdown(pt);doc.detail.onlostpointercapture()
 assert.ok(run('selected()[0].v')<70)
})
test('loop and audio clock remain aligned across simulated one-hour transport with live edits',()=>{
 run('seek(0); loopRange=[0,4];loop=true;startPlay()')
 time+=3600000;for(let fn of Object.values(callbacks))fn()
 aframe()
 assert.ok(Math.abs(run('position().beat')-((3600-.035)*104/60)%4)<.0001)
 key('ArrowUp');assert.ok(run('position()'));assert.ok(events.every(Number.isFinite))
 doc.stop.click();run('loopRange=null;loop=false')
})
test('dialogs, backing, settings, export and AI compare/reject/accept',async()=>{
 doc.arrange.click();assert.ok(doc.chords)
 await doc.ok.click();assert.equal(run('p.tracks.length'),5)
 doc.prefs.click();assert.ok(doc.provider);await doc.ok.click()
 doc.assist.click();assert.ok(doc.prompt);doc.dismiss.click()
 doc.export.click();await doc.ok.click();assert.equal(downloaded,1)
 doc.export.click();doc.format.value='wav';await doc.ok.click();assert.equal(downloaded,2)
 run("const job=taskFor(p,current(),sel,null,'extend',2,'Pop','',false),alts=[[{notes:[note(50,job.request.from,.5)]}]];review(job,alts,0)")
 assert.equal(run('current().notes.length'),9)
 doc.original.click();doc.candidate.click();doc.reject.click()
 assert.equal(run('current().notes.length'),9)
 run('review(job,alts,0)');doc.accept.click()
 assert.equal(run('current().notes.length'),10)
})
test('track management, effects and history',async()=>{
 doc.addTrack.click();doc.menu4.click()
 assert.equal(run('current().sound'),4)
 doc.pro.click();doc.room.onchange({target:{value:68}})
 assert.equal(run('current().room'),68)
 run('historyDialog()');await doc.snapshot.click();assert.ok(doc.version0)
 doc.dismiss.click()
})
test('pointer capture on the stable rail survives arming and repeated short taps',()=>{
 run("switchTo(demo());pristineDemo=true;recMode='append'")
 doc.tap.onpointerdown(pointer(0,0));time+=320
 doc.transport.pointerupCb({pointerId:1})
 doc.tap.onpointerdown(pointer(0,0));time+=120
 doc.transport.pointercancelCb({pointerId:1})
 run("finishTake()")
 assert.equal(run('current().notes.length'),2)
 assert.equal(run('p.tracks.length'),1)
 assert.equal(run('held'),null)
 assert.equal(run('current().notes[0].t'),0)
 assert.ok(run('current().notes[0].d>current().notes[1].d'))
})
test('recording from Find mode captures notes instead of only auditioning',()=>{
 key('f');doc.record.click();key(' ');time+=120;run('tapUp()');key('Enter')
 assert.equal(run('current().notes.length'),3)
 assert.equal(run('mode'),'tap')
})
test('a selected AI change can be excluded before accepting the remaining edit',()=>{
 run("const twoEdits=taskFor(p,current(),new Set(),null,'edit',4,'Pop','',true);const options2=[[{notes:current().notes.map(n=>note(n.m+1,n.t,n.d,n.v))}]];review(twoEdits,options2,0)")
 doc.op0.onchange({target:{checked:false}})
 doc.accept.click()
 assert.equal(run('current().notes.filter(n=>n.m===64).length'),1)
 assert.equal(run('current().notes.filter(n=>n.m===65).length'),2)
})
test('four-bar AI retry keeps draft, shows TLS issue and previews valid answer',async()=>{
 sandbox.location={protocol:'http:',hostname:'127.0.0.1'}
 sandbox.AbortController=AbortController
 run("switchTo(demo());api={};aiDialog()")
 doc.aiMode.value='extend';doc.bars.value='4';doc.prompt.value='忧伤一点';doc.aiStyle.value='Jazz'
 await doc.ok.click()
 doc.url.value='https://api.openai.com/v1/chat/completions'
 doc.provider.value='OpenAI';doc.model.value='gpt-4.1-mini';doc.secret.value='example-test-key'
 await doc.ok.click()
 assert.equal(doc.prompt.value,'忧伤一点');assert.equal(doc.aiMode.value,'extend')
 assert.equal(doc.bars.value,'4');assert.equal(doc.aiStyle.value,'Jazz')
 let sent,attempts=0
 sandbox.fetch=async(url,request)=>{
  assert.equal(url,'/compose')
  sent=JSON.parse(request.body);attempts++
  if(attempts===1)return {ok:false,status:502,json:async()=>({error:{source:'network',kind:'certificate',verify_code:20}})}
  const text=JSON.stringify({variants:[{tracks:[{sound:0,notes:[[60,sent.task.from,1,86]]}]}]})
  return {ok:true,status:200,json:async()=>({text})}
 }
 await doc.ok.click()
 assert.equal(sent.model,'gpt-4.1-mini');assert.equal(sent.task.prompt,'忧伤一点')
 assert.equal(sent.task.mode,'extend');assert.ok(Math.abs(sent.task.to-sent.task.from-16)<1e-6)
 assert.match(doc.inlineError.textContent,/certificate/);assert.equal(doc.ok.disabled,false)
 assert.equal(run('altView'),null)
 await doc.ok.click();assert.ok(run('altView'));assert.equal(attempts,2)
 doc.reject.click()
})
test('model status, invalid local input, timeout and legacy server have distinct messages',()=>{
 const describe=(source,kind,extra={},n=502)=>{
  sandbox.diagnostic={error:{source,kind,...extra}}
  return run("composeError("+n+",diagnostic,'OpenAI',false)")
 }
 assert.match(describe('provider','provider_http',{status_code:403,code:'insufficient_permissions'}),/403.*insufficient_permissions/)
 assert.match(describe('provider','provider_http',{status_code:429,code:'insufficient_quota'}),/余额/)
 assert.match(describe('network','timeout'),/超时/)
 assert.match(describe('local','key',{},400),/密钥/)
 assert.match(run("composeError(400,{},'OpenAI',false)"),/旧版/)
})
