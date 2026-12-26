// Surge HTTP API does not document a response schema. Never use wall-clock
// request duration for a native measurement, nor assign by array position.
const own=(a:any,k:string)=>a!=null&&Object.prototype.hasOwnProperty.call(a,k)
function latency(a:any,scale:number,depth=0):number{
 if(depth>3||a==null)return -5
 if(typeof a==="object"){
  for(const [k,s] of [["latency_ms",1],["latencyMs",1],["delay_ms",1],["time_ms",1],["ms",1],["latency_s",1000],["seconds",1000]] as const)
   if(own(a,k))return latency(a[k],s,depth+1)
  const unit=String(a.unit??"").toLowerCase()
  if(/^(ms|milliseconds?)$/.test(unit))scale=1
  else if(/^(s|seconds?)$/.test(unit))scale=1000
  else if(unit)return -5
  if(/^(timeout|timed out)$/i.test(String(a.status??a.error)))return -1
  if(a.error||a.success===false)return -5
  for(const k of ["latency","delay","rtt","benchmark","time","value","result"])if(own(a,k))return latency(a[k],scale,depth+1)
  return -5
 }
 const t=String(a).trim()
 if(/^(timeout|timed out|超时)$/i.test(t))return -1
 const m=/^(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|seconds?|毫秒|秒)?$/i.exec(t)
 if(!m)return -5
 const n=Number(m[1])*(m[2]?(/^(s|seconds?|秒)$/i.test(m[2])?1000:1):scale)
 return Number.isFinite(n)&&n>0&&n<=60000?Math.max(1,Math.round(n)):-5
}
export function parseNative(body:any,ids:string[],aliases:string[],seconds:boolean){
 const root=body?.results??body?.result??body?.data??body?.policies??body
 const scale=/^(s|seconds?)$/i.test(body?.unit)?1000:/^(ms|milliseconds?)$/i.test(body?.unit)?1:seconds?1000:1
 return ids.map((id,i)=>{
  const keys=[id]
  if(aliases[i]&&aliases[i]!==id&&!ids.includes(aliases[i])&&aliases.filter(a=>a===aliases[i]).length===1)keys.push(aliases[i])
  for(const k of keys){
   if(Array.isArray(root)){
    const matches=root.filter(x=>(x?.identifier??x?.policy_name??x?.policy??x?.name)===k)
    if(matches.length===1)return latency(matches[0],scale)
   }else if(own(root,k))return latency(root[k],scale)
  }
  if(ids.length===1){
   const one=Array.isArray(root)&&root.length===1?root[0]:root
   const label=one?.identifier??one?.policy_name??one?.policy??one?.name
   if(!label||keys.includes(label))return latency(one,scale)
  }
  return -5
 })
}
// Diagnostic intentionally contains neither policy names nor raw response data.
export function shape(body:any,depth=0):string{
 if(body==null)return "null"
 if(depth>3||typeof body!=="object")return typeof body
 if(Array.isArray(body))return "["+shape(body[0],depth+1)+"]"
 const fields="results result data policies latency delay time ms rtt benchmark value success error status name identifier policy_name unit".split(" ")
 return "{"+Object.keys(body).slice(0,3).map(k=>(fields.includes(k)?k:"*")+":"+shape(body[k],depth+1)).join(",")+"}"
}
