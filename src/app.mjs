// UI controller. build.py puts the native modules into one lexical scope for file:// use.
const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
let en=readPref('tapnote.language')==='en',pro=readPref('tapnote.pro')==='yes',busy=false
const tr=(cn,eng)=>en?eng:cn
const icon=name=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">'+ICONS[name]+'</svg>'
const btn=(id,i,label,cls='',only=false,tail='')=>'<button type="button" id="'+id+'" class="'+(only?'icon ':'')+cls+'" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+(i?icon(i):'')+(only?'':'<span>'+esc(label)+'</span>')+tail+'</button>'
const ib=(id,i,label,cls='')=>btn(id,i,label,cls,true)
const sep='<i class="sep"></i>',space='<span class="grow"></span>'
const opts=(list,value)=>list.map((item,i)=>{let [v,l]=Array.isArray(item)?item:[i,item];return '<option value="'+esc(v)+'" '+(v==value?'selected':'')+'>'+esc(l)+'</option>'}).join('')
const optText=(items,v)=>opts(items.map(i=>[i,i]),v)
const select=(id,list,value,label)=>'<select id="'+id+'" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+opts(list,value)+'</select>'
const field=(name,el)=>'<label>'+esc(name)+el+'</label>'
const num=(id,v,min,max,step=1)=>'<input type="number" id="'+id+'" value="'+v+'" min="'+min+'" max="'+max+'" step="'+step+'">'
const input=(id,v='',hint='',type='text')=>'<input id="'+id+'" type="'+type+'" value="'+esc(v)+'" placeholder="'+esc(hint)+'" autocomplete="off">'
const tick=(id,on)=>'<input type="checkbox" id="'+id+'" '+(on?'checked':'')+'>'
const rangeEl=(id,v,l,min=0,max=100)=>'<input aria-label="'+esc(l)+'" type="range" min="'+min+'" max="'+max+'" id="'+id+'" value="'+v+'" style="--pct:'+((v-min)/(max-min)*100)+'%">'
const byId=(id,fn)=>{if($(id))$(id).onclick=fn}
let p,idx=0,sel=new Set(),undo=[],redo=[],clip=[],mode='tap',tool='draw',locked=false,grid=0,scale=-1,follow=true
let loop=false,metro=false,loopRange=null,cursorBeat=0,seekBeat=0,playRange=null,playKind='',take=null,held=null,recMode='append',mic=null
let zoom=61,rowH=22,topPitch=77,x0=0,keyW=60,ruler=32,drag=null,detailMode='velocity',keyboardPitch=null,previewStop=null
let panel=false,collapsed=innerWidth<=860,altView=null,api={},aiCancel,style='Pop',variation=0,lastPrompt='',humBusy=false
let demoStart=false,dirtySerial=0,noticeTimer=0,tapPointer=null,pristineDemo=false
const current=()=>p.tracks[idx],selected=()=>current().notes.filter(n=>sel.has(n.id))
const displayed=()=>altView?.project||p
const trackColor=(i=idx)=>colors[i%colors.length]
const snap=x=>grid?Math.round(x/grid)*grid:round(x)
const boundary=()=>Math.max(32,Math.ceil(Math.max(lengthOf(p),cursorBeat,loopRange?.[1]||0)/4)*4+8)
const status=(s)=>{if($('saved'))$('saved').textContent=s}
const errorText=e=>e?.message||String(e)
function notify(text){
 clearTimeout(noticeTimer);$('toast').hidden=false;$('toast').textContent=text
 noticeTimer=setTimeout(()=>$('toast').hidden=true,3200)
}
function trouble(e){
 const target=$('inlineError')
 if($('dialog').open&&target)target.textContent=errorText(e)
 else notify(errorText(e))
}
function modal(title,body,action,fn){
 const d=$('dialog')
 if(d.open)d.close()
 d.className='';d.style.cssText=''
 d.innerHTML='<div class="row split dialogTitle"><h2>'+esc(title)+'</h2>'+ib('dismiss','X',tr('关闭','Close'))+'</div>'+body+'<p id="inlineError" role="alert"></p>'+(action?'<div class="row split">'+space+btn('ok',null,action,'lime')+'</div>':'')
 d.showModal();byId('dismiss',()=>d.close())
 if(action)byId('ok',async()=>{const b=$('ok');b.disabled=true;try{if(await fn()!==false&&d.contains(b))d.close()}catch(e){trouble(e)}finally{b.disabled=false}})
}
function menu(anchor,items){
 const m=$('popup')
 m.innerHTML=items.map((row,i)=>row?btn('menu'+i,row[0],row[1],row[3]||''):'<hr>').join('')
 m.hidden=false
 const b=anchor.getBoundingClientRect()
 m.style.top=Math.max(6,Math.min(innerHeight-m.offsetHeight-8,b.bottom+5))+'px'
 m.style.left=Math.max(6,Math.min(innerWidth-m.offsetWidth-6,b.left))+'px'
 items.forEach((row,i)=>{if(row)byId('menu'+i,()=>{m.hidden=true;row[2]()})})
}
document.addEventListener('pointerdown',e=>{if(!$('popup').contains(e.target))$('popup').hidden=true})
document.addEventListener('input',e=>{let b=e.target;if(b.type==='range')b.style.setProperty('--pct',((+b.value-b.min)/(b.max-b.min)*100)+'%')})
function save(snapshot=false){
 const sn=++dirtySerial
 return persist(p,snapshot).then(ok=>{if(sn===dirtySerial)status(ok?tr('已保存','Saved'):tr('请导出工程','Save JSON'))})
}
function remember(before){
 pristineDemo=false
 undo.push(before);if(undo.length>60)undo.shift()
 redo=[];demoStart=false
}
function commit(before,live=true){
 try{check(p)}catch(e){p=before;render();throw e}
 remember(before);sel=new Set(selected().map(n=>n.id))
 if(live)refreshAudio()
 render();save()
}
function edit(fn,touched=[],live=true){
 if(altView||busy)return
 if(take)finishTake()
 let before=structuredClone(p)
 try{protect(current(),touched);fn();protect(current(),touched);commit(before,live)}
 catch(e){p=before;idx=clamp(idx,0,p.tracks.length-1);trouble(e);render()}
}
function travel(back){
 if(altView)return
 finishTake();halt()
 const from=back?undo:redo,to=back?redo:undo
 if(!from.length)return
 to.push(p);p=from.pop();idx=Math.min(idx,p.tracks.length-1);sel.clear();render();save()
}
function switchTo(q,isDemo=false){
 pristineDemo=false
 finishTake();halt();cancelMic();discardReview()
 if(!demoStart)save()
 p=q;idx=0;undo=[];redo=[];sel.clear();seekBeat=cursorBeat=x0=0;loopRange=null;mode='tap';demoStart=isDemo
 centerPitch();render();if(!isDemo)save()
}
function centerPitch(m){
 const ns=current().notes
 const available=Math.max(80,$('score').clientHeight-ruler)
 if(m===undefined){
  const subset=ns.filter(n=>n.t+n.d>=x0&&n.t<x0+Math.max(6,($('score').clientWidth-keyW)/zoom))
  const pitches=(subset.length?subset:ns.slice(0,128)).map(n=>n.m)
  const low=pitches.length?Math.min(...pitches):60,high=pitches.length?Math.max(...pitches):68
  rowH=clamp(Math.floor(available/(high-low+3)),16,23)
  m=high-low<available/rowH?(low+high)/2:(pitches[0]??64)
 }
 const rows=available/rowH
 topPitch=clamp(Math.floor(m+(rows-1)/2),Math.min(127,Math.ceil(rows)-1),127)
}
function render(){
 document.documentElement.lang=en?'en':'zh-CN'
 document.title=p.name+' · Tapnote'
 document.body.classList.toggle('collapse',collapsed)
 const mark='<svg viewBox="0 0 32 32" aria-hidden="true"><g stroke="#c4f673" stroke-width="4.2" stroke-linecap="round"><path d="M3 14v7M9.5 8v16M16 4v15M22.5 9v18M29 11v7"/></g></svg>'
 $('header').innerHTML='<div class="brand">'+mark+'<span>Tapnote</span></div>'+sep+
 btn('project',null,p.name,'',false,icon('ChevronDown'))+
 '<span id="saved">'+(demoStart?tr('示例','Demo'):tr('本机','Local'))+'</span>'+space+
 ib('undo','Undo2',tr('撤销','Undo')+' ⌘Z')+ib('redo','Redo2',tr('重做','Redo')+' ⇧⌘Z')+sep+
 '<div class="tabs">'+btn('simple',null,tr('简易','Simple'),!pro?'active':'')+btn('pro',null,tr('专业','Pro'),pro?'active':'')+'</div>'+
 ib('prefs','Settings',tr('设置','Settings'))+btn('export','Download',tr('导出','Export'),'lime')
 $('undo').disabled=!undo.length;$('redo').disabled=!redo.length
 byId('undo',()=>travel(true));byId('redo',()=>travel(false))
 byId('simple',()=>setPro(false));byId('pro',()=>setPro(true))
 byId('prefs',settings);byId('project',projectMenu);byId('export',exportDialog)
 drawTransport();drawTracks();drawTools();drawInspector();drawBottom();updateFooter();syncScroll();paint()
}
function setPro(x){pro=x;panel=x;setPref('tapnote.pro',x?'yes':'no');render()}
function drawTransport(){
 const on=!!position()
 $('transport').innerHTML='<div class="row left">'+
 ib('menutracks','PanelLeft',tr('音轨','Tracks'))+
 btn('tap','Hand',tr('敲击','Tap'),held?'held':'',false,'<kbd>Space</kbd>')+
 btn('hum','Mic',mic?tr('停止','Stop'):tr('哼唱','Hum'),mic?'hot':'')+'</div>'+
 '<div class="row center">'+ib('home','SkipBack',tr('回到开头','Rewind'))+
 ib('play',on?'Pause':'Play',tr('播放 / 暂停','Play / pause')+' ↵','play')+
 ib('stop','Square',tr('停止','Stop'),'fill')+
 ib('record',take?'Square':'Circle',take?tr('结束录制','End recording'):tr('准备录制','Arm recording'),'fill bigger '+(take?'armed':''))+
 ib('repeat','Repeat2',tr('循环','Loop')+' L',loop?'tint':'')+sep+'<output id="clock"></output></div>'+
 '<div class="row end"><label title="BPM">'+num('bpm',p.bpm,20,360)+'<small>BPM</small></label>'+ib('metronome','Metronome',tr('节拍器','Metronome'),metro?'tint':'')+
 '<span class="compact muted">4/4</span>'+sep+ib('recordSettings','SlidersHorizontal',tr('录制和节奏设置','Recording and tempo'))+'</div>'
 byId('menutracks',()=>{collapsed=!collapsed;render()})
 byId('home',()=>{finishTake();halt();seekBeat=cursorBeat=0;x0=0;syncScroll();paint()})
 byId('play',()=>togglePlay());byId('stop',()=>{finishTake();if(mic)stopHum();halt()})
 byId('record',()=>take?finishTake():arm())
 byId('repeat',()=>{loop=!loop;refreshAudio();drawTransport();paint()})
 byId('metronome',()=>{metro=!metro;refreshAudio();drawTransport()})
 byId('recordSettings',recordSettings);byId('hum',()=>mic?stopHum():startHum())
 $('bpm').onchange=e=>{const n=clamp(Math.round(+e.target.value),20,360);edit(()=>p.bpm=n)}
 const t=$('tap')
 t.onpointerdown=e=>{
  if(e.button||held||tapPointer!==null)return
  e.preventDefault();tapPointer=e.pointerId
  tapDown()
  // Arming may refresh the controls. Keep pointer ownership on the persistent rail.
  $('transport').setPointerCapture(e.pointerId)
 }
 t.onclick=e=>{if(!e.detail&&!held){tapDown();setTimeout(tapUp,160)}}
 clock()
}
function releaseTapPointer(e){
 if(e.pointerId!==tapPointer)return
 tapPointer=null;tapUp()
}
for(const type of ['pointerup','pointercancel','lostpointercapture'])$('transport').addEventListener(type,releaseTapPointer)
function clock(){
 if(!$('clock'))return
 const b=Math.floor(cursorBeat),tick=Math.floor((cursorBeat-b)*100)
 $('clock').innerHTML=String(Math.floor(b/4)+1).padStart(2,'0')+'.'+String(b%4+1).padStart(2,'0')+'<small>.'+String(tick).padStart(2,'0')+'</small>'
 const x=keyW+(cursorBeat-x0)*zoom
 $('playhead').style.left=x+'px';$('playhead').hidden=x<keyW||x>$('score').clientWidth
 $('playhead').classList.toggle('rec',!!take)
}
function drawTracks(){
 const el=$('tracks'),source=displayed(),prevTop=el.scrollTop
 el.innerHTML='<div class="sideTitle">'+tr('音轨','Tracks')+'<div>'+ib('addTrack','Plus',tr('添加音轨','Add track'))+ib('hideTracks','X',tr('收起','Close'),'hideWide')+'</div></div>'+
 source.tracks.map((a,i)=>'<div class="track '+(idx===i?'chosen':'')+'" style="--track:'+trackColor(i)+'" id="track'+i+'">'+
 '<div class="symbol">'+icon(voices[a.sound][3])+'</div><div style="min-width:0"><div class="row"><span class="name cut" role="button" tabindex="0" id="tname'+i+'">'+esc(a.name)+'</span>'+
 ib('more'+i,'Ellipsis',tr('音轨选项','Track options'))+'</div><div class="row">'+btn('mute'+i,null,'M','mix '+(a.mute?'mute':''))+btn('solo'+i,null,'S','mix '+(a.solo?'solo':''))+rangeEl('vol'+i,a.vol,tr('音量','Volume'))+(pro?'<small id="value'+i+'">'+a.vol+'</small>':'')+'</div></div></div>').join('')+
 '<div class="trackactions">'+btn('arrange','ListMusic',tr('生成伴奏','Accompaniment'))+btn('assist','Command',tr('AI 编辑','AI edit'),'',false,'<kbd>⌘ K</kbd>')+'</div>'
 el.scrollTop=prevTop
 byId('hideTracks',()=>{collapsed=true;render()})
 byId('addTrack',()=>instrumentMenu($('addTrack'),true))
 byId('arrange',arrangeDialog);byId('assist',aiDialog)
 source.tracks.forEach((a,i)=>{
  byId('track'+i,e=>{if(e.target.closest('button,input')||altView)return;chooseTrack(i)})
  $('tname'+i).onkeydown=e=>{if(e.key==='Enter'){e.stopPropagation();chooseTrack(i)}}
  byId('more'+i,()=>{if(!altView)trackMenu(i)})
  for(const k of ['mute','solo']){
   const b=$(k+i);b.title=k==='mute'?tr('静音','Mute'):tr('独奏','Solo');b.setAttribute('aria-label',b.title+' '+a.name)
   b.onclick=()=>edit(()=>a[k]=!a[k])
  }
  $('vol'+i).oninput=e=>{if($('value'+i))$('value'+i).textContent=e.target.value}
  $('vol'+i).onchange=e=>{let v=+e.target.value;edit(()=>a.vol=v)}
 })
}
function chooseTrack(i){
 pristineDemo=false;finishTake();idx=i;sel.clear();centerPitch()
 if(innerWidth<=860)collapsed=true
 render()
}
function trackMenu(i){
 let a=p.tracks[i]
 menu($('more'+i),[
  ['Settings2',tr('调音台','Mixer'),()=>{panel=true;chooseTrack(i)}],
  ['Pencil',tr('重命名','Rename'),()=>rename(a)],
  ['Copy',tr('复制音轨','Duplicate track'),()=>edit(()=>{let copy=structuredClone(a);copy.id=uid();delete copy.role;copy.notes.forEach(n=>n.id=uid());copy.name+=' 2';p.tracks.push(copy)})],
  ['Download',tr('导出单轨 WAV','Export WAV'),()=>exportDialog(i)],
  ['Trash2',tr('删除音轨','Delete track'),()=>edit(()=>{p.tracks.splice(i,1);if(!p.tracks.length)p.tracks.push(track('Piano'));idx=Math.max(0,Math.min(idx-(i<idx?1:0),p.tracks.length-1));sel.clear()}),'warn']
 ])
}
function instrumentMenu(anchor,add=false){
 menu(anchor,voices.map((v,i)=>[v[3],v[+en],()=>{
  if(i===15){$('sampleFile').dataset.add=String(add);$('sampleFile').click();return}
  edit(()=>{if(add){p.tracks.push(track(v[+en],i));idx=p.tracks.length-1;sel.clear();centerPitch(i===12?39:64)}
  else{let a=current();if(voices[a.sound].slice(0,2).includes(a.name))a.name=v[+en];a.sound=i;delete a.sample}})
  loadVoice(current())
 }]))
}
function drawTools(){
 const a=current()
 $('tools').innerHTML=ib('toggleTracks','PanelLeft',tr('音轨','Tracks'),collapsed?'':'active')+sep+
 ib('pointer','MousePointer2',tr('框选','Select')+' V',tool==='select'?'active':'')+ib('pencil','Pencil',tr('绘制','Draw')+' B',tool==='draw'?'active':'')+
 ib('eraser','Eraser',tr('橡皮擦','Erase')+' E',tool==='erase'?'active':'')+sep+
 btn('find','Headphones',tr('逐音找旋律','Find melody'),mode==='find'?'tint':'')+
 ib('lock',locked?'Lock':'LockOpen',tr('锁定节奏','Lock rhythm'),locked?'tint':'')+
 ib('listen','AudioLines',tr('上下文试听','Play context')+' ⇧↵')+
 sep+ib('quant','Magnet',tr('校正节奏','Quantize'),grid?'tint':'')+
 select('grid',[[0,tr('自由','Free')],[.125,'1/32'],[.25,'1/16'],[.5,'1/8'],[1,'1/4'],[1/3,tr('三连音','Triplet')]],grid,tr('网格','Grid'))+
 space+btn('voice',voices[a.sound][3],voices[a.sound][+en],'',false,icon('ChevronDown'))+
 ib('inspect','Settings2',tr('参数','Inspector'),panel?'active':'')
 byId('toggleTracks',()=>{collapsed=!collapsed;render()})
 for(let [id,t] of [['pointer','select'],['pencil','draw'],['eraser','erase']])byId(id,()=>{tool=t;drawTools()})
 byId('find',toggleFind);byId('lock',()=>{locked=!locked;drawTools()})
 byId('listen',listenContext);byId('voice',()=>instrumentMenu($('voice')))
 byId('inspect',()=>{panel=!panel;render()})
 $('grid').onchange=e=>{finishTake();grid=+e.target.value;drawTools();paint()}
 byId('quant',()=>menu($('quant'),[[ 'Magnet',tr('对齐所选或全轨','Quantize selection or track'),()=>adjustTiming(grid||.25)],['History',tr('恢复原始节奏','Restore timing'),()=>adjustTiming(0)]]))
}
function adjustTiming(step){
 if(locked)return notify(tr('请先解除节奏锁定','Unlock rhythm first'))
 const ns=sel.size?selected():current().notes
 edit(()=>quantize(ns,step),ns)
}
function drawInspector(){
 const el=$('inspector')
 if(!panel){el.innerHTML='';return}
 const a=current(),ns=selected(),n=ns[0]
 const sliders=[['pan',tr('声像','Pan'),-100,100],['room',tr('混响','Reverb'),0,100],['attack',tr('淡入 ms','Attack ms'),0,2000],['release',tr('淡出 ms','Release ms'),10,4000],['sustain',tr('延音 ms','Sustain ms'),0,4000]]
 const pos=el.scrollTop
 el.innerHTML='<div class="sideTitle">'+tr('参数','Inspector')+ib('closePanel','X',tr('关闭','Close'))+'</div><div class="pad">'+
 (n?'<p>'+esc(n.m===undefined?'':pitch(n.m))+' · '+ns.length+tr(' 个音符',' notes')+'</p>'+field(tr('音高','Pitch'),num('m',n.m,0,127))+field(tr('力度','Velocity'),num('v',n.v,1,127))+field(tr('起拍','Start'),num('t',n.t,0,limit,.01))+field(tr('长度','Length'),num('d',n.d,.01,limit,.01))+'<div class="row">'+ib('copy','Copy',tr('复制','Copy'))+ib('paste','Clipboard',tr('粘贴','Paste'))+ib('del','Trash2',tr('删除','Delete'))+'</div><hr>':'')+
 field(tr('音阶辅助','Scale'),select('scale',[[-1,tr('关闭','Off')],[24,tr('自动','Auto')],...Array.from({length:24},(_,i)=>[i,chordName(i)])],scale,'Scale'))+
 sliders.map(([k,l,m,M])=>'<label>'+l+'<output id="'+k+'Out">'+a[k]+'</output>'+rangeEl(k,a[k],l,m,M)+'</label>').join('')+
 '<hr>'+btn('panelAi','Command',tr('AI 编辑','AI edit'))+btn('panelArrange','ListMusic',tr('伴奏','Arrange'))+'</div>'
 el.scrollTop=pos
 byId('closePanel',()=>{panel=false;render()});byId('panelAi',aiDialog);byId('panelArrange',arrangeDialog)
 byId('copy',copyNotes);byId('paste',pasteNotes);byId('del',delNotes)
 $('scale').onchange=e=>{scale=+e.target.value;paint()}
 for(let [k] of sliders){
  $(k).oninput=e=>$(k+'Out').textContent=e.target.value
  $(k).onchange=e=>edit(()=>a[k]=+e.target.value)
 }
 if(n)for(let k of ['m','v','t','d']){
  $(k).disabled=locked&&['t','d'].includes(k)
  $(k).onchange=e=>{let v=+e.target.value;edit(()=>{
   if(k==='m')move(ns,0,Math.round(v)-n.m)
   if(k==='t')move(ns,v-n.t,0,locked)
   for(let x of ns){
    if(k==='v')x.v=clamp(Math.round(v),1,127)
    if(k==='d'&&!locked){x.d=clamp(v,.01,limit-x.t);delete x.raw}
   }
  },ns)}
 }
}
function drawBottom(){
 $('bottom').innerHTML=['velocity','keys','overview'].map((k,i)=>btn(k,null,[tr('力度','Velocity'),tr('键盘','Keys'),tr('全曲','Overview')][i],detailMode===k?'active':'muted')).join('')+
 space+ib('loopSel','Repeat',tr('循环选区','Loop selection'),loopRange?'tint':'')+
 ib('zoomOut','Minus',tr('缩小','Zoom out'))+'<small class="mono compact">'+Math.round(zoom/61*100)+'%</small>'+ib('zoomIn','Plus',tr('放大','Zoom in'))
 for(let k of ['velocity','keys','overview'])byId(k,()=>{detailMode=k;drawBottom();paint()})
 byId('zoomOut',()=>setZoom(zoom/1.25));byId('zoomIn',()=>setZoom(zoom*1.25))
 byId('loopSel',()=>{
  const ns=selected()
  if(loopRange)loopRange=null
  else if(ns.length){loopRange=[ordered(ns)[0].t,end(ns)];loop=true}
  else return notify(tr('拖动时间标尺或选中音符','Drag along the ruler or select notes'))
  if(position())startPlay();render()
 })
}
function updateFooter(){
 $('footer').innerHTML='<div class="row cut">'+(take?'<span class="warn">'+tr('录制中 · Enter 结束','Recording · Enter')+'</span>':mode==='find'?
 tr('← → 切换　↑ ↓ 调音　Space 试听　⇧ Enter 听前后','← → Note　↑ ↓ Pitch　Space Listen　⇧ Enter Context'):
 tr('空格敲节奏　Enter 播放','Space to tap　Enter to play'))+'</div>'+
 '<div class="row compact">'+(sel.size?sel.size+tr(' 个已选',' selected'):current().notes.length+tr(' 个音符',' notes'))+
 sep+tr('第 ','Bar ')+String(Math.floor(seekBeat/4)+1)+tr(' 小节','')+'</div>'+space+btn('shortcuts','Keyboard',tr('快捷键','Shortcuts'))+btn('lang','Languages',en?'中文':'EN')
 byId('shortcuts',help);byId('lang',switchLang)
}

