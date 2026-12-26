import {rateRoutes} from "./analysis"
import {parseNative,shape,report} from "./policyTest"
import {fetch as sFetch} from "scripting"
import {analyze,classify,append,snapshot,Histories} from "./native"
import {Config,Dashboard,DEFAULT,validate,chartHoursOf,DEFAULT_API_PORT,parseMcpPort,sampleIntervalOf} from "./model"
const KEY="surge-probe-ios-key",P="surge-probe-port",C="surge-probe-config",H="surge-probe-history",L="surge-probe-last",R="surge-probe-reset"
function secret(){try{return Keychain.get(KEY,{synchronizable:false})}catch{return null}}
export const hasKey=()=>!!secret()
export const localPort=()=>parseMcpPort(Storage.get<number>(P)??DEFAULT_API_PORT)
export const localConfig=():Config=>Storage.get<Config>(C)??DEFAULT
const DIAG="surge-probe-parser-013"
export const diagnostic=()=>Storage.get<ReturnType<typeof report>>(DIAG)
const suffix=(cfg=localConfig())=>cfg.method==="native"?(cfg.nativeSeconds?"-native-s":"-native-ms")+(cfg.nativeField?"-"+encodeURIComponent(cfg.nativeField):""):cfg.method==="warm"?"-warm":""
// Six-hour UTC storage slots. A rolling seven-day interval intersects up to
// 29 slots. Only the current slot is written on each sampling pass.
const SLOT=6*3600000, SLOTS=29
type Block={slot:number,rows:Histories}
const slotKey=(mode:string,slot:number)=>"surge-probe-week-v1:"+mode+":"+((slot%SLOTS+SLOTS)%SLOTS)
function readBlock(mode:string,slot:number):Histories{
 const block=Storage.get<Block>(slotKey(mode,slot))
 return block?.slot===slot?block.rows:{}
}
function writeBlock(mode:string,slot:number,rows:Histories){
 if(Storage.set(slotKey(mode,slot),{slot,rows})===false)throw Error("未能保存采样，请检查本机存储空间")
}
function hist(hours=24,now=Date.now(),cfg=localConfig()):Histories{
 const mode=suffix(cfg),from=now-hours*3600000
 const out:Histories={}
 function merge(part:Histories){
  for(const r of cfg.routes){
   const block=part[r.id]
   if(!block||block.node!==r.node)continue
   for(const s of block.samples){
    if(s[0]<from||s[0]>now)continue
    if(!out[r.id])out[r.id]={node:r.node,samples:[]}
    out[r.id].samples.push(s)
   }
  }
 }
 // The previous build's data is read in place. New samples go only to slots.
 const old=Storage.get<Histories>(H+mode)
 if(old)merge(old)
 for(let i=Math.floor(from/SLOT);i<=Math.floor(now/SLOT);i++)merge(readBlock(mode,i))
 return out
}
function deleteHistory(mode:string){
 for(let i=0;i<SLOTS;i++)Storage.remove(slotKey(mode,i))
 Storage.remove(H+mode)
}
function cleanOld(mode:string,now:number){
 // Prune closed slots after downtime and retire legacy records only on expiry.
 const cutoff=now-7*86400000,edge=Math.floor(cutoff/SLOT)
 const legacy=Storage.get<Histories>(H+mode)
 if(legacy&&!(Object.values(legacy) as Histories[string][]).some(r=>r.samples.some(s=>s[0]>=cutoff)))Storage.remove(H+mode)
 for(let i=edge;i<edge+SLOTS;i++){
  const k=slotKey(mode,i),b=Storage.get<Block>(k)
  if(b&&b.slot<edge)Storage.remove(k)
 }
}

