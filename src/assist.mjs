import {limit,check,note,track,ordered,voices,protect,end} from './core.mjs'
export const providers={
 OpenAI:'https://api.openai.com/v1/chat/completions',
 Claude:'https://api.anthropic.com/v1/messages',
 Gemini:'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
 DeepSeek:'https://api.deepseek.com/chat/completions',
 Compatible:'',Local:'http://127.0.0.1:11434/v1/chat/completions'
}
// Never display raw HTTP response bodies, which may contain credentials or score data.
export function composeError(status,body,provider,en=false){
 const t=(cn,english)=>en?english:cn
 const e=body?.error
 const details=fields=>fields.filter(Boolean).join(' · ')
 const local={
  url:t('API 地址无效，请重新选择服务。','Invalid API URL. Reselect the provider.'),
  key:t('请检查密钥是否为空或带有不可见字符。','Check for an empty key or hidden characters.'),
  model:t('请填写模型 ID。','Enter a model ID.'),
  origin:t('请从本机启动器打开工作室。','Open the studio from the local launcher.'),
  too_large:t('选段太长，请缩短后重试。','Shorten the selection and try again.'),
  invalid_request:t('请求字段无效，请刷新工作室。','Invalid fields. Reload the studio.'),
  invalid_json:t('请求数据不完整，请刷新工作室。','Incomplete request. Reload the studio.'),
  content_type:t('请求格式不正确，请更新工作室。','Update the studio to send JSON.')
 }
 const network={
  ca_missing:t('Python 未找到根证书。请检查系统证书或 Python 证书安装。','Python could not find trusted roots. Check the system or Python CA bundle.'),
  certificate:t('无法验证服务证书。请检查系统时间和网络代理证书。','Certificate verification failed. Check the clock and proxy trust.'),
  tls:t('TLS 握手失败，请检查代理或网络。','TLS handshake failed. Check the proxy and network.'),
  timeout:t('连接超时，请稍后重试或缩短续写。','Request timed out. Retry or shorten the continuation.'),
  dns:t('无法解析服务域名，请检查网络或 DNS。','Host lookup failed. Check the network or DNS.'),
  connection:t('无法连接模型服务，请检查网络或服务地址。','Cannot connect. Check network and service URL.')
 }
 if(e?.source==='provider'){
  const n=e.status_code
  const hint=e.code==='insufficient_quota'?t('请检查 API 余额和用量上限。','Check API quota and billing.'):
   e.code==='model_not_found'||n===404?t('请检查模型 ID 及项目访问权限。','Check model ID and project access.'):
   n===401?t('服务拒绝了身份验证，请核对密钥。','Authentication failed. Check your API key.'):
   n===403?t('请核对项目和该接口的请求权限。','Check the project and endpoint permissions.'):
   n===429?t('请求受限，请稍后重试。','Rate limited. Try again later.'):
   n>=500?t('模型服务暂不可用。','Provider temporarily unavailable.'):
   t('服务未接受这次请求，请核对模型和请求参数。','The provider rejected the request. Check the model and parameters.')
  return details([provider+' HTTP '+n,hint,e.code||e.type,e.param,e.request_id])
 }
 if(e?.source==='network')return details([provider,network[e.kind]||network.connection,e.kind,e.verify_code])
 if(e?.source==='response')return details([provider,e.kind==='too_large'?
   t('返回内容过长，请减少小节数。','Response too large. Request fewer bars.'):
   t('未收到可用的模型文本，请核对接口格式。','No usable model text. Check response format.'),e.kind])
 if(e?.source==='local')return details(['Tapnote HTTP '+status,local[e.kind]||t('本地服务异常，请重启。','Restart the local service.'),e.kind])
 if(status===400&&!e)return t('旧版本机服务返回了空白 400，请重启新版启动器。','Legacy local 400. Restart with the updated launcher.')
 return details(['Tapnote HTTP '+status,t('本机服务响应异常，请重新启动。','Unexpected local response. Restart the launcher.')])
}
export function taskFor(p,source,selection,range,mode,bars,style,prompt,lock){
 const chosen=ordered(source.notes.filter(n=>selection.has(n.id)))
 const original=mode==='edit'?(chosen.length?chosen:ordered(source.notes.filter(n=>!range||n.t>=range[0]&&n.t<range[1]))):[]
 const start=mode==='extend'?end(source.notes):mode==='edit'&&original.length?original[0].t:range?.[0]??0
 const finish=mode==='extend'?start+bars*4:mode==='edit'&&original.length?end(original):range?.[1]??(mode==='arrange'?Math.max(4,Math.ceil(end(source.notes)/4)*4):bars*4)
 if(finish>limit||finish<=start||original.length>512)throw Error('Select a shorter passage')
 const context=mode==='extend'?ordered(source.notes).slice(-96):ordered(source.notes.filter(n=>n.t>=start-4&&n.t<finish+4)).slice(0,512)
 const pack=n=>[n.m,n.t,n.d,n.v]
 const request={mode,prompt,style,bpm:p.bpm,from:start,to:finish,sound:source.sound,context:context.map(pack),replace:original.map(pack),keepTiming:lock&&original.length>0}
 return {request,original,trackId:source.id}
}
export const directions='Return JSON only: {"variants":[{"tracks":[{"sound":0,"notes":[[64,0,0.5,90]]}]}]}. Provide two distinct usable variants. Each note is [integer MIDI pitch, absolute start beat, positive length in beats, integer velocity 1..127]. 4 beats/bar. All notes must fit [from,to]. For edit, return one replacement track, replacing ONLY replace notes, keepTiming means same count and order. For extend return one track with only the continuation. For arrange create 2-4 new backing tracks, no melody. Instruments 0 piano,1 Rhodes,2 mallets,3 organ,4 guitar,5 bass,6 strings,7 flute,8 synth,9 bells,10 pad,11 violin,12 GM drums,13 electric guitar,14 cello. No commentary.'
export function proposals(task,raw){
 const data=JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))
 const {mode,from,to,keepTiming}=task.request
 if(!Array.isArray(data?.variants))throw Error('Invalid JSON')
 const results=[]
 for(let alt of data.variants.slice(0,4)){
  try{
   if(!Array.isArray(alt.tracks)||!alt.tracks.length||alt.tracks.length>(mode==='arrange'?8:1))continue
   const result=alt.tracks.map(row=>{
    if(!Number.isInteger(row.sound)||row.sound<0||row.sound>14||!Array.isArray(row.notes)||!row.notes.length||row.notes.length>2048||keepTiming&&row.notes.length!==task.original.length)throw Error()
    const a=track(voices[row.sound][1],row.sound,62)
    a.notes=row.notes.map(([m,t,d,v],i)=>{
     if(keepTiming){t=task.original[i].t;d=task.original[i].d}
     if(!Number.isInteger(m)||m<0||m>127||!Number.isFinite(t)||!Number.isFinite(d)||t<from-.00001||d<.01||t+d>to+.00001||!Number.isInteger(v)||v>127||v<1)throw Error()
     return note(m,t,d,v)
    })
    return a
   })
   results.push(result)
  }catch{}
 }
 if(!results.length)throw Error('No valid variations')
 return results
}
// Whole tracks for orchestration, individual replace/insert/delete operations for note edits.
export function changes(task,alt){
 if(task.request.mode==='arrange')return alt.map(a=>({lane:a}))
 const ops=[],old=task.original,ns=alt[0].notes
 for(let i=0;i<Math.max(ns.length,old.length);i++){
  const a=old[i],b=ns[i]
  if(a&&b&&['m','t','d','v'].every(k=>a[k]===b[k]))continue
  if(a?.raw&&a.t===b?.t&&a.d===b.d)b.raw=a.raw
  ops.push({old:a,next:b})
 }
 return ops
}
export function applyOps(p,id,ops){
 const q=structuredClone(p),a=q.tracks.find(a=>a.id===id)
 if(!a)throw Error('Missing track')
 for(const op of ops){
  if(op.lane){q.tracks.push(op.lane);continue}
  if(op.old){protect(a,[op.old]);a.notes=a.notes.filter(n=>n.id!==op.old.id)}
  if(op.next){protect(a,[op.next]);a.notes.push(op.next)}
 }
 return check(q)
}