function canvas(id){
 const el=$(id),w=el.clientWidth,h=el.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1)
 if(el.width!==Math.round(w*dpr)||el.height!==Math.round(h*dpr)){el.width=Math.round(w*dpr);el.height=Math.round(h*dpr)}
 const g=el.getContext('2d')
 g.setTransform(dpr,0,0,dpr,0,0)
 const rect=(x,y,l,z,c)=>{g.fillStyle=c;g.fillRect(Math.round(x),Math.round(y),Math.round(l),Math.round(z))}
 const label=(s,x,y,c,font='12px -apple-system, sans-serif')=>{g.font=font;g.fillStyle=c;g.textBaseline='middle';g.fillText(s,x,y)}
 return {w,h,g,rect,label}
}
const xx=t=>keyW+(t-x0)*zoom,yy=m=>ruler+(topPitch-m)*rowH
const beatAt=x=>clamp(x0+(x-keyW)/zoom,0,limit-.01)
const keyAt=y=>clamp(topPitch-Math.floor((y-ruler)/rowH),0,127)
const noteAt=(x,y)=>current().notes.findLast(n=>n.m===keyAt(y)&&xx(n.t)<=x&&xx(n.t)+Math.max(6,n.d*zoom)>=x)
function syncScroll(){
 const s=$('scroll')
 s.firstElementChild.style.width=(keyW+boundary()*zoom)+'px'
 x0=clamp(x0,0,Math.max(0,(s.scrollWidth-s.clientWidth)/zoom));s.scrollLeft=x0*zoom
}
function setZoom(v,x=keyW){
 const t=beatAt(x);zoom=clamp(v,12,240);x0=t-(x-keyW)/zoom;syncScroll();drawBottom();paint()
}
function showBeat(b){
 const span=($('roll').clientWidth-keyW)/zoom
 if(b<x0||b>=x0+span-.2){x0=Math.max(0,b-span*.18);syncScroll();paint()}
}
function paint(){
 if(!p)return
 const {g,w,h,rect,label}=canvas('roll'),q=displayed()
 const chosenScale=scale===24?keyOf(current().notes):scale
 const percussion=current().sound===12
 const drums={36:'Kick',38:'Snare',42:'Hat',46:'Open'}
 rect(0,0,w,h,'#16181b')
 for(let m=topPitch;m>=0&&yy(m)<h;m--){
  const y=yy(m),black=[1,3,6,8,10].includes(m%12)
  const dim=chosenScale>=0&&!scales[+(chosenScale>=12)].includes((m-chosenScale+24)%12)
  rect(0,y,w,rowH-1,dim?'#151619':black?'#191b20':'#202227')
  rect(0,y,keyW-1,rowH-1,black?'#24262a':'#383b42')
  if(m%12===0)rect(0,y+rowH-1,w,1,'#484b53')
  if(black)rect(0,y+2,11,rowH-5,'#101114')
  label(percussion&&drums[m]?drums[m]:pitch(m),percussion?13:20,y+rowH/2,m%12===0?'#f6f8fa':black?'#9fa3ae':'#c4c8cf','11px ui-monospace, monospace')
 }
 rect(0,0,w,ruler,'#23252a');rect(0,ruler-1,w,1,'#393c44')
 label('4/4',17,ruler/2,'#9ca2ad')
 g.save();g.beginPath();g.rect(keyW,0,Math.max(0,w-keyW),h);g.clip()
 for(let i=Math.floor(x0);xx(i)<w;i++){
  const x=xx(i),bar=i%4===0
  rect(x,bar?0:ruler,1,h,bar?'#40434a':'#2e3036')
  if(bar)label(String(1+i/4),x+8,15,'#e2e5e7','600 12px ui-monospace,monospace')
  else if(zoom>49)rect(x,21,1,10,'#53565e')
  if(zoom>35)for(let k=1;k<4;k++)rect(x+zoom*k/4,26,1,5,'#45484e')
  if(grid&&grid<1&&grid*zoom>=10)for(let j=grid;j<.999;j+=grid)rect(x+zoom*j,ruler,1,h,'#ffffff0b')
 }
 if(loopRange){
  let start=xx(loopRange[0]),l=xx(loopRange[1])-start
  rect(start,0,l,h,'#c4f6730d');rect(start,0,l,4,'#c4f673')
 }
 const box=(n,col,ghost=false,removed=false)=>{
  const x=xx(n.t)+1,y=yy(n.m)+1.5,nw=Math.max(5,n.d*zoom-2)
  if(x+nw<keyW||x>w||y<ruler||y>=h)return
  const active=sel.has(n.id)&&!altView
  g.globalAlpha=ghost?.22:active?1:.72+n.v/460
  g.fillStyle=col;g.beginPath();g.roundRect(x,y,nw,rowH-3,3.5);g.fill()
  if(active||removed){g.strokeStyle=removed?'#ff9385':'#fff';g.lineWidth=1.7;g.stroke()}
  if(removed)rect(x,y+rowH/2-1,nw,1,'#ff9385')
  if(!ghost&&nw>29)label(pitch(n.m),x+5,y+rowH/2-1,'#162111','600 10.5px ui-monospace,monospace')
  if(nw>18&&!ghost)rect(x+nw-4,y+4,1,rowH-11,'#0003')
  g.globalAlpha=1
 }
 q.tracks.forEach((a,i)=>{if(i!==idx&&!a.mute)for(const n of a.notes)box(n,trackColor(i),i<p.tracks.length)})
 for(let n of q.tracks[idx].notes)box(n,altView?.changed?.has(n.id)?'#65e5ef':trackColor())
 if(altView&&!altView.original)for(const op of altView.ops)if(op.old&&(!op.next||op.next.m!==op.old.m||op.next.t!==op.old.t))box(op.old,'#993836',false,true)
 if(take){
  for(let n of take.preview)box(n,'#ff8f7b')
  if(held)box({m:held.m,t:held.at,d:Math.max(.05,cursorBeat-held.at),v:96},'#ff7366')
 }
 if(drag?.type==='box'){let {x,y,ex,ey}=drag;rect(x,y,ex-x,ey-y,'#a1cfff36');g.strokeStyle='#b4d4ff';g.lineWidth=1;g.strokeRect(x,y,ex-x,ey-y)}
 g.restore()
 if(!current().notes.length&&!held&&!take&&!altView&&w>285){
  g.textAlign='center'
  label(tr('按空格，敲出第一段节奏','Tap Space to start'),(keyW+w)/2,h/2,'#c5cbd0','500 15px -apple-system,sans-serif')
 }
 paintDetail();clock()
}
function pianoRects(w,h){
 const count=w<520?14:w<850?21:28,start=48,kw=w/count,keys=[]
 for(let m=start,i=0;i<count;m++){
  let b=[1,3,6,8,10].includes(m%12)
  keys.push({m,b,x:(i-(b?.315:0))*kw,w:kw*(b?.63:1),h:h*(b?.62:1)})
  if(!b)i++
 }
 return keys.sort((a,b)=>a.b-b.b)
}
function paintDetail(){
 const {w,h,rect,label,g}=canvas('detail'),q=displayed()
 rect(0,0,w,h,'#191b1f')
 if(detailMode==='keys'){
  for(const k of pianoRects(w,h)){
   rect(k.x,0,k.w-1,k.h-2,k.m===keyboardPitch?trackColor():k.b?'#1c1d21':'#e3e4e2')
   if(k.m%12===0)label(pitch(k.m),k.x+4,h-13,'#33363c')
  }
 }else if(detailMode==='overview'){
  const len=Math.max(16,lengthOf(q)),slot=h/q.tracks.length
  q.tracks.forEach((a,i)=>{
   rect(0,slot*i,w,1,'#34383d')
   for(const n of a.notes)rect(n.t/len*w,(i+.78)*slot-(n.m%24)*slot/32,Math.max(2,n.d/len*w-1),Math.max(1,slot/7),trackColor(i))
  })
  rect(x0/len*w,0,(w-keyW)/zoom/len*w,h,'#ffffff12')
  rect(cursorBeat/len*w,0,1,h,'white')
 }else{
  for(let v of [32,64,96,127]){const y=h-7-(h-16)*v/127;rect(keyW,y,w,1,'#2d3035');label(v,20,y,'#8e959f','10px ui-monospace,monospace')}
  for(let i=Math.ceil(x0);xx(i)<w;i++)rect(xx(i),0,1,h,i%4?'#282a30':'#393c42')
  for(let n of q.tracks[idx].notes){
   const x=xx(n.t)+3,y=h-7-(h-16)*n.v/127
   if(x<keyW||x>w)continue
   const col=sel.has(n.id)?'#fff':trackColor()
   rect(x-1,y,2,h-y-5,col);g.beginPath();g.arc(x,y,3.5,0,Math.PI*2);g.fillStyle=col;g.fill()
  }
 }
}
function pointer(e){let r=e.currentTarget.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
function initCanvas(){
 const el=$('roll')
 $('scroll').onscroll=()=>{if(Math.abs($('scroll').scrollLeft-x0*zoom)>.7){x0=$('scroll').scrollLeft/zoom;paint()}}
 el.onwheel=e=>{
  e.preventDefault()
  if(e.ctrlKey||e.metaKey)return setZoom(zoom*Math.exp(-e.deltaY*.012),pointer(e)[0])
  if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)){x0+=(e.deltaX||e.deltaY)/zoom;syncScroll()}
  else topPitch=clamp(topPitch-Math.sign(e.deltaY)*Math.ceil(Math.abs(e.deltaY)/28),Math.min(127,Math.ceil((el.clientHeight-ruler)/rowH)-1),127)
  paint()
 }
 el.onpointerdown=e=>{
  if(e.button||altView||drag||busy)return
  finishTake()
  let [x,y]=pointer(e),b=beatAt(x),m=keyAt(y),n=noteAt(x,y)
  el.setPointerCapture(e.pointerId)
  const start={x,y,b,m,ex:x,ey:y,before:structuredClone(p)}
  if(y<ruler){drag={...start,type:'seek'};seek(snap(b));return}
  if(x<keyW){previewStop=preview(current(),m,30);drag={type:'key',m};return}
  if(n){
   if(e.shiftKey&&sel.has(n.id)){sel.delete(n.id);paint();drawInspector();updateFooter();return}
   if(!sel.has(n.id)){if(!e.shiftKey)sel.clear();sel.add(n.id)}
   if(tool==='erase')return delNotes()
   const edge=locked?'':xx(n.t+n.d)-x<Math.min(7,n.d*zoom/3)?'right':x-xx(n.t)<Math.min(5,n.d*zoom/4)?'left':''
   drag={...start,type:'move',edge,old:structuredClone(selected()),tone:n.m,ref:n}
   preview(current(),n.m,.36,n.v)
  }else if(tool==='select'||e.shiftKey||locked){
   drag={...start,type:'box',keep:e.shiftKey?[...sel]:[]};sel=new Set(drag.keep)
  }else if(tool==='draw'){
   const t=clamp(snap(b),0,limit-.02),a=note(m,t,Math.min(limit-t,grid||.5))
   current().notes.push(a);sel=new Set([a.id]);preview(current(),m)
   drag={...start,type:'new',n:a,changed:true}
  }
  paint();drawInspector();updateFooter()
 }
 el.onpointermove=e=>{
  let [x,y]=pointer(e),d=drag,m=keyAt(y),b=beatAt(x)
  if(!d){const n=noteAt(x,y);el.style.cursor=y<ruler?'col-resize':x<keyW?'pointer':n?(!locked&&(x-xx(n.t)<5||xx(n.t+n.d)-x<7)?'ew-resize':'grab'):tool==='draw'&&!locked?'crosshair':'default';return}
  d.ex=x;d.ey=y
  if(d.type==='seek'&&Math.abs(x-d.x)>5){
   const step=grid||.25,l=clamp(Math.floor(Math.min(d.b,b)/step)*step,0,limit-step),r=clamp(Math.ceil(Math.max(d.b,b)/step)*step,l+step,limit)
   loopRange=[l,r];loop=true;d.changed=true
  }
  if(d.type==='box'){
   sel=new Set(d.keep)
   for(let n of current().notes)if(n.t<=Math.max(b,d.b)&&n.t+n.d>=Math.min(b,d.b)&&n.m<=Math.max(m,d.m)&&n.m>=Math.min(m,d.m))sel.add(n.id)
  }
  if(d.type==='key'&&m!==d.m){previewStop?.();previewStop=preview(current(),m,30);d.m=m}
  if(d.type==='new'&&Math.abs(x-d.x)>4)d.n.d=clamp(snap(b-d.n.t),.01,limit-d.n.t)
  if(d.type==='move'&&(d.changed||Math.abs(x-d.x)>3||Math.abs(y-d.y)>4)){
   const ns=selected()
   ns.forEach((n,i)=>Object.assign(n,d.old[i]))
   const dx=(x-d.x)/zoom,dy=Math.round((d.y-y)/rowH)
   move(ns,Math.abs(x-d.x)<4?0:snap(dx),dy,locked,d.edge)
   if(d.tone!==d.ref.m){d.tone=d.ref.m;previewStop?.();previewStop=preview(current(),d.tone,.3)}
   d.changed=true
  }
  paint()
 }
 el.onlostpointercapture=()=>{
  const d=drag;drag=null;if(!d)return
  if(d.type==='key')previewStop?.()
  if(d.type==='seek'&&d.changed){seek(loopRange[0]);drawTransport();drawBottom()}
  else if(d.changed){protect(current(),[...(d.old||[]),...selected()]);commit(d.before)}
  drawInspector();paint();updateFooter()
 }
 const low=$('detail')
 let adjusting=null
 low.onpointerdown=e=>{
  if(altView||busy)return
  const [x]=pointer(e)
  if(detailMode==='overview'){seek(x/low.clientWidth*Math.max(16,lengthOf(p)));showBeat(seekBeat);return}
  low.setPointerCapture(e.pointerId)
  if(detailMode==='velocity'){
   let n=ordered(current().notes).find(n=>Math.abs(xx(n.t)+3-x)<8)
   if(!n)return
   if(!sel.has(n.id))sel=new Set([n.id])
   adjusting=structuredClone(p)
  }
  low.onpointermove(e)
 }
 low.onpointermove=e=>{
  if(!low.hasPointerCapture(e.pointerId))return
  const [x,y]=pointer(e)
  if(detailMode==='keys'){
   const k=pianoRects(low.clientWidth,low.clientHeight).findLast(k=>x>=k.x&&x<k.x+k.w&&y<=k.h)
   if(k&&k.m!==keyboardPitch){previewStop?.();keyboardPitch=k.m;previewStop=preview(current(),k.m,25);paintDetail()}
  }else if(adjusting){
   for(let n of selected())n.v=clamp(Math.round((low.clientHeight-7-y)/(low.clientHeight-16)*127),1,127)
   paint()
  }
 }
 low.onlostpointercapture=()=>{
  if(adjusting){protect(current(),selected());commit(adjusting);adjusting=null}
  if(keyboardPitch!==null){keyboardPitch=null;previewStop?.();paintDetail()}
 }
 new ResizeObserver(()=>{if(!drag&&!take&&!position())centerPitch(selected()[0]?.m);syncScroll();paint()}).observe($('score'))
}


