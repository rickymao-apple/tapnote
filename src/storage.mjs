import {check} from './core.mjs'
let db,mem=new Map(),lastKey='tapnote.latest.v2'
const readPref=(key,def='')=>{try{return localStorage.getItem(key)??def}catch{return def}}
const setPref=(key,v)=>{try{localStorage.setItem(key,v)}catch{}}
export async function initStorage(){
 try{
  db=await new Promise((resolve,reject)=>{
   let r=indexedDB.open('tapnote-studio',1)
   r.onupgradeneeded=()=>r.result.createObjectStore('songs',{keyPath:'id'})
   r.onsuccess=()=>resolve(r.result);r.onerror=reject
  })
  for(let entry of await tx('getAll'))mem.set(entry.id,entry)
 }catch{db=null}
 try{
  const latest=mem.get(readPref(lastKey))
  if(latest)return check(latest.project)
  if(!mem.size&&readPref('tapnote.v1'))return check(JSON.parse(readPref('tapnote.v1')))
  if(mem.size)return check(listSongs()[0].project)
 }catch{}
}
function tx(op,value){
 return new Promise((resolve,reject)=>{
  const t=db.transaction('songs',op==='getAll'?'readonly':'readwrite')
  let s=t.objectStore('songs'),r=op==='getAll'?s.getAll():s[op](value)
  t.oncomplete=()=>resolve(r.result);t.onabort=t.onerror=reject
 })
}
export function listSongs(){return [...mem.values()].sort((a,b)=>b.time-a.time)}
export async function persist(p,snapshot=false){
 const old=mem.get(p.id),time=Date.now()
 let versions=old?.versions||[]
 if(old&&(snapshot||time-old.mark>=60000))versions=[{time:old.time,project:old.project},...versions].slice(0,8)
 const entry={id:p.id,project:structuredClone(p),time,versions,mark:versions!==old?.versions?time:old.mark}
 mem.set(p.id,entry);setPref(lastKey,p.id)
 if(!db)return false
 try{await tx('put',entry);return true}catch{return false}
}
export async function removeSong(id){
 if(db)await tx('delete',id)
 mem.delete(id)
}
