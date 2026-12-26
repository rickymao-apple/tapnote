// Run with node test.cjs (Node 18+). DOM and audio are stubs.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const html=fs.readFileSync('rhythm-editor.html','utf8')
const nodes={},noop=()=>{}
function element(){return {style:{setProperty:noop},classList:{add:noop,remove:noop,toggle:noop,contains:()=>false},append:noop,replaceChildren:noop,setAttribute:noop,blur:noop,clientHeight:400,clientWidth:800}}
for(let [,id] of html.matchAll(/ id="(\w+)"/g))nodes[id]=element()
const document={getElementById:id=>nodes[id],createElement:element},window={},localStorage={getItem:noop,setItem:noop}
const cancelAnimationFrame=noop,requestAnimationFrame=noop
let now=0
const performance={now:()=>now}
function channel(){return {connect:x=>x,disconnect:noop,start:noop,stop:noop,frequency:{},gain:{setValueAtTime:noop,linearRampToValueAtTime:noop,exponentialRampToValueAtTime:noop,cancelScheduledValues:noop,setTargetAtTime:noop}}}
class AudioContext{currentTime=0;createDynamicsCompressor=channel;createOscillator=channel;createGain=channel}
eval(html.split('<script>')[1].split('</script>')[0]+ `
$('snap').checked=true
down();now=300;up();now=600;down();now=750;up();finish()
assert.deepEqual(active().notes,[{t:0,m:64,d:.5},{t:1,m:64,d:.25}])
edit('ArrowUp');assert.equal(active().notes[1].m,65)
$('undo').onclick();assert.equal(active().notes[1].m,64)
$('redo').onclick();assert.equal(active().notes[1].m,65)
play();assert(playing);stop()
for(let groove of [0,1]){
 const result=checked(JSON.parse(JSON.stringify(arrange(sample(),groove))))
 assert.deepEqual(result.tracks[0],sample().tracks[0])
 assert.equal(result.tracks.length,3+groove)
 const file=Buffer.from(midi(result.tracks,result.bpm))
 assert.equal(file.toString('ascii',0,4),'MThd')
 assert.equal(file.readUInt16BE(10),3+groove)
 let offset=14
 for(let tr of result.tracks){
 assert.equal(file.toString('ascii',offset,offset+4),'MTrk')
 offset+=8+file.readUInt32BE(offset+4)
 assert.deepEqual([...file.subarray(offset-3,offset)],[255,47,0])
 }
 assert.equal(offset,file.length)
}
assert.throws(()=>checked({bpm:120,tracks:[]}))
console.log('PASS')
`)