function halt(reset=true){
 stop();playRange=null
 if(reset)cursorBeat=seekBeat
 if(p&&$('clock')){drawTransport();clock()}
}
function seek(b){
 const was=position()
 seekBeat=cursorBeat=clamp(b,0,limit-.01)
 if(was)startPlay()
 paint();updateFooter()
}
function runRange(q,from,to,cycle,kind='main',at=from){
 if(!(to>from))return
 playRange=[from,to];playKind=kind
 play(q,from,to,cycle,kind==='main'&&metro,at);drawTransport()
}
function startPlay(at){
 pristineDemo=false
 const q=displayed()
 if(!audible(q).some(a=>a.notes.length)){halt();return notify(tr('没有可播放的音符','No audible notes'))}
 let [from,to]=loopRange&&loop?loopRange:[seekBeat,lengthOf(q)]
 if(loop&&!loopRange)to=Math.ceil(to/4)*4
 if(from>=to)from=0
 runRange(q,from,to,loop,'main',at>=from&&at<to?at:from)
}
function togglePlay(){
 if(take){finishTake();return}
 if(position()){cursorBeat=position().beat;halt(false);return}
 startPlay(cursorBeat)
}
function refreshAudio(){
 const pos=position()
 if(!pos)return
 if(playKind==='main')startPlay(pos.beat)
 else halt()
}
function animation(){
 let pos=position()
 if(pos){
  cursorBeat=pos.beat
  if(pos.done)halt()
  else{clock();if(follow)showBeat(cursorBeat);if(detailMode==='overview')paintDetail()}
 }
 if(take?.origin!=null){
  cursorBeat=take.base+(performance.now()-take.origin)*p.bpm/60000
  if(cursorBeat>=limit)finishTake()
  else{showBeat(cursorBeat);paint()}
 }
 requestAnimationFrame(animation)
}
function arm(){
 if(altView||busy||mic)return
 if(mode==='find'){mode='tap';locked=false;drawTools()}
 if(pristineDemo&&!sel.size&&idx===0&&seekBeat===0&&recMode==='append')switchTo(fresh(tr('未命名','Untitled'),voices[0][+en]))
 halt()
 const base=recMode==='append'?end(current().notes):seekBeat
 take={base,origin:null,events:[],preview:[],trackId:current().id}
 if(metro){
  const start=audio().currentTime+.04,sec=60/p.bpm
  let i=0
  take.metronome=mixer(audio(),mainBus)
  const click=()=>{
   if(!take)return
   let c=audio()
   i=Math.max(i,Math.floor((c.currentTime-start)/sec))
   while(start+i*sec<c.currentTime+.08){
    sound(c,take.metronome,{vol:54,room:0,pan:0,sound:9,attack:1,release:30,sustain:0},{m:i%4?83:90,v:88},start+i*sec,.065)
    i++
   }
  }
  take.timer=setInterval(click,34);click()
 }
 cursorBeat=base;showBeat(base);drawTransport();updateFooter()
}
function tapDown(){
 if(held||drag||altView||busy||mic)return
 if(mode==='find'){const n=selected()[0];if(n)preview(current(),n.m,.5,n.v);else notify(tr('先选择一个音符','Select a note'));return}
 if(!take)arm()
 if(!take)return
 const now=performance.now()
 take.origin??=now
 const t=(now-take.origin)/1000,m=selected()[0]?.m??(current().sound===12?36:64)
 held={m,t,at:take.base+t*p.bpm/60,now,release:preview(current(),m,120)}
 $('tap').classList.add('held')
}
function tapUp(){
 if(!held)return
 const h=held;held=null;h.release();$('tap')?.classList.remove('held')
 if(!take)return
 const event={t:h.t,m:h.m,d:(performance.now()-h.now)/1000,v:96}
 take.events.push(event)
 take.preview.push(...takeNotes([event],p.bpm,take.base,grid))
 paint()
}
function finishTake(){
 if(!take)return
 tapUp()
 const t=take;take=null;clearInterval(t.timer);t.metronome?.output.disconnect()
 if(t.events.length){
  let ns=t.preview
  edit(()=>{current().notes=spliceTake(current().notes,ns,t.base,recMode);sel=new Set(ns.map(n=>n.id));cursorBeat=seekBeat=t.base},ns,false)
 }
 drawTransport();updateFooter();paint()
}
function recordSettings(){
 finishTake()
 const est=estimate(current().notes.map(n=>({t:(n.raw?.t??n.t)*60/p.bpm})))
 modal(tr('录制和节奏','Recording & tempo'),
 field(tr('录入位置','Record at'),select('recMode',[['append',tr('末尾追加','Append')],['insert',tr('光标处插入','Insert at cursor')],['replace',tr('光标处覆盖','Overwrite at cursor')],['layer',tr('光标处叠录','Layer at cursor')]],recMode,'Mode'))+
 field(tr('跟随播放','Follow playback'),tick('follow',follow))+
 field(tr('节拍器','Metronome'),tick('click',metro))+
 '<p>'+tr('点按时间标尺定位。拖动标尺选定循环区间。','Click the ruler to seek. Drag to set a loop.')+'</p>'+
 (est?field(tr('按原速换算为 ','Rebase timing to ')+est+' BPM',tick('estimate',false)):'')+
 btn('restoreTime','History',tr('恢复原始节奏','Restore timing')),tr('完成','Done'),()=>{
  recMode=$('recMode').value;follow=$('follow').checked;metro=$('click').checked
  if($('estimate')?.checked)edit(()=>{
   let ratio=est/p.bpm
   for(let a of p.tracks)for(let n of a.notes){n.t*=ratio;n.d*=ratio;if(n.raw){n.raw.t*=ratio;n.raw.d*=ratio}}
   p.bpm=est
  })
  drawTransport()
 })
 byId('restoreTime',()=>{adjustTiming(0);$('dialog').close()})
}
function focusNote(n){
 if(!n)return
 sel=new Set([n.id]);showBeat(n.t)
 if(yy(n.m)<ruler||yy(n.m)+rowH>$('score').clientHeight)centerPitch(n.m)
 paint();updateFooter();drawInspector();preview(current(),n.m,.46,n.v)
}
function toggleFind(){
 finishTake()
 mode=mode==='find'?'tap':'find';locked=mode==='find'
 if(locked)focusNote(ordered(selected())[0]||ordered(current().notes)[0])
 drawTools();updateFooter()
}
function listenContext(){
 finishTake()
 const n=ordered(selected())[0]||ordered(current().notes)[0]
 if(!n)return notify(tr('先敲几个音','Tap a phrase first'))
 const ns=context(current().notes,n.id)
 runRange({...p,tracks:[{...current(),notes:ns,mute:false,solo:false}]},ns[0].t,end(ns),false,'context')
}
function delNotes(){
 if(!sel.size)return
 edit(()=>{current().notes=current().notes.filter(n=>!sel.has(n.id));sel.clear()},selected())
}
function copyNotes(){clip=structuredClone(selected());if(clip.length)notify(tr('已复制 ','Copied ')+clip.length)}
function pasteNotes(){
 if(!clip.length)return
 const ns=structuredClone(clip),left=ordered(ns)[0].t
 move(ns,seekBeat-left,0);ns.forEach(n=>n.id=uid())
 edit(()=>{current().notes.push(...ns);sel=new Set(ns.map(n=>n.id))},ns)
}
function shortcuts(e){
 if(!p||$('dialog').open||busy||drag)return
 if(e.key==='Escape'){
  if(altView){discardReview();render();return}
  if(mic)cancelMic()
  finishTake();halt();$('popup').hidden=true;sel.clear();loopRange=null;render();return
 }
 if(altView){if(e.key==='Enter')togglePlay();return}
 if(e.target.matches('input,select,textarea,[contenteditable]'))return
 if(e.target.closest('button')&&e.target.matches(':focus-visible')&&['Enter',' '].includes(e.key)&&!e.target.matches('#tap'))return
 const cmd=e.metaKey||e.ctrlKey,k=e.key.toLowerCase()
 if(cmd&&['z','y','c','v','a','s','k'].includes(k)){
  e.preventDefault();finishTake()
  if(k==='z'||k==='y')travel(k==='z'&&!e.shiftKey)
  if(k==='c')copyNotes()
  if(k==='v')pasteNotes()
  if(k==='a'){sel=new Set(current().notes.map(n=>n.id));paint();drawInspector();updateFooter()}
  if(k==='k')aiDialog()
  if(k==='s')saveProject()
  return
 }
 if(cmd||e.altKey)return
 if(e.code==='Space'){e.preventDefault();if(!e.repeat)tapDown();return}
 if(k==='enter'){e.preventDefault();if(!e.repeat)e.shiftKey?listenContext():togglePlay();return}
 if(e.repeat&&!k.startsWith('arrow'))return
 if(k==='l')$('repeat').click()
 if(k==='f')toggleFind()
 if(k==='b'||k==='v'||k==='e')$({b:'pencil',e:'eraser',v:'pointer'}[k]).click()
 if(k==='delete'||k==='backspace'){e.preventDefault();finishTake();delNotes()}
 if(k.startsWith('arrow')){
  e.preventDefault();finishTake()
  const h=k==='arrowleft'||k==='arrowright',sign=k==='arrowleft'||k==='arrowdown'?-1:1
  let a=ordered(current().notes),ns=selected()
  if(!a.length)return
  if(!ns.length)return focusNote(a[0])
  if(h&&mode==='find')return focusNote(a[clamp(a.indexOf(ns[0])+sign,0,a.length-1)])
  edit(()=>move(ns,h?sign*(grid||.05):0,h?0:sign*(e.shiftKey?12:1),locked),ns)
  if(!h){previewStop?.();previewStop=preview(current(),ns[0].m,.43,ns[0].v);if(yy(ns[0].m)<ruler||yy(ns[0].m)>$('roll').clientHeight-rowH){centerPitch(ns[0].m);paint()}}
 }
}
window.addEventListener('keydown',shortcuts)
window.addEventListener('keyup',e=>{if(e.code==='Space'&&tapPointer===null)tapUp()})
window.addEventListener('blur',()=>{if(!p)return;tapPointer=null;finishTake();previewStop?.()})
window.addEventListener('pagehide',()=>{if(p){finishTake();cancelMic()}})
function switchLang(){en=!en;setPref('tapnote.language',en?'en':'zh');render()}
function help(){
 const rows=[['Space',tr('敲击 / 找旋律时试听','Tap / audition in Find mode')],['Enter',tr('播放、暂停或结束录制','Play, pause or finish take')],['⇧ Enter',tr('连同前后各两个音试听','Hear two notes either side')],['F',tr('逐音找旋律','Find melody')],['↑ ↓  /  ⇧ ↑ ↓',tr('半音 / 八度','Semitone / octave')],['← →',tr('切换音符或移动时间','Navigate or shift timing')],['B / V / E',tr('绘制、框选、擦除','Draw, select, erase')],['L',tr('循环 · 拖动标尺选段','Loop · drag ruler for range')],['⌘ / Ctrl + K',tr('AI 编辑','AI edit')],['⌘ / Ctrl + A C V',tr('全选、复制、粘贴到光标','All, copy, paste at cursor')],['⌘ / Ctrl + Z / ⇧ Z',tr('撤销 / 重做','Undo / redo')],['Esc',tr('退出预览、取消选择','Exit preview, clear selection')]]
 modal(tr('快捷键','Shortcuts'),rows.map(([k,v])=>'<p class="row split"><kbd>'+k+'</kbd>'+v+'</p>').join(''))
}