const last=()=>Storage.get<number>(L+suffix())??null
async function api(path:string,data?:unknown,key=secret(),port=localPort()){
 if(!key)throw Error("请先设置 API Key")
 let res:any
 try{res=await sFetch("http://127.0.0.1:"+parseMcpPort(port)+"/v1/"+path,{
  method:data?"POST":"GET",allowInsecureRequest:true,timeout:10,handleRedirect:async()=>null,
  headers:{"X-Key":key,"Content-Type":"application/json"},...(data?{body:JSON.stringify(data)}:{})
 })}catch{throw Error("无法连接本机 Surge，请检查 VPN、HTTP API 和端口")}
 if(res.status===401||res.status===403)throw Error("API Key 或权限不正确")
 if(res.status<200||res.status>=300)throw Error("Surge "+path.split("?")[0]+" 返回 HTTP "+res.status)
 const body=await res.text()
 try{return JSON.parse(body)}catch{if(path==="scripting/evaluate")return body;throw Error("未收到 Surge JSON 响应")}
}
async function policies(key=secret(),port=localPort()){
 const p=await api("policies?include_external=true",undefined,key,port)
 if(!Array.isArray(p?.proxies)||!Array.isArray(p["policy-groups"]))throw Error("无法读取 Surge 策略列表")
 return p
}
export async function saveKey(key:string,port:number){
 const k=key.trim()||secret()
 if(!k)throw Error("请输入 API Key")
 await policies(k,port)
 if(k!==secret()&&!Keychain.set(KEY,k,{synchronizable:false,accessibility:"first_unlock_this_device"}))throw Error("无法保存到本机钥匙串")
 Storage.set(P,port)
}
export type Choice={name:string,id:string,policy?:string}
type Bucket={group:string,items:Choice[]}
function groupMap(source:any){
 const map=new Map<string,any[]>()
 const root=source?.groups??source?.["policy-groups"]??source
 const put=(g:string,a:any)=>{
  const members=Array.isArray(a)?a:a?.policies??a?.options??a?.members??a?.proxies??a?.["policy-names"]??a?.["sub-policies"]??a?.subPolicies
  if(g&&Array.isArray(members))map.set(g,members)
 }
 if(Array.isArray(root))for(const item of root)put(item?.name??item?.group,item)
 else if(root&&typeof root==="object")for(const [g,a] of Object.entries(root))put(g,a)
 return map
}
export function catalog(p:any,groups:any={},manual:any={}):Bucket[]{
 const local=[...new Set<string>(["DIRECT",...p.proxies.filter((n:any)=>typeof n==="string")])]
 const localSet=new Set(local)
 const members=groupMap(groups)
 for(const [group,list] of groupMap(manual))if(!members.get(group)?.length)members.set(group,list)
 const raw:any[]=Array.isArray(p["external-policies"])?p["external-policies"]:[]
 const byID=new Map<string,any>(),byName=new Map<string,any[]>(),byGroup=new Map<string,any[]>()
 for(const e of raw){
  if(!e?.identifier||!e.name||!e.group||byID.has(e.identifier))continue
  byID.set(e.identifier,e)
  for(const [map,k] of [[byName,e.name],[byGroup,e.group]] as const){
   if(!map.has(k))map.set(k,[])
   map.get(k)!.push(e)
  }
 }
 const names=new Set<string>([...p["policy-groups"].filter((g:any)=>typeof g==="string"),...byGroup.keys()])
 const buckets:Bucket[]=[{group:"内置与本地",items:local.map(name=>({name,id:name,policy:name}))}]
 const follow:Choice[]=[]
 for(const g of names){
  follow.push({name:g,id:g,policy:g})
  const items:Choice[]=[],seen=new Set<string>(),visited=new Set<string>()
  function add(name:string,policy:string){
   if(!name||!policy||seen.has(policy))return
   seen.add(policy)
   items.push({name,id:JSON.stringify(["member",g,name,policy]),policy})
  }
  function visit(group:string){
   if(visited.has(group))return
   visited.add(group)
   for(const e of byGroup.get(group)??[])add(e.name,e.identifier)
   for(const m of members.get(group)??[]){
    const name=typeof m==="string"?m:m?.name??m?.policy??m?.policyName??m?.policy_name
    const id=m?.identifier??m?.policyIdentifier??m?.policy_identifier??m?.id
    const e=byID.get(id)??byID.get(name)
    if(e){add(e.name,e.identifier);continue}
    if(typeof name!=="string"||String(id??name).startsWith("POLICY::"))continue
    if(names.has(name)){visit(name);continue}
    const source=m?.group??m?.sourceGroup
    const matches=(byName.get(name)??[]).filter(x=>!source||x.group===source)
    if(!source&&localSet.has(name)){add(name,name);continue}
    for(const x of matches)add(x.name,x.identifier)
   }
  }
  visit(g)
  const counts=new Map<string,number>()
  for(const x of items)counts.set(x.name,(counts.get(x.name)??0)+1)
  const used=new Set<string>()
  for(const x of items){
   if((counts.get(x.name)??0)>1)x.name+=" · "+(byID.get(x.policy!)?.group??"本地")
   const label=x.name
   for(let i=2;used.has(x.name);i++)x.name=label+" ("+i+")"
   used.add(x.name)
  }
  if(items.length)buckets.push({group:g,items})
 }
 if(follow.length)buckets.push({group:"跟随策略组",items:follow})
 return buckets
}
async function readGroups(){try{return await api("policy_groups")}catch{return {}}}
// Fetch only membership, never profile contents. Called on explicit discovery, not every widget refresh.
async function selectDetails(){
 try{
  const script_text='(function(){var groups=$surge.selectGroupDetails().groups;var data="SPGROUPS:"+encodeURIComponent(JSON.stringify(groups))+":END";console.log(data);$done({result:data})})();'
  const r=await api("scripting/evaluate",{mock_type:"cron",script_text,timeout:3})
  const match=JSON.stringify(r??null).match(/SPGROUPS:([^:"]+):END/)
  if(match)return JSON.parse(decodeURIComponent(match[1]))
 }catch{}
 return {}
}
export async function discover(){
 const p=await policies(),groups=await readGroups()
 const initial=catalog(p,groups)
 const found=new Set(initial.slice(1,-1).map(b=>b.group))
 if(!p["policy-groups"].some((g:string)=>!found.has(g)))return initial
 return catalog(p,groups,await selectDetails())
}
export async function saveConfig(cfg:Config){
 validate(cfg);Storage.set(C,cfg);return snapshot(cfg,hist(Math.max(24,chartHoursOf(cfg)),Date.now(),cfg),last())
}
function dashboard(connected:boolean,error?:string,widget=false):Dashboard{
 const cfg=localConfig(),now=Date.now()
 // Widgets only need the 24-hour score and a one-day chart.
 const target=widget?{...cfg,chartHours:24 as const}:cfg
 const history=hist(Math.max(24,chartHoursOf(target)),now,target)
 const snap=snapshot(target,history,last(),now),r=snap.rows.find(x=>x.enabled)
 if(widget){
  const [from,to]=Storage.get<number[]>("surge-probe-peak-hours-v1")??[19,23]
  const ratings=rateRoutes(snap.rows,analyze(cfg,history,from,to,now,1),1)
  for(const row of snap.rows){
   const rating=ratings.find(x=>x.id===row.id)
   row.score=rating?.score
   row.reference=rating?.peakIncluded===false
  }
 }
 const summary=r?{...r,webMeasured:r.p95!=null,webMs:r.p95}:undefined
 return {snap,overview:connected||last()?{profile:"Surge",mode:cfg.method==="native"?"Surge 原生":cfg.method==="warm"?"复测":"HTTPS",policy:"首条监测线路",exit:r?.name??"—",exitReading:summary,updated:last()??0}:null,
 connectionVerified:connected,error,stale:!!error,sampleInterval:sampleIntervalOf(cfg)}
}
export const cached=()=>dashboard(false)
export async function clearHistory(){Storage.set(R,Date.now());deleteHistory(suffix());Storage.set(L+suffix(),0);return {dashboard:dashboard(hasKey())}}
// Only serialized policy strings enter this fixed local Surge job. No API key, remote code or response bodies.
export function makeJob(ids:string[],warm=false){
 return '(function(){var ids='+JSON.stringify(ids).replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029")+',pending=ids.length,out=[];'+
 'ids.forEach(function(id,i){var t=Date.now(),sent=false;function finish(v){if(sent)return;sent=true;out[i]=v;if(--pending)return;var mark="SPROBE1:"+out.join(",")+":END";console.log(mark);$done({result:mark});}'+
 'function request(pre){t=Date.now();try{$httpClient.get({url:"https://cp.cloudflare.com/generate_204",policy:id,timeout:'+(warm?3:5)+',"auto-redirect":false,"auto-cookie":false,headers:{"Cache-Control":"no-cache"}},function(e,r){if(pre&&!e&&Number(r&&r.status)===204)return request(false);finish(e||!r?-1:Number(r.status)===204?Math.max(0,Date.now()-t):-2)})}catch(e){finish(-3)}}request('+String(warm)+')})})();'
}
const CROSS="surge-probe-google-check-v1"
export const crossEnabled=()=>Storage.get<boolean>(CROSS)!==false
export const setCrossEnabled=(on:boolean)=>Storage.set(CROSS,on)
export function insights(from:number,to:number,days:1|7=7){
 const cfg=localConfig(),now=Date.now(),history=hist(days*24,now,cfg)
 const data=analyze(cfg,history,from,to,now,days),rows=snapshot(cfg,history,last(),now,days,false).rows
 return {...data,rows,ratings:rateRoutes(rows,data,days)}
}
const reading=(v:number)=>v>0?v+" ms":v===-1?"超时":"未完成"
export function crossHistory(){
 const cfg=localConfig()
 if(cfg.method!=="native")return []
 const h=hist(),now=Date.now()
 return cfg.routes.filter(r=>r.enabled&&h[r.id]?.node===r.node).flatMap(r=>
  h[r.id].samples.filter(s=>s[3]&&s[0]>=now-86400000&&s[0]<=now).map(s=>({
   at:s[0],name:r.name,reason:s[3]!.reason,primary:reading(s[1]??-1),other:reading(s[3]!.google)
  }))).sort((a,b)=>b.at-a.at)
}
export async function compareOnce(){
 if(running)return "正在采样，请稍后再试"
 if(localConfig().method!=="native")return "请先保存原生测速设置"
 const task:Promise<{comparison?:string,warning?:string,skipped?:string}>=run(true,true)
 running=task
 try{
  const result=await task
  return result.comparison||result.warning||"没有可对照的固定节点"
 }finally{running=undefined}
}
let running:Promise<any>|undefined
async function run(force:boolean,compare=false){
 const checks=new Map<string,{reason:string,google:number}>()
 const cfg=localConfig(),t=Date.now(),reset=Storage.get<number>(R),active=cfg.routes.filter(r=>r.enabled)
 if(!active.length)return {skipped:"no_routes"}
 const histCache=hist()
 if(!force&&(!cfg.enabled||(t-(last()||0)<sampleIntervalOf(cfg)*60000&&active.every(r=>histCache[r.id]?.node===r.node))))return {skipped:"interval"}
 const p=await policies()
 // Revalidate a pinned member by identity, independent of aliases and current group selection.
 const external=new Map<string,string>((p["external-policies"]??[]).map((x:any)=>[x.identifier,x.name]))
 const local=new Set(["DIRECT",...p.proxies])
 const ids=active.map(r=>{
  if(!r.node.startsWith('["member",'))return local.has(r.node)||p["policy-groups"].includes(r.node)?r.node:undefined
  try{
   const [,group,name,id]=JSON.parse(r.node)
   if(typeof name!=="string"||!name||typeof id!=="string"||!group)return undefined
   if(external.get(id)===name||(local.has(id)&&name===id))return id
  }catch{}
  return undefined
 })
 const live=[...new Set<string>(ids.filter((x):x is string=>!!x))]
 let values:number[]=[]
 let warning:string|undefined
 if(live.length&&cfg.method==="native"){
  let data:any

  const aliases=live.map(id=>{
   const name=external.get(id)
   return name&&[...external.values()].filter(v=>v===name).length===1&&!local.has(name)&&!p["policy-groups"].includes(name)?name:""
  })
  let diag:ReturnType<typeof report>|undefined
  async function test(keys:string[],labels:string[]){
   try{
    const response=await api("policies/test",{policy_names:keys,url:"https://cp.cloudflare.com/generate_204"})
    const info=report(response,keys,labels)
    if(!diag||(!diag.fields.length&&info.fields.length)){diag=info;data=response}
    else if(cfg.nativeSingle){diag.matched+=info.matched;diag.total+=info.total}
    return parseNative(response,keys,labels,!!cfg.nativeSeconds,cfg.nativeField)
   }catch(e){
    warning="原生测速不可用。"+(e instanceof Error?e.message:"请改用预热后复测")
    return keys.map(()=>-5)
   }
  }
  if(cfg.nativeSingle){
   for(let i=0;i<live.length;i+=3){
    const results=await Promise.all(live.slice(i,i+3).map((id,j)=>test([id],[aliases[i+j]])))
    values.push(...results.flat())
   }
  }else values=await test(live,aliases)
  const info=diag as ReturnType<typeof report>|undefined
  if(info)Storage.set(DIAG,info)
  if(!warning&&values.includes(-5)&&info){
   const sample=info.fields.map(x=>x.key+"="+x.value).join(" · ")||shape(data).slice(0,100)
   warning="原生匹配 "+info.matched+"/"+info.total+" · "+sample+"。"+(info.matched<info.total?"请在设置中尝试逐条测试。":"请核对设置中的延迟字段与单位。")
  }
  if((compare||crossEnabled())&&Storage.get<number>(R)===reset&&suffix(cfg)===suffix()){
   const candidates=live.map((id,i)=>{
    const route=active[ids.indexOf(id)],history=histCache[route.id]
    const reason=compare?"手动":classify(history?.node===route.node?history.samples:[],t,values[i],sampleIntervalOf(cfg),true).reason
    return {id,i,route,reason}
   }).filter(x=>x.reason&&!p["policy-groups"].includes(x.id)&&x.id!=="DIRECT"&&(values[x.i]>0||values[x.i]===-1))
   async function verify(batch:typeof candidates){
    const keys=batch.map(x=>x.id),labels=batch.map(x=>aliases[x.i])
    let google=keys.map(()=>-5)
    try{
     const body=await api("policies/test",{policy_names:keys,url:"https://www.google.com/generate_204"})
     google=parseNative(body,keys,labels,!!cfg.nativeSeconds,cfg.nativeField)
    }catch{}
    batch.forEach((x,j)=>checks.set(x.id,{reason:x.reason,google:google[j]??-5}))
   }
   if(cfg.nativeSingle){
    for(let i=0;i<candidates.length;i+=3)await Promise.all(candidates.slice(i,i+3).map(x=>verify([x])))
   }else if(candidates.length)await verify(candidates)
   if(compare){
    const lines=live.map((id,i)=>{
     const c=checks.get(id)
     return active[ids.indexOf(id)].name+" · Cloudflare "+reading(values[i])+" · Google "+(c?reading(c.google):"未测试")
    })
    return {comparison:lines.length?"手动对照（不计入历史）\n"+lines.join("\n"):undefined,warning}
   }
  }
 }else if(live.length){
  const result=await api("scripting/evaluate",{mock_type:"cron",script_text:makeJob(live,cfg.method==="warm"),timeout:7})
  const match=JSON.stringify(result??null).match(/SPROBE1:(-?\d+(?:,-?\d+)*):END/)
  if(!match)throw Error("Surge 未回传测速结果，请确认脚本权限。响应字段："+(typeof result==="object"?Object.keys(result||{}).slice(0,6).join(","):typeof result))
  values=match[1].split(",").map(Number)
  if(values.length!==live.length)throw Error("测速结果数量不匹配")
 }
 if(compare)return {comparison:"无可用固定节点，检查节点选择后重试"}
 if(Storage.get<number>(R)!==reset||suffix(cfg)!==suffix())return {skipped:"history_reset"}
 const mode=suffix(cfg),slot=Math.floor(t/SLOT)
 const existing=readBlock(mode,slot)
 let h=existing,incomplete=0
 const recent=hist(24,t,cfg)
 active.forEach((r,i)=>{
  const v=ids[i]?values[live.indexOf(ids[i]!)]:-4
  if(v<=-3)incomplete++
  const prior=recent[r.id]
  const mark=classify(prior?.node===r.node?prior.samples:[],t,v,sampleIntervalOf(cfg),cfg.method==="native")
  h=append(h,r,[t,v>=0?v:null,v>=0?"OK":v===-5?"未完成 · 原生返回异常":v===-1?"请求失败":v===-2?"非 204":v===-3?"未完成 · 调用失败":"未完成 · 请重新选择节点",checks.get(ids[i]??""),mark])
 })
 writeBlock(mode,slot,h)
 Storage.set(L+mode,t)
 if(!Object.keys(existing).length)cleanOld(mode,t)
 return {incomplete,warning}
}
async function sample(force:boolean){
 if(running)return running
 running=run(force)
 try{return await running}finally{running=undefined}
}
export async function probeNow(){return {result:await sample(true)}}
export async function loadDashboard(widget=false):Promise<Dashboard>{
 if(!hasKey())return {snap:null,overview:null,connectionVerified:false,error:"请先设置 API Key"}
 try{const s=await sample(false);if(s.skipped)await policies();return dashboard(true,s.warning??(s.incomplete?"部分节点不可用，请重新读取线路":undefined),widget)}
 catch(e){return dashboard(false,e instanceof Error?e.message:"读取失败",widget)}
}
