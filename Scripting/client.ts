import {parseNative,shape,report} from "./policyTest"
import {fetch as sFetch} from "scripting"
import {append,snapshot,Histories} from "./native"
import {Config,Dashboard,DEFAULT,validate,DEFAULT_API_PORT,parseMcpPort,sampleIntervalOf} from "./model"
const KEY="surge-probe-ios-key",P="surge-probe-port",C="surge-probe-config",H="surge-probe-history",L="surge-probe-last",R="surge-probe-reset"
function secret(){try{return Keychain.get(KEY,{synchronizable:false})}catch{return null}}
export const hasKey=()=>!!secret()
export const localPort=()=>parseMcpPort(Storage.get<number>(P)??DEFAULT_API_PORT)
export const localConfig=():Config=>Storage.get<Config>(C)??DEFAULT
const DIAG="surge-probe-parser-013"
export const diagnostic=()=>Storage.get<ReturnType<typeof report>>(DIAG)
const suffix=(cfg=localConfig())=>cfg.method==="native"?(cfg.nativeSeconds?"-native-s":"-native-ms")+(cfg.nativeField?"-"+encodeURIComponent(cfg.nativeField):""):cfg.method==="warm"?"-warm":""
const hist=()=>Storage.get<Histories>(H+suffix())??{}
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
 validate(cfg);Storage.set(C,cfg);return snapshot(cfg,hist(),last())
}
function dashboard(connected:boolean,error?:string):Dashboard{
 const cfg=localConfig(),snap=snapshot(cfg,hist(),last()),r=snap.rows.find(x=>x.enabled)
 const summary=r?{...r,webMeasured:r.p95!=null,webMs:r.p95}:undefined
 return {snap,overview:connected||last()?{profile:"Surge",mode:cfg.method==="native"?"Surge 原生":cfg.method==="warm"?"复测":"HTTPS",policy:"首条监测线路",exit:r?.name??"—",exitReading:summary,updated:last()??Date.now()}:null,
 connectionVerified:connected,error,stale:!!error,sampleInterval:sampleIntervalOf(cfg)}
}
export const cached=()=>dashboard(false)
export async function clearHistory(){Storage.set(R,Date.now());Storage.set(H+suffix(),{});Storage.set(L+suffix(),0);return {dashboard:dashboard(hasKey())}}
// Only serialized policy strings enter this fixed local Surge job. No API key, remote code or response bodies.
export function makeJob(ids:string[],warm=false){
 return '(function(){var ids='+JSON.stringify(ids).replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029")+',pending=ids.length,out=[];'+
 'ids.forEach(function(id,i){var t=Date.now(),sent=false;function finish(v){if(sent)return;sent=true;out[i]=v;if(--pending)return;var mark="SPROBE1:"+out.join(",")+":END";console.log(mark);$done({result:mark});}'+
 'function request(pre){t=Date.now();try{$httpClient.get({url:"https://cp.cloudflare.com/generate_204",policy:id,timeout:'+(warm?3:5)+',"auto-redirect":false,"auto-cookie":false,headers:{"Cache-Control":"no-cache"}},function(e,r){if(pre&&!e&&Number(r&&r.status)===204)return request(false);finish(e||!r?-1:Number(r.status)===204?Math.max(0,Date.now()-t):-2)})}catch(e){finish(-3)}}request('+String(warm)+')})})();'
}
let running:Promise<any>|undefined
async function run(force:boolean){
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
 }else if(live.length){
  const result=await api("scripting/evaluate",{mock_type:"cron",script_text:makeJob(live,cfg.method==="warm"),timeout:7})
  const match=JSON.stringify(result??null).match(/SPROBE1:(-?\d+(?:,-?\d+)*):END/)
  if(!match)throw Error("Surge 未回传测速结果，请确认脚本权限。响应字段："+(typeof result==="object"?Object.keys(result||{}).slice(0,6).join(","):typeof result))
  values=match[1].split(",").map(Number)
  if(values.length!==live.length)throw Error("测速结果数量不匹配")
 }
 if(Storage.get<number>(R)!==reset||suffix(cfg)!==suffix())return {skipped:"history_reset"}
 let h=hist(),incomplete=0
 active.forEach((r,i)=>{
  const v=ids[i]?values[live.indexOf(ids[i]!)]:-4
  if(v<=-3)incomplete++
  h=append(h,r,[t,v>=0?v:null,v>=0?"OK":v===-5?"未完成 · 原生返回异常":v===-1?"请求失败":v===-2?"非 204":v===-3?"未完成 · 调用失败":"未完成 · 请重新选择节点"])
 })
 Storage.set(H+suffix(cfg),h);Storage.set(L+suffix(cfg),t)
 return {incomplete,warning}
}
async function sample(force:boolean){
 if(running)return running
 running=run(force)
 try{return await running}finally{running=undefined}
}
export async function probeNow(){return {result:await sample(true)}}
export async function loadDashboard():Promise<Dashboard>{
 if(!hasKey())return {snap:null,overview:null,connectionVerified:false,error:"请先设置 API Key"}
 try{const s=await sample(false);if(s.skipped)await policies();return dashboard(true,s.warning??(s.incomplete?"部分节点不可用，请重新读取线路":undefined))}
 catch(e){return dashboard(false,e instanceof Error?e.message:"读取失败")}
}