function projectMenu(){
 finishTake()
 menu($('project'),[
 ['FilePlus2',tr('新建工程','New project'),()=>switchTo(fresh(tr('未命名','Untitled'),voices[0][+en]))],
 ['FolderOpen',tr('我的工程','My projects'),libraryDialog],
 ['Upload',tr('导入 JSON / MIDI / 音频','Import JSON / MIDI / audio'),()=>$('openFile').click()],
 ['Save',tr('保存工程文件','Save project file'),saveProject],
 ['Pencil',tr('重命名','Rename'),()=>rename(p)],
 ['Copy',tr('另存副本','Duplicate project'),()=>{const q=structuredClone(p);q.id=uid();q.name+=' 2';switchTo(q)}],
 ['History',tr('版本历史','History'),historyDialog],null,
 ['FileMusic',tr('打开示例','Load demo'),()=>switchTo(demo(en),true)],
 ['Command',tr('AI 编辑','AI edit'),aiDialog],['ListMusic',tr('生成伴奏','Accompaniment'),arrangeDialog],
 ['Keyboard',tr('快捷键','Shortcuts'),help],['BookOpen',tr('关于和许可','Credits'),()=>modal('Tapnote 2.0','<pre>'+esc($('credits').content.textContent)+'</pre>')]
 ])
}
function rename(obj){
 modal(tr('重命名','Rename'),field(tr('名称','Name'),input('rename',obj.name)),tr('保存','Save'),()=>{
  let value=$('rename').value.trim().slice(0,60)
  if(!value)return false
  edit(()=>obj.name=value)
 });$('rename').select()
}
const dateText=t=>new Date(t).toLocaleString(en?'en':'zh-CN')
function libraryDialog(){
 const list=listSongs()
 modal(tr('我的工程','My projects'),list.map(({project:q,time},i)=>'<div class="row split">'+btn('song'+i,'FileMusic',q.name.slice(0,24))+(p.id!==q.id?ib('drop'+i,'Trash2',tr('删除','Delete')):'')+'</div><small>'+dateText(time)+'</small><hr>').join('')||'<p>'+tr('创作后自动保存到这里','Edits are saved here automatically.')+'</p>')
 list.forEach(({project:q},i)=>{
  byId('song'+i,()=>{$('dialog').close();switchTo(check(q))})
  byId('drop'+i,async()=>{if(confirm(tr('永久删除工程？','Permanently delete project?'))){await removeSong(q.id);libraryDialog()}})
 })
}
function historyDialog(){
 let list=listSongs().find(x=>x.id===p.id)?.versions||[]
 modal(tr('版本历史','Version history'),btn('snapshot','Save',tr('保存当前版本','Save checkpoint'),'faint')+'<hr>'+list.map((x,i)=>'<p>'+btn('version'+i,'History',dateText(x.time))+'</p>').join(''))
 byId('snapshot',async()=>{await save(true);historyDialog()})
 list.forEach((x,i)=>byId('version'+i,()=>{halt();edit(()=>{p=check(x.project);sel.clear();idx=0});$('dialog').close()}))
}
function cleanName(s){return s.replace(/[\\/:*?"<>|]/g,'_').slice(0,100)}
function download(data,name,type){
 const a=document.createElement('a'),url=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}))
 a.href=url;a.download=cleanName(name);a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function saveProject(){finishTake();download(JSON.stringify(p),p.name+'.json','application/json');save(true)}
function exportDialog(single){
 if(!Number.isInteger(single))single=null
 finishTake();halt()
 let total=Math.max(1,lengthOf(p)),r=loopRange||[0,round(total)]
 modal(tr('导出','Export'),field(tr('格式','Format'),select('format',single===null?[['mid','MIDI'],['wav','WAV · 44.1 kHz'],['zip',tr('分轨 WAV · ZIP','WAV stems · ZIP')],['json',tr('工程 · JSON','Project · JSON')]]:[['wav','WAV · '+currentName(single)]],single===null?'mid':'wav','Format'))+
 '<div id="bounds">'+field(tr('从第几拍起（0 为开头）','Start beat (0 = beginning)'),num('from',r[0],0,limit,.01))+field(tr('到第几拍','End beat'),num('to',r[1],0,limit,.01))+
 '<small>'+tr('默认导出可听轨道。分轨包包含全部轨道。','Mix follows solo and mute. Stems include all tracks.')+'</small></div>',tr('导出','Export'),async()=>{
  const fmt=$('format').value,from=+$('from').value,to=+$('to').value
  if(fmt==='json'){saveProject();return}
  if(!(to>from&&to<=limit&&from>=0))throw Error(tr('检查起止时间','Check the range'))
  const lanes=single===null?(fmt==='zip'?p.tracks:audible(p)):[p.tracks[single]]
  if(!eventsFor(lanes,from,to).length)throw Error(tr('这段没有音符','No notes in range'))
  const name=p.name+(single===null?'':'-'+currentName(single))
  if(fmt==='mid'){download(midi(lanes,p.bpm,from,to),name+'.mid','audio/midi');return}
  const button=$('ok');button.textContent=tr('渲染中…','Rendering…')
  try{
   if(fmt==='wav')download(await renderAudio(p,lanes,from,to),name+'.wav','audio/wav')
   else{
    if((to-from)*60/p.bpm*lanes.length>2100)throw Error(tr('请缩短分轨时长','Select a shorter range'))
    const files=[]
    for(let [i,a] of lanes.entries()){
     button.textContent=(i+1)+' / '+lanes.length
     files.push([[i+1,cleanName(a.name)].join('-')+'.wav',await renderAudio(p,[a],from,to)])
    }
    download(zip(files),name+'.zip')
   }
  }finally{button.textContent=tr('导出','Export')}
 })
 $('format').onchange=()=>$('bounds').hidden=$('format').value==='json'
}
const currentName=i=>p.tracks[i].name
$('openFile').onchange=async e=>{
 const f=e.target.files[0];e.target.value=''
 if(!f)return
 try{
  if(f.size>50000000)throw Error('50 MB max')
  if(/\.(mp3|wav)$/i.test(f.name)){await importHum(await f.arrayBuffer());return}
  const q=/\.midi?$/i.test(f.name)?parseMidi(await f.arrayBuffer(),f.name.replace(/\.[^.]+$/,'')):check(JSON.parse(await f.text()))
  q.id=uid();switchTo(q)
 }catch(e){notify(tr('导入失败 · ','Import failed · ')+errorText(e))}
}
$('sampleFile').onchange=async e=>{
 const f=e.target.files[0],add=e.target.dataset.add==='true';e.target.value=''
 if(!f)return
 try{
  if(f.size>11000000)throw Error('11 MB max')
  const b=await audio().decodeAudioData(await f.arrayBuffer())
  if(b.duration>60)throw Error('60 s max')
  const sample=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(new Blob([f],{type:/\.wav$/i.test(f.name)?'audio/wav':'audio/mpeg'}))})
  edit(()=>{if(add){p.tracks.push(track(f.name.slice(0,36),15));idx=p.tracks.length-1;sel.clear()}current().sample=sample;current().sound=15})
  await loadVoice(current());preview(current(),60)
 }catch(e){trouble(e)}
}
function cancelMic(){
 if(!mic)return
 const a=mic;mic=null;clearTimeout(a.timer);a.rec.onstop=null
 if(a.rec.state!=='inactive')a.rec.stop()
 a.stream.getTracks().forEach(t=>t.stop());drawTransport()
}
async function startHum(){
 if(mic||humBusy||altView)return
 finishTake();halt();if(pristineDemo&&!sel.size&&idx===0&&seekBeat===0)switchTo(fresh(tr('未命名','Untitled'),voices[0][+en]));audio();humBusy=true
 let stream
 try{
  if(!navigator.mediaDevices||!window.MediaRecorder)throw Error(tr('请用本地启动器或导入 WAV','Use the launcher or import WAV'))
  stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}})
  const rec=new MediaRecorder(stream),chunks=[],song=p.id,target=current().id
  rec.ondataavailable=e=>chunks.push(e.data)
  rec.onstop=async()=>{
   stream.getTracks().forEach(t=>t.stop())
   if(mic?.rec===rec){clearTimeout(mic.timer);mic=null;drawTransport()}
   if(song!==p.id)return
   try{await importHum(await new Blob(chunks).arrayBuffer(),target)}catch(e){trouble(e)}
  }
  rec.onerror=()=>{cancelMic();notify(tr('录音失败','Recording failed'))}
  rec.start();mic={stream,rec,timer:setTimeout(stopHum,90000)}
  drawTransport();notify(tr('请哼唱单声部旋律，再点停止','Hum one voice, then press Stop'))
 }catch(e){stream?.getTracks().forEach(t=>t.stop());trouble(e)}
 finally{humBusy=false}
}
function stopHum(){if(mic?.rec.state==='recording')mic.rec.stop()}
async function importHum(buffer,target=current().id){
 let song=p.id
 const b=await audio().decodeAudioData(buffer)
 if(song!==p.id)return
 if(b.duration>93)throw Error(tr('请使用 90 秒以内的单声部音频','Use a monophonic clip under 90 s'))
 const at=p.tracks.findIndex(a=>a.id===target)
 if(at<0)return
 chooseTrack(at)
 const base=recMode==='append'?end(current().notes):seekBeat
 const ns=transcribe(b.getChannelData(0),b.sampleRate,p.bpm,base)
 if(!ns.length)throw Error(tr('没有识别到稳定音高，请靠近麦克风','No stable pitch. Move closer to the mic.'))
 const rest=ns[0].t-base
 ns.forEach(n=>n.t-=rest);quantize(ns,grid)
 edit(()=>{current().notes=spliceTake(current().notes,ns,base,recMode);sel=new Set(ns.map(n=>n.id))},ns)
 centerPitch(ns[0].m);seek(base);showBeat(base);paint();notify(ns.length+tr(' 个音符 · 可撤销',' notes · Undo available'))
}
function arrangeDialog(){
 if(altView)return
 finishTake();halt()
 const sources=p.tracks.map((a,i)=>[i,a]).filter(([,a])=>a.notes.length&&!a.role&&a.sound!==12)
 if(!sources.length)return notify(tr('先录制一条旋律','Record a melody first'))
 const first=sources.find(([i])=>i===idx)||sources[0]
 let changeset
 modal(tr('生成伴奏','Accompaniment'),
 field(tr('主旋律','Melody'),select('source',sources.map(([i,a])=>[i,a.name]),first[0],'Melody'))+
 field(tr('风格','Style'),select('style',styles.map(s=>[s,s]),style,'Style'))+
 field(tr('和弦进行','Progression'),select('variation',['A','B','C'],variation,'Progression'))+
 '<p id="detected"></p><div id="chords"></div><p>'+tr('手动修改过的伴奏小节会保留。','Hand-edited backing bars stay intact.')+'</p>'+
 btn('tryBacking','Play',tr('试听','Preview'),'faint'),tr('应用','Apply'),()=>{
  const result=make();halt();edit(()=>{p=result;idx=+$('source').value;sel.clear()})
 })
 function update(){
  const a=p.tracks[+$('source').value];variation=+$('variation').value;changeset=progression(a.notes,variation)
  $('detected').textContent=tr('候选调性 · ','Estimated key · ')+chordName(keyOf(a.notes))
  $('chords').innerHTML=changeset.map((c,i)=>field(String(i+1),select('chord'+i,Array.from({length:24},(_,j)=>chordName(j)),c,'Bar '+(i+1)))).join('')
 }
 function make(){
  style=$('style').value
  return arrange(p,p.tracks[+$('source').value].id,style,changeset.map((_,i)=>+$('chord'+i).value),en?undefined:['和弦','低音','分解和弦','鼓组'])
 }
 $('source').onchange=$('variation').onchange=update;update()
 byId('tryBacking',()=>{if(position())halt();else{let q=make();runRange(q,0,lengthOf(q),false,'backing')}})
}


