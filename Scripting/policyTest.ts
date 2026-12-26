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
const fieldsOf=(body:any)=>body?.results??body?.result??body?.data??body?.policies??body
const clean=(s:string)=>s.normalize("NFC").replace(/[\u200b\ufe0f]/g,"").trim()
function resolveRows(body:any,ids:string[],aliases:string[]){
 const root=fieldsOf(body)
 const array=Array.isArray(root)
 const identity=(x:any)=>x?.identifier??x?.policy_name??x?.policy??x?.name
 const direct=!array&&typeof identity(root)==="string"
 const entries:[string,any][]=array?root.map((x:any)=>[identity(x),x]):direct?[[identity(root),root]]:Object.entries(root??{})
 const requested=[...ids,...aliases].filter(Boolean).map(clean)
 return ids.map((id,i)=>{
  const alias=aliases[i]
  const keys=[id]
  if(alias&&alias!==id&&requested.filter(x=>x===clean(alias)).length===1)keys.push(alias)
  for(const k of keys){
   const exact=entries.filter(([key])=>key===k)
   if(exact.length>1)return undefined
   const matches=exact.length?exact:entries.filter(([key])=>typeof key==="string"&&clean(key)===clean(k))
   if(!matches.length)continue
   if(matches.length!==1||(!exact.length&&requested.filter(x=>x===clean(k)).length!==1))return undefined
   const row=matches[0][1],tag=identity(row)
   if(tag!=null&&(typeof tag!=="string"||!keys.some(key=>tag===key||(clean(key)===clean(tag)&&requested.filter(x=>x===clean(key)).length===1))))return undefined
   return row
  }
  // A single named result for another policy is never an anonymous reading.
  if(ids.length!==1||direct)return undefined
  if(array)return root.length===1&&entries[0][0]==null?root[0]:undefined
  if(typeof root==="number"||typeof root==="string")return root
  if(entries.some(([k,v])=>/^(receive|latency|delay|rtt|ms|time|value|http|status|error|benchmark|latency_ms|latency_s)$/i.test(k)&&typeof v!=="object"))return root
  return undefined
 })
}
const norm=(k:string)=>k.toLowerCase().replace(/[-_ ]/g,"")
const explicit=(k:string)=>/(milliseconds|msec|ms)$/.test(k)?1:/(seconds|sec|_s)$/.test(k)?1000:0
const fieldOK=(k:string)=>/^[A-Za-z][A-Za-z0-9_ -]{0,47}$/.test(k)&&!/^(__proto__|constructor|prototype|id|port|timestamp|status|statuscode|error|code|success|count|index)$/i.test(k)
function metric(row:any,scale:number,field:string):number{
 if(!row||typeof row!=="object")return field?-5:latency(row,scale)
 if(/^(timeout|timed out)$/i.test(String(row.status??row.error)))return -1
 if(row.error||row.success===false)return -5
 if(/^(ms|milliseconds?)$/i.test(row.unit))scale=1
 else if(/^(s|seconds?)$/i.test(row.unit))scale=1000
 else if(row.unit)return -5
 if(field)return fieldOK(field)&&own(row,field)?latency(row[field],explicit(field.toLowerCase())||scale):-5
 // iOS policy tests may expose several component timings together.
 // Keep receive distinct from connection setup and first-round total.
 if(own(row,"receive"))return latency(row.receive,scale)
 const std=latency(row,scale)
 if(std!==-5)return std
 const list=Object.keys(row)
 // Prefer an explicit web timing over a TCP or TLS component. Never take the first number.
 for(const stem of ["httplatency","httprtt","httpdelay","httpresponsetime","httpresponse","httptime","http","https","web","webtime","weblatency","testlatency","testtime","totalduration","totaltime","total","elapsedtime","elapsed","duration","roundtriptime","roundtrip","responsetime","benchmarktime","policytesttime","pingtime","delay","latency","rtt"]){
  const k=list.find(k=>norm(k).replace(/(milliseconds|seconds|msec|ms|sec)$/,"").replace(/s$/,s=>k.endsWith("_s")?"":s)===stem)
  if(k)return latency(row[k],explicit(k.toLowerCase())||scale)
 }
 return -5
}
export function parseNative(body:any,ids:string[],aliases:string[],seconds:boolean,field=""){
 if(typeof body?.unit==="string"&&body.unit&&!/^(ms|milliseconds?|s|seconds?)$/i.test(body.unit))return ids.map(()=>-5)
 const scale=/^(s|seconds?)$/i.test(body?.unit)?1000:/^(ms|milliseconds?)$/i.test(body?.unit)?1:seconds?1000:1
 return resolveRows(body,ids,aliases).map(row=>metric(row,scale,field))
}
export function report(body:any,ids:string[],aliases:string[]){
 const rows=resolveRows(body,ids,aliases)
 const row=rows.find(r=>r&&typeof r==="object"&&!Array.isArray(r))
 const fields:{key:string,value:number}[]=[]
 if(row)for(const [key,v] of Object.entries(row)){
  if(fieldOK(key)&&!ids.includes(key)&&!aliases.includes(key)&&typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<1e7)fields.push({key,value:Number(v.toPrecision(6))})
 }
 const matched=rows.filter(x=>x!==undefined).length
 return {matched,total:ids.length,fields:fields.slice(0,12)}
}
// Diagnostic intentionally contains neither policy names nor raw response data.
export function shape(body:any,depth=0):string{
 if(body==null)return "null"
 if(depth>3||typeof body!=="object")return typeof body
 if(Array.isArray(body))return "["+shape(body[0],depth+1)+"]"
 const fields="results result data policies latency delay time ms rtt benchmark value success error status name identifier policy_name unit".split(" ")
 return "{"+Object.keys(body).slice(0,3).map(k=>(fields.includes(k)?k:"*")+":"+shape(body[k],depth+1)).join(",")+"}"
}
