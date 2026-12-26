export const limit=4096, maxNotes=32000
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
export const round=x=>Math.round(x*100000)/100000
export const uid=()=>globalThis.crypto?.randomUUID?.()??Math.random().toString(36).slice(2)
export const pitchNames='C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')
export const pitch=m=>pitchNames[m%12]+(Math.floor(m/12)-1)
export const freq=m=>440*2**((m-69)/12)
export const colors=['#c4f673','#94bafa','#ffa978','#c69afb','#79e2d2','#ff91ba','#ffe276']
export const voices=[
 ['三角钢琴','Grand piano',0,'Piano','piano'],['电钢琴','Rhodes',4,'Piano'],['木琴','Xylophone',13,'Music4','xylophone'],
 ['风琴','Organ',19,'Piano'],['原声吉他','Acoustic guitar',24,'Guitar','guitar-acoustic'],['电贝斯','Electric bass',33,'Guitar','bass-electric'],
 ['弦乐组','Strings',48,'AudioLines','violin'],['长笛','Flute',73,'Music2','flute'],['合成器','Synth',80,'Waves'],
 ['钟琴','Bells',10,'Bell'],['柔垫','Soft pad',89,'AudioWaveform'],['小提琴','Violin',40,'Music2','violin'],
 ['鼓组','Drums',0,'Drum'],['电吉他','Electric guitar',27,'Guitar','guitar-electric'],['大提琴','Cello',42,'Music4','cello'],
 ['采样','Sampler',0,'FileAudio2']
]
export function track(name,sound=0,vol=74){
 return {id:uid(),name,sound,vol,pan:0,room:12,attack:5,release:180,sustain:0,mute:false,solo:false,notes:[]}
}
export const note=(m,t,d=.5,v=94)=>({id:uid(),m,t:round(t),d:round(d),v})
export const fresh=(name='Untitled',first='Piano')=>({version:2,id:uid(),name,bpm:104,tracks:[track(first)]})
export const ordered=ns=>[...ns].sort((a,b)=>a.t-b.t||a.m-b.m)
export const end=ns=>ns.reduce((x,n)=>Math.max(x,n.t+n.d),0)
export const lengthOf=p=>Math.max(0,...p.tracks.map(a=>end(a.notes)))
export const audible=p=>p.tracks.filter(a=>!a.mute&&(!p.tracks.some(t=>t.solo)||a.solo))
export function check(p) {
 const bad=()=>{throw Error('Invalid Tapnote project')}
 const num=(v,a,b,int=false)=>Number.isFinite(v)&&v>=a&&v<=b&&(!int||Number.isInteger(v))?v:bad()
 if(!p||!Array.isArray(p.tracks)||!p.tracks.length||p.tracks.length>64)bad()
 const seen=new Set()
 function id(x){if(typeof x!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(x)||seen.has(x))x=uid();seen.add(x);return x}
 const q=fresh(String(p.name||'Untitled').slice(0,100))
 q.bpm=num(p.bpm,20,360);q.id=id(p.id)
 q.tracks=p.tracks.map(a=>{
  if(!a||typeof a.name!=='string'||!Array.isArray(a.notes)||a.notes.length>maxNotes)bad()
  const b=track(a.name.slice(0,60),num(a.sound,0,voices.length-1,true),num(a.vol,0,100))
  b.id=id(a.id);b.mute=!!a.mute;b.solo=!!a.solo
  for(let [k,min,max] of [['pan',-100,100],['room',0,100],['attack',0,2000],['release',10,4000],['sustain',0,4000]])b[k]=num(a[k]??b[k],min,max)
  if(a.role&&['chord','bass','arp','drum'].includes(a.role))b.role=a.role
  if(Array.isArray(a.protected))b.protected=a.protected.filter(Number.isInteger).slice(0,1024)
  if(a.sample){
   if(typeof a.sample!=='string'||a.sample.length>16000000||!/^data:audio\/[\w.+-]+;base64,[A-Za-z0-9+/=]+$/.test(a.sample))bad()
   b.sample=a.sample
  }
  b.notes=a.notes.map(n=>{
   const t=num(n.t,0,limit),d=num(n.d,.0001,limit-t+.00001)
   const x={id:id(n.id),m:num(n.m,0,127,true),t,d,v:num(n.v??94,1,127,true)}
   if(n.raw){let rt=num(n.raw.t,0,limit);x.raw={t:rt,d:num(n.raw.d,.0001,limit-rt+.00001)}}
   return x
  })
  return b
 })
 return q
}
export function protect(a,ns){
 if(!a.role)return
 a.protected=[...new Set([...(a.protected||[]),...ns.map(n=>Math.floor(n.t/4))])]
}
export function quantize(ns,grid){
 for(let n of ns){
  n.raw??={t:n.t,d:n.d}
  const {t,d}=n.raw
  n.t=grid?Math.min(limit-grid,round(Math.round(t/grid)*grid)):t
  n.d=grid?round(Math.min(limit-n.t,Math.max(grid,Math.round((t+d)/grid)*grid-n.t))):d
 }
}
export function estimate(ns){
 const ts=ordered(ns).map(n=>n.raw?.t??n.t)
 const gaps=ts.slice(1).map((t,i)=>t-ts[i]).filter(x=>x>.09&&x<3).sort((a,b)=>a-b)
 if(!gaps.length)return null
 let x=60/gaps[Math.floor((gaps.length-1)/2)]
 while(x>175)x/=2
 while(x<74)x*=2
 return Math.round(x)
}
// Entered times are seconds relative to the first tap. Ratios preserve rests.
export function takeNotes(events,bpm,base,grid){
 const ns=events.map(e=>note(e.m,base+e.t*bpm/60,Math.max(.01,e.d*bpm/60),e.v))
 .filter(n=>n.t<=limit-.01)
 for(let n of ns)n.d=Math.min(n.d,limit-n.t)
 quantize(ns,grid)
 return ns
}
export function spliceTake(old,take,base,mode){
 const right=end(take),width=right-base
 if(!take.length)return old
 if(mode==='insert'&&end(old)+width>limit)throw Error('Beat limit')
 const out=[]
 for(let x of old){
  const n=structuredClone(x)
  if(mode==='insert'){
   if(n.t>=base){n.t+=width;if(n.raw)n.raw.t+=width}
   else if(n.t+n.d>base){n.d+=width;delete n.raw}
  }
  if(mode==='replace'&&n.t<right&&n.t+n.d>base){
   const tail=n.t+n.d-right
   if(tail>.001)out.push({...note(n.m,right,tail,n.v)})
   if(n.t>=base-.001)continue
   n.d=base-n.t;delete n.raw
  }
  out.push(n)
 }
 return ordered(out.concat(take))
}
export function context(ns,id,radius=2){
 const sorted=ordered(ns),i=sorted.findIndex(n=>n.id===id)
 return i<0?[]:sorted.slice(Math.max(i-radius,0),i+radius+1)
}
export function move(ns,dt,dm,lock=false,edge=''){
 if(!ns.length)return
 for(let n of ns){
  dm=clamp(dm,-n.m,127-n.m)
  dt=edge==='left'?clamp(dt,-n.t,n.d-.01):edge==='right'?clamp(dt,.01-n.d,limit-n.t-n.d):clamp(dt,-n.t,limit-n.t-n.d)
 }
 for(let n of ns){
  if(!edge)n.m+=dm
  if(lock||!dt)continue
  if(edge!=='right')n.t=round(n.t+dt)
  if(edge)n.d=round(n.d+(edge==='left'?-dt:dt))
  delete n.raw
 }
}
export const scales=[[0,2,4,5,7,9,11],[0,2,3,5,7,8,10]]
export function keyOf(ns){
 let best=-Infinity,key=0
 for(let k=0;k<24;k++){
  const s=ns.reduce((sum,n)=>sum+n.d*(scales[+(k>=12)].includes((n.m+24-k)%12)?((n.m-k)%12===0?1.3:1):-1),0)
  if(s>best){best=s;key=k}
 }
 return key
}
export const chordName=i=>pitchNames[i%12]+(i>=12?'m':'')
export function progression(ns,variant=0){
 const chords=[],k=keyOf(ns),scale=scales[+(k>=12)].map(x=>(x+k)%12)
 for(let t=0;t<end(ns);t+=4){
  let seg=ns.filter(n=>n.t<t+4&&n.t+n.d>t),ranks=[]
  for(let i=0;i<24;i++){
   const tones=[0,i>=12?3:4,7].map(x=>(x+i)%12)
   let score=tones.filter(m=>scale.includes(m)).length*.55
   for(let n of seg){
    const overlap=Math.min(n.t+n.d,t+4)-Math.max(n.t,t),j=tones.indexOf(n.m%12)
    score+=overlap*(j===0?1.25:j<0?-.5:1)*(n.t===t?1.6:1)
   }
   if(chords.length&&[5,7,9,3].includes((i+24-chords.at(-1))%12))score+=.4
   if(i===k)score+=.2
   ranks.push({i,score})
  }
  ranks.sort((a,b)=>b.score-a.score)
  chords.push(ranks[variant&&((t/4+variant)%3!==0)?variant:0].i)
 }
 return chords
}
export const styles=['Pop','Lo-fi','Cinematic','Rock','Classical','R&B','Jazz','Ballad','Groove']
export function arrange(p,melodyId,style,chords,labels=['Chords','Bass','Arpeggio','Drums']){
 const q=structuredClone(p),source=q.tracks.find(a=>a.id===melodyId)
 if(!source||source.role||!source.notes.length)throw Error('Choose a melody track')
 const s=Math.max(0,styles.indexOf(style))
 const spec=[
  [4,5,1,12],[1,5,9,12],[6,14,0,-1],[13,5,13,12],[6,14,0,-1],[1,5,4,12],[0,5,1,12],[10,5,-1,-1],[10,5,1,12]
 ][s]
 const lane=['chord','bass','arp','drum'].map((role,i)=>{
  let a=q.tracks.find(a=>a.role===role)
  if(!a&&spec[i]<0)return null
  if(!a){a=track(labels[i],spec[i],[40,59,37,50][i]);a.role=role;q.tracks.push(a)}
  a.notes=a.notes.filter(n=>a.protected?.includes(Math.floor(n.t/4)))
  if(spec[i]>=0&&!a.protected?.length)a.sound=spec[i]
  return a
 })
 for(let b=0;b<chords.length;b++){
  let c=chords[b],t=4*b,root=c%12,tones=[0,c>=12?3:4,7]
  if([1,5,6].includes(s))tones.push(c>=12?10:11)
  const put=(i,m,x,d,v)=>{
   if(lane[i]&&spec[i]>=0&&!lane[i].protected?.includes(b))lane[i].notes.push(note(m,t+x,Math.min(d,4-x),v))
  }
  let hits=[[0,2.5],[0,1.75,3],[0],[0,1,2,2.5,3],[0,2],[0,.75,2.5],[.5,1.66,3],[0],[0,1.5,2.5]][s]
  hits.forEach((x,j)=>tones.forEach(y=>put(0,48+root+y-(root+y>15?12:0),x,(hits[j+1]??4)-x-.09,j?62:79)))
  ;([2,4,7].includes(s)?[0,2]:[0,1.5,2,3.5]).forEach((x,j)=>put(1,36+root+(j===2?7:0),x,j%2?.4:s===7?1.65:1.2,88))
  for(let j=0;j<8;j++){
   const x=j*.5+(j%2?(s===6?.16:s===1?.07:0):0)
   put(2,60+root+tones[[0,1,2,1,0,2,1,2][j]],x,s===2?.8:.34,55+(j%3)*7)
   put(3,42,x,.09,j%2?36:56)
   if([0,4,s===3?1:7].includes(j))put(3,36,x,.28,100)
   if(j===2||j===6)put(3,38,x,.23,s===1?54:86)
  }
 }
 q.tracks=q.tracks.filter(a=>!a.role||a.notes.length)
 return q
}
export function demo(en=false){
 const q=fresh(en?'Tidal Light':'潮汐微光',en?'Grand piano':'三角钢琴')
 q.bpm=96
 const a=q.tracks[0]
 const phrases=[[64,67,71,69,67,64],[62,64,67,69,67],[60,64,67,72,71,67],[65,69,67,64,62],[64,67,71,74,72,71],[69,67,64,62,60],[62,65,69,72,67,64],[65,64,62,60]]
 phrases.forEach((row,b)=>row.forEach((m,j)=>{
  let ts=row.length===4?[0,.75,1.5,2]:row.length===5?[0,.5,1.5,2,3]:[0,.75,1,1.5,2.5,3]
  a.notes.push(note(m,b*4+ts[j],(ts[j+1]??4)-ts[j]-.07,[104,72,88,98,76,84][j]))
 }))
 let result=arrange(q,a.id,'Pop',[0,7,21,5,0,21,5,0],en?['Acoustic guitar','Electric bass','Bells','Drums']:['原声吉他','电贝斯','钟琴','鼓组'])
 result.tracks.splice(3,1)
 return result
}