function settings(back=false){
 back=back===true;finishTake()
 const draft=back?{prompt:$('prompt').value,mode:$('aiMode').value,style:$('aiStyle').value,bars:$('bars').value,keep:$('keepTiming').checked}:null
 const vendor=api.provider||'OpenAI'
 modal(tr('设置','Settings')+' · 2.0.1',field(tr('界面','Interface'),select('chooseMode',[tr('简易','Simple'),tr('专业','Pro')],+pro,'Mode'))+
 field(tr('语言','Language'),select('locale',['简体中文','English'],+en,'Language'))+
 '<hr>'+field(tr('模型服务','Provider'),select('provider',Object.keys(providers).map(k=>[k,k]),vendor,'Provider'))+
 field('API URL',input('url',api.url??providers[vendor],'https://…/v1/chat/completions'))+
 field(tr('模型 ID','Model ID'),input('model',api.model))+
 field('API Key',input('secret',api.key,'','password'))+
 '<p>'+tr('密钥仅在本次会话有效。生成时会把指令和音符发往所选地址。切换服务会清空密钥。','Credentials last for this session. Generation sends the prompt and notes to the selected provider. Changing providers clears the key.')+'</p>'+
 (proxyAvailable()?'':'<p>'+tr('使用 AI 请从源码包启动 Start-Tapnote.command 或运行 python3 studio.py。','For AI, launch Start-Tapnote.command or python3 studio.py from the source package.')+'</p>'),
 tr('完成','Done'),()=>{
  api={provider:$('provider').value,url:$('url').value.trim(),model:$('model').value.trim(),key:$('secret').value.trim()}
  if(+$('locale').value!==+en)switchLang()
  setPro(!!+$('chooseMode').value)
  if(back){$('dialog').close();aiDialog(draft);return false}
 })
 function refresh(){const k=$('provider').value;$('url').readOnly=!!providers[k]&&k!=='Local'}
 $('provider').onchange=()=>{$('url').value=providers[$('provider').value];$('secret').value=$('model').value='';refresh()}
 $('url').oninput=()=>$('secret').value=''
 refresh()
}
const proxyAvailable=()=>location.protocol==='http:'&&location.hostname==='127.0.0.1'
function aiDialog(draft=null){
 if(altView)return
 finishTake();halt()
 const choices=['Custom','Cinematic','Lo-fi','Pop','Rock','Classical','R&B','Jazz']
 modal(tr('AI 编辑','AI edit'),
 '<textarea id="prompt" maxlength="1800" aria-label="Prompt" placeholder="'+tr('保留节奏，把旋律改得忧伤一点…','Keep the timing, make it wistful…')+'">'+esc(lastPrompt)+'</textarea>'+
 field(tr('操作','Action'),select('aiMode',[['edit',tr('编辑旋律','Edit')],['extend',tr('续写','Continue')],['arrange',tr('添加伴奏','Arrange')]],sel.size?'edit':'extend','Mode'))+
 field(tr('风格','Style'),select('aiStyle',choices.map(x=>[x,x]),'Custom','Style'))+
 field(tr('续写小节','Bars'),num('bars',4,1,32))+
 field(tr('保留节奏','Keep rhythm'),tick('keepTiming',locked))+
 '<div class="row split"><small>'+esc(current().name)+' · '+(sel.size?sel.size+tr(' 个已选',' selected'):loopRange?tr('选区','Range'):tr('当前轨道','Current track'))+'</small>'+
 btn('configure','Settings2',api.model||tr('配置模型','Set model'),'faint')+'</div>'+
 (!proxyAvailable()?'<p>'+tr('请从源码包双击 Start-Tapnote.command 打开本地 AI 版本。独立 HTML 可离线编辑。','Open Start-Tapnote.command in the source folder to use AI. This HTML works offline.')+'</p>':''),
 tr('生成候选','Generate'),async()=>{
  if(!proxyAvailable())throw Error(tr('请使用本地启动器。','Use the local launcher.'))
  if(!api.model||!api.url||(!api.key&&!['Local','Compatible'].includes(api.provider))){settings(true);return false}
  const task=taskFor(p,current(),sel,loopRange,$('aiMode').value,clamp(Math.round(+$('bars').value),1,32),$('aiStyle').value,$('prompt').value.trim(),$('keepTiming').checked||locked)
  lastPrompt=task.request.prompt
  const button=$('ok');button.textContent=tr('生成中…','Generating…')
  $('inlineError').textContent=''
  const ctrl=new AbortController();aiCancel=ctrl
  const timer=setTimeout(()=>ctrl.abort(),95000)
  try{
   const response=await fetch('/compose',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...api,system:directions,task:task.request}),signal:ctrl.signal})
   const body=await response.json().catch(()=>null)
   if(!response.ok||typeof body?.text!=='string')throw Error(composeError(response.status,body,api.provider,en))
   if(ctrl.signal.aborted||!button.isConnected)return false
   let options
   try{options=proposals(task,body.text)}
   catch{throw Error(tr('模型已回复，但没有符合音高、时长和选区要求的候选。请重试或缩短片段。','The model replied without a valid note variant. Retry or shorten the passage.'))}
   review(task,options,0);$('dialog').close();return false
  }catch(e){
   if(button.isConnected)trouble(ctrl.signal.aborted?tr('请求已超时。','Request timed out.'):
    e instanceof TypeError?tr('无法连接 Tapnote 本地服务，请检查启动器是否仍在运行。','Cannot reach Tapnote. Check that the launcher is running.'):e)
   return false
  }
  finally{clearTimeout(timer);button.textContent=tr('生成候选','Generate');if(aiCancel===ctrl)aiCancel=null}
 })
 const d=$('dialog');d.className='command'
 const rect=$('roll').getBoundingClientRect(),n=selected()[0]
 d.style.left=clamp(rect.left+(n?xx(n.t):keyW),8,innerWidth-d.offsetWidth-8)+'px'
 d.style.top=clamp(rect.top+(n?yy(n.m)+26:12),8,innerHeight-d.offsetHeight-8)+'px'
 function aiFields(){
  $('bars').disabled=$('aiMode').value!=='extend'&&(current().notes.length>0||!!loopRange)
  $('keepTiming').disabled=$('aiMode').value!=='edit'||locked
 }
 if(draft&&typeof draft.prompt==='string'){
  $('prompt').value=draft.prompt;$('aiMode').value=draft.mode;$('aiStyle').value=draft.style
  $('bars').value=draft.bars;$('keepTiming').checked=draft.keep
 }
 $('aiMode').onchange=aiFields;aiFields()
 byId('configure',()=>settings(true));$('prompt').focus()
}
function discardReview(){
 if(!altView)return
 halt();altView=null;$('review')?.remove()
 for(const el of [$('header'),$('tracks'),$('tools'),$('transport'),$('inspector'),$('bottom')])el.inert=false
}
function review(task,options,i){
 discardReview()
 const ops=changes(task,options[i])
 let chosen=new Set(ops),q=applyOps(p,task.trackId,ops)
 const el=document.createElement('div');el.id='review';$('workspace').append(el)
 const describe=n=>pitch(n.m)+' @ '+Number(n.t.toFixed(2))+' · '+Number(n.d.toFixed(2))+' ♩ · v'+n.v
 const label=op=>op.lane?'+ '+op.lane.name:(op.old?describe(op.old):'+')+(op.next?' → '+describe(op.next):' −')
 el.innerHTML='<div class="row wrap">'+select('variant',options.map((_,j)=>tr('版本 ','Take ')+(j+1)),i,'Version')+
 btn('original',null,tr('原版','Original'))+btn('candidate',null,tr('新版','New'),'active')+
 ib('ab','Play',tr('试听','Listen'))+ib('reject','X',tr('拒绝','Reject'))+btn('accept','Check',tr('接受','Accept'),'lime')+'</div>'+
 '<details><summary>'+ops.length+tr(' 处变更 · 红色删除，蓝色新增',' changes · red removed, cyan added')+'</summary><div>'+ops.map((op,j)=>'<label>'+tick('op'+j,true)+esc(label(op))+'</label>').join('')+'</div></details>'
 function display(original,listen=false){
  halt()
  altView={project:original?p:q,original,ops:[...chosen],changed:new Set([...chosen].map(o=>o.next?.id))}
  if(original)altView.changed.clear()
  $('original').classList.toggle('active',original);$('candidate').classList.toggle('active',!original)
  const {from,to}=task.request;showBeat(from)
  drawTracks();paint()
  if(listen)runRange(displayed(),from,to,false,'review')
 }
 byId('original',()=>display(true,true));byId('candidate',()=>display(false,true))
 byId('ab',()=>position()?halt():display(altView.original,true))
 byId('reject',()=>{discardReview();render()})
 byId('accept',()=>{discardReview();if(chosen.size)edit(()=>{p=q;sel.clear()});else render()})
 $('variant').onchange=e=>review(task,options,+e.target.value)
 ops.forEach((op,j)=>$('op'+j).onchange=e=>{
  if(e.target.checked)chosen.add(op);else chosen.delete(op)
  q=applyOps(p,task.trackId,[...chosen]);display(false)
 })
 for(const elm of [$('header'),$('tracks'),$('tools'),$('transport'),$('inspector'),$('bottom')])elm.inert=true
 display(false)
}
$('dialog').addEventListener('close',()=>{
 if($('dialog').open)return
 if(playKind==='backing')halt()
 aiCancel?.abort();$('dialog').replaceChildren()
})
async function init(){
 const last=await initStorage()
 p=last||demo(en);demoStart=!last;pristineDemo=!last
 panel=pro;centerPitch();render();initCanvas()
 const warm=()=>{if(typeof OfflineAudioContext!=='undefined')p.tracks.filter(a=>a.sound!==15).slice(0,5).forEach(loadVoice)}
 if(window.requestIdleCallback)window.requestIdleCallback(warm,{timeout:1400})
 else setTimeout(warm,240)
 document.addEventListener('pointerdown',()=>{if(p)loadVoice(current())},{once:true,capture:true})
 document.addEventListener('click',e=>{if(e.detail&&e.target.closest?.('button'))e.target.closest('button').blur()},true)
 requestAnimationFrame(animation)
}
init().catch(trouble)

