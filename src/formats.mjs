import {check,voices,track,fresh,uid,note,end,clamp,limit} from './core.mjs'

export function midi(tracks,bpm,from=0,to=limit){
 const be=n=>[n>>>24,n>>>16&255,n>>>8&255,n&255]
 function vl(n){let a=[n&127];while(n>>=7)a.unshift(128|(n&127));return a}
 const lanes=tracks.filter(a=>a.notes.some(n=>n.t<to&&n.t+n.d>from))
 if(!lanes.length)throw Error('No notes')
 let out=[77,84,104,100,0,0,0,6,0,1,...be(lanes.length).slice(2),1,224],c=0
 for(let [i,a] of lanes.entries()){
  let ch=a.sound===12?9:c++%15
  if(ch>=9&&a.sound!==12)ch++
  const title=[...new TextEncoder().encode(a.name)]
  let data=i?[]:[0,255,81,3,...be(Math.round(60000000/bpm)).slice(1)]
  data.push(0,255,3,...vl(title.length),...title,0,192+ch,voices[a.sound][2],0,176+ch,7,Math.round(a.vol*1.27),0,176+ch,10,Math.round((a.pan+100)*.635))
  let events=[]
  for(let n of a.notes){
   if(n.t>=to||n.t+n.d<=from)continue
   const t=Math.max(0,Math.round((n.t-from)*480)),off=Math.max(t+1,Math.round((Math.min(n.t+n.d,to)-from)*480))
   events.push([t,144+ch,n.m,n.v],[off,128+ch,n.m,0])
  }
  let prev=0
  for(let [t,...msg] of events.sort((a,b)=>a[0]-b[0]||a[1]-b[1])){data.push(...vl(t-prev),...msg);prev=t}
  data.push(0,255,47,0);out.push(77,84,114,107,...be(data.length));out=out.concat(data)
 }
 return new Uint8Array(out)
}
export function parseMidi(bytes,name='MIDI'){
 const b=new Uint8Array(bytes),q=fresh(name);q.tracks=[]
 let i=0,stop=b.length,tempo=false
 function fail(){throw Error('Invalid or unsupported MIDI')}
 const next=()=>i>=stop?fail():b[i++]
 const int=n=>{let v=0;while(n-->0)v=v*256+next();return v}
 function vl(){let v=0;for(let j=0;j<4;j++){let x=next();v=v*128+(x&127);if(!(x&128))return v}fail()}
 if(int(4)!==0x4d546864||int(4)!==6||int(2)>1)fail()
 let count=int(2),ppq=int(2)
 if(!ppq||ppq>=32768||count>512)fail()
 while(count--){
  if(int(4)!==0x4d54726b)fail()
  let size=int(4);stop=i+size;if(stop>b.length)fail()
  let tick=0,run=0,title='',channels={},held={}
  while(i<stop){
   tick+=vl()
   let cmd=next()
   if(cmd===255){
    let type=next(),len=vl(),finish=i+len
    if(finish>stop)fail()
    if(type===3)title=new TextDecoder().decode(b.slice(i,finish)).slice(0,48)
    if(type===81&&len===3&&!tempo){q.bpm=clamp(Math.round(6e7/int(3)),20,360);tempo=true}
    i=finish;continue
   }
   if(cmd===240||cmd===247){const len=vl();i+=len;if(i>stop)fail();continue}
   if(cmd<128){if(!run)fail();cmd=run;i--}
   if(cmd>=240)fail()
   run=cmd
   const ch=cmd&15,mode=cmd>>4,m=next(),v=(mode===12||mode===13)?0:next()
   if(m>127||v>127)fail()
   const a=channels[ch]??=track(title||'MIDI '+(ch+1),ch===9?12:0)
   if(mode===12&&ch!==9)a.sound=Math.max(0,voices.findIndex(x=>x[2]===m))
   if(mode===11&&m===7)a.vol=Math.round(v/1.27)
   if(mode===11&&m===10)a.pan=Math.round(v/.635-100)
   const key=ch+'-'+m
   if(mode===9&&v)(held[key]??=[]).push({tick,v})
   else if(mode===8||mode===9){
    const st=held[key]?.shift()
    if(st)a.notes.push(note(m,st.tick/ppq,Math.max(.001,(tick-st.tick)/ppq),st.v))
   }
  }
  q.tracks.push(...Object.values(channels).filter(a=>a.notes.length))
  stop=b.length
 }
 return check(q)
}
export function wav(buf){
 const len=buf.length,N=44+4*len,b=new ArrayBuffer(N),d=new DataView(b)
 function str(i,s){for(let c of s)d.setUint8(i++,c.charCodeAt(0))}
 const u=(i,n)=>d.setUint32(i,n,true),s=(i,n)=>d.setUint16(i,n,true)
 str(0,'RIFF');u(4,N-8);str(8,'WAVEfmt ');u(16,16);s(20,1);s(22,2);u(24,buf.sampleRate)
 u(28,4*buf.sampleRate);s(32,4);s(34,16);str(36,'data');u(40,N-44)
 for(let ch=0;ch<2;ch++){
  const arr=buf.getChannelData(ch)
  for(let i=0;i<len;i++)d.setInt16(44+4*i+ch*2,Math.round(clamp(arr[i],-1,1)*32767),true)
 }
 return new Uint8Array(b)
}
// A store-only ZIP keeps isolated stems together without requesting many downloads.
export function zip(files){
 const enc=new TextEncoder(),le=n=>[n&255,(n>>>8)&255],long=n=>[...le(n),...le(n>>>16)]
 const table=Array.from({length:256},(_,x)=>{for(let j=0;j<8;j++)x=x&1?(x>>>1)^0xedb88320:x>>>1;return x})
 let pos=0,parts=[],dir=[]
 for(let [name,data] of files){
  let crc=-1
  for(let n of data)crc=table[(crc^n)&255]^(crc>>>8)
  let path=[...enc.encode(name)],h=[20,0,0,8,0,0,0,0,33,0,...long(~crc),...long(data.length),...long(data.length),...le(path.length),0,0]
  let prefix=new Uint8Array([80,75,3,4,...h,...path])
  parts.push(prefix,data);dir.push(80,75,1,2,20,0,...h,0,0,0,0,0,0,0,0,0,0,...long(pos),...path)
  pos+=data.length+prefix.length
 }
 parts.push(new Uint8Array([...dir,80,75,5,6,0,0,0,0,...le(files.length),...le(files.length),...long(dir.length),...long(pos),0,0]))
 return new Blob(parts,{type:'application/zip'})
}
