import {Explorer,Ratings} from "./review"
import type {Incident} from "./native"
import {sustained} from "./native"
import {Navigation,NavigationStack,Script,ScrollView,VStack,HStack,Text,Image,Spacer,Button,SecureField,TextField,Toggle,Picker,RoundedRectangle,useState,useEffect,useMemo,Widget} from "scripting"
import {crossEnabled,setCrossEnabled,compareOnce,insights,diagnostic,hasKey,saveKey,localPort,localConfig,cached,loadDashboard,discover,saveConfig,probeNow,clearHistory,Choice} from "./client"
import {Config,Dashboard,Route,Row,COLORS,newRoute,pct,time,MAX_VISIBLE,displayed,CHART_HOURS,ChartHours,chartHoursOf,chartBucket,parseMcpPort,DEFAULT_API_PORT,SAMPLE_INTERVALS,DEFAULT_SAMPLE_INTERVAL,sampleIntervalOf,DEFAULT_CELLULAR_INTERVAL,cellularIntervalOf} from "./model"
import {Header,Summary,Footer,EmptyPanel,panelState,hasPanelData,PanelActionLabel,routeHeaderColor,T1,T2,CARD,BLUE,GREEN,ORANGE,RED} from "./views"
import {MonitorAutosave,SaveState,DraftRecord,recoverDraft,sameConfig} from "./autosave"
const DRAFT_KEY="surge-probe-monitor-draft-v1"
let activeAutosave:MonitorAutosave|null=null
let stopPanelTimer:(()=>void)|null=null
let activeWork:Promise<void>|null=null
const err=(e:unknown)=>e instanceof Error?e.message:"操作失败";
function Card({children,title,accessory}:{children:any,title:string,accessory?:any}){
 const heading=<Text font={17} fontWeight="semibold" foregroundStyle={T1}>{title}</Text>
 return <VStack alignment="leading" spacing={10} padding={13} frame={{maxWidth:"infinity",alignment:"leading"}} background={<RoundedRectangle cornerRadius={14} fill={CARD}/>} >{accessory?<HStack spacing={6}>{heading}<Spacer minLength={0}/>{accessory}</HStack>:heading}{children}</VStack>
}
type ConnectionState="missing"|"unverified"|"testing"|"verified"|"failed"
function ConnectionIndicator({state}:{state:ConnectionState}){
 const states={missing:{symbol:"key.fill",color:ORANGE,label:"尚未设置 Key"},unverified:{symbol:"clock",color:T2,label:"连接待验证"},testing:{symbol:"ellipsis.circle",color:T2,label:"正在验证连接"},verified:{symbol:"checkmark.circle.fill",color:GREEN,label:"连接已验证"},failed:{symbol:"exclamationmark.circle.fill",color:RED,label:"最近连接验证或保存失败"}} as const
 const s=states[state];
 return <Image systemName={s.symbol} font={15} foregroundStyle={s.color} accessibilityLabel={s.label}/>
}
const fieldLabel=(label:string)=><Text font={14} foregroundStyle={T1} frame={{width:44,alignment:"leading"}} accessibilityHidden>{label}</Text>
const note=(t:string)=> <Text font={12} foregroundStyle={T2}>{t}</Text>
// Only ordinary stacks, with explicit row heights and identical flexible
// cells. Avoid GeometryReader inside a vertical ScrollView: its reported
// height can collapse even while its drawn children overflow the card.
function HistoryTable({rows}:{rows:Row[]}){
 const active=rows.filter(r=>r.enabled);
 if(!active.length)return note("暂无监测线路")
 const latency=(n:number|null)=>n==null?"—":String(Math.round(n));
 const metrics=[
  {label:"最高 ms",value:(r:Row)=>latency(r.max)},{label:"最低 ms",value:(r:Row)=>latency(r.min)},
  {label:"平均 ms",value:(r:Row)=>latency(r.mean??null)},{label:"极差 ms",value:(r:Row)=>latency(r.max==null||r.min==null?null:r.max-r.min)},
  {label:"P50 ms",value:(r:Row)=>latency(r.median)},{label:"P95 ms",value:(r:Row)=>latency(r.p95)},
  {label:"相邻波动 ms",value:(r:Row)=>latency(r.jitter)},{label:"请求失败率",value:(r:Row)=>pct(r.failureRate)},
  {label:"成功请求次数",value:(r:Row)=>String(r.count-r.failed)},{label:"请求失败次数",value:(r:Row)=>String(r.failed)},{label:"未完成次数",value:(r:Row)=>String(r.incomplete??0)}
 ]
 const groups=Array.from({length:Math.ceil(active.length/4)},(_,i)=>active.slice(i*4,i*4+4));
 const headHeight=26,rowHeight=21,gap=5
 const label=(text:string)=><Text font={11} foregroundStyle={T2} lineLimit={1} minScaleFactor={0.8} frame={{width:68,alignment:"leading"}}>{text}</Text>
 const cellFrame={minWidth:0,maxWidth:"infinity",alignment:"center"} as const
 const value=(id:string,text:string,color:any=T1)=><Text key={id} font={12} foregroundStyle={text==="—"?T2:color} monospacedDigit lineLimit={1} minScaleFactor={0.7} frame={cellFrame}>{text}</Text>
 // The outer HStack owns its fixed height; the child Text frames only
 // establish width. Each row therefore contributes height to the parent.
 const row=(name:string,cells:any[],height=rowHeight)=><HStack key={name} spacing={gap} frame={{height}}>{label(name)}{cells}</HStack>
 return <VStack alignment="leading" spacing={12}>
  {groups.map((group,i)=>{
   const hasStatus=group.some(r=>!!r.lastStatus&&r.lastStatus!=="HTTPS"&&r.lastStatus!=="OK");
   return <VStack key={"history-"+i} alignment="leading" spacing={0}>
    {row("线路",group.map(r=><Text key={r.id} font={11} fontWeight="semibold" foregroundStyle={routeHeaderColor(r.color)} lineLimit={1} minScaleFactor={0.65} accessibilityLabel={r.name} frame={cellFrame}>{r.name}</Text>),headHeight)}
    {metrics.map(m=>row(m.label,group.map(r=>value(r.id,m.value(r)))))}
    {row("最新时间",group.map(r=>value(r.id,r.lastAt?stamp(r.lastAt):"未采样",T2)))}
    {hasStatus?row("最新状态",group.map(r=>value(r.id,r.lastStatus&&r.lastStatus!=="HTTPS"&&r.lastStatus!=="OK"?String(r.lastStatus).startsWith("未完成")?"未完成":String(r.lastStatus):"—",r.lastStatus==="HTTPS 失败"?RED:ORANGE))):null}
   </VStack>
  })}
 </VStack>
}
const HOURS_KEY="surge-probe-peak-hours-v1"
const hoursList=Array.from({length:24},(_,i)=>i)
const hh=(h:number)=>String(h).padStart(2,"0")+":00"
const stamp=(t:number)=>{const d=new Date(t);return (d.getMonth()+1)+"/"+d.getDate()+" "+time(t)}
const duration=(ms:number)=>ms<60000?Math.floor(ms/1000)+" 秒":Math.floor(ms/60000)+" 分 "+Math.floor(ms/1000%60)+" 秒"
function IncidentCard({events,period}:{events:Incident[],period:string}){
 const [page,setPage]=useState(0)
 const [selected,select]=useState("")
 const [detailPage,setDetail]=useState(0)
 const [all,showAll]=useState(false)
 const continuous=events.filter(sustained)
 const pending=events.filter(e=>e.phase==="待确认")
 const brief=events.filter(e=>!sustained(e)&&e.phase==="已恢复")
 const gaps=events.filter(e=>!sustained(e)&&e.phase==="采样中断")
 const extra=brief.length+gaps.length
 const visible=all?events:events.filter(e=>sustained(e)||e.phase==="待确认")
 const current=Math.min(page,Math.max(0,Math.ceil(visible.length/4)-1))
 const active=continuous.filter(e=>e.phase==="仍在持续")
 const pager=(pos:number,n:number,set:(v:number)=>void)=><HStack spacing={9}>
  <Button title="上一页" buttonStyle="plain" disabled={pos===0} action={()=>set(pos-1)}/>
  {note((pos+1)+" / "+n)}
  <Button title="下一页" buttonStyle="plain" disabled={pos+1>=n} action={()=>set(pos+1)}/>
 </HStack>
 return <Card title={"异常事件 · "+period}>
  <Text font={13} foregroundStyle={active.length?ORANGE:T1}>{"连续异常 "+continuous.length+" 起　仍在持续 "+active.length+" 起　待确认 "+pending.length+" 起"}</Text>
  {extra?<Button title={(all?"收起":"查看")+"短时波动 "+brief.length+" 起 · 采样中断未确认 "+gaps.length+" 起"} buttonStyle="plain" action={()=>{showAll(!all);setPage(0);select("");setDetail(0)}}/>:null}
  {!visible.length?note(extra?"没有连续异常或待确认记录。短时波动和中断记录已单独保留。":"所选时段没有触发记录。"):null}
  {visible.slice(current*4,current*4+4).map(e=>{
   const count=e.items.length,show=selected===e.id
   const last=e.items[count-1],google=last.sample[3]?.google
   const latest=last.sample[1]
   const kind=sustained(e)?"连续异常":e.phase==="已恢复"?"短时波动":e.phase==="采样中断"?"未确认":"观察中"
   const concurrent=e.items.reduce((m,x)=>Math.max(m,x.concurrent),1)
   const dual=e.items.filter(x=>x.reason==="超时"&&x.sample[3]?.google===-1).length
   const retest=(v:number)=>v>0?v+" ms":v===-1?"超时":"未完成"
   const part=Math.min(detailPage,Math.ceil(count/6)-1)
   const reasons=[...new Set(e.items.map(x=>x.reason))].join(" / ")
   return <VStack key={e.id} alignment="leading" spacing={4}>
    <HStack spacing={6}>
     <Text font={13} fontWeight="semibold" foregroundStyle={T1}>{e.name}</Text><Spacer/>
     <Text font={12} foregroundStyle={e.phase==="仍在持续"?RED:e.phase==="已恢复"?GREEN:ORANGE}>{e.phase}</Text>
    </HStack>
    <Text font={12}>{stamp(e.start)+(count>1?" – "+stamp(e.end):"")+" · "+kind+" · "+e.rounds+" 轮"+(count>e.rounds?"（共 "+count+" 次）":"")+" · "+reasons}</Text>
    {note((e.peak!=null?"峰值 "+e.peak+" ms · ":"")+"请求失败 "+e.failed+" 次"+(e.recovery?" · "+time(e.recovery)+" 恢复，距首次 "+duration(e.recovery-e.start):""))}
    {google!=null?note("末次主测 "+(latest==null?last.reason:latest+" ms")+" · Google "+retest(google)):null}
    {dual?note("主测和 Google 复测均超时 "+dual+" 次"):null}
    {concurrent>1?note("同一轮最多 "+concurrent+" 条线路触发，可能有共同影响因素。"):null}
    <Button title={show?"收起记录":"查看逐次记录"} buttonStyle="plain" action={()=>{select(show?"":e.id);setDetail(0)}}/>
    {show?<VStack alignment="leading" spacing={4}>
     {e.items.slice(part*6,part*6+6).map((x,i)=><Text key={String(i)} font={12}>{stamp(x.sample[0])+" · "+x.reason+(x.sample[1]!=null?" "+x.sample[1]+" ms":"")+(x.limit!=null&&x.sample[1]!=null?" · 阈值 "+x.limit+" ms":"")+(x.sample[3]?" · Google "+retest(x.sample[3].google):" · 未复测")+(x.counted?"":" · 同轮加测")+(x.concurrent>1?" · 同轮 "+x.concurrent+" 条线路触发":"")}</Text>)}
     {count>6?pager(part,Math.ceil(count/6),setDetail):null}
    </VStack>:null}
   </VStack>
  })}
  {visible.length>4?pager(current,Math.ceil(visible.length/4),setPage):null}
  {note("同一线路连续 3 轮高延迟或请求失败才记为连续异常。距上次计数不足设定间隔的 80% 算同轮。正常主测结束事件，未完成、间隔变更或超过 1.5 个周期则中断。Google 复测只作参考。")}
 </Card>
}
type Comparison=ReturnType<typeof insights>["routes"][number]
function PeriodCard({routes,range,period}:{routes:Comparison[],range:number[],period:string}){
 const [expanded,expand]=useState(false)
 const [id,choose]=useState("")
 const row=routes.find(r=>r.id===id)??routes[0]
 if(!row)return null
 const a=row.peak,b=row.off
 const cell=(text:string,bold=false)=><Text font={12} fontWeight={bold?"semibold":"regular"} monospacedDigit lineLimit={1} minScaleFactor={0.7} frame={{maxWidth:"infinity",alignment:"trailing"}}>{text}</Text>
 const line=(title:string,x:string,y:string,z:string,bold=false)=><HStack spacing={4}><Text font={12} frame={{width:80,alignment:"leading"}}>{title}</Text>{cell(x,bold)}{cell(y,bold)}{cell(z,bold)}</HStack>
 const diff=(x:number|null,y:number|null,rate=false)=>{
  if(x==null||y==null)return "—"
  const v=rate?Math.round(x*1000)-Math.round(y*1000):x-y
  return (v>0?"+":"")+(rate?(v/10).toFixed(1):String(v))
 }
 const val=(x:number|null)=>x==null?"—":String(x)
 const pair=(title:string,x:number|null,y:number|null,rate=false)=>line(title,rate?pct(x):val(x),rate?pct(y):val(y),diff(x,y,rate))
 return <Card title={"晚高峰对比 · "+period}>
  <Picker title="线路" pickerStyle="menu" value={row.id} onChanged={x=>choose(String(x))}>{routes.map(r=><Text key={r.id} tag={r.id}>{r.name}</Text>)}</Picker>
  {note("本地时间 "+hh(range[0])+"–"+hh(range[1])+(range[0]>range[1]?"（跨日）":"")+" 为晚高峰，其余为非高峰。")}
  {line("统计项","晚高峰","非高峰","差值",true)}
  {line("成功 / 有效",a.n+" / "+a.total,b.n+" / "+b.total,"—")}
  {pair("平均 ms",a.mean,b.mean)}
  {pair("P50 ms",a.median,b.median)}
  {pair("P95 ms",a.p95,b.p95)}
  {pair("请求失败率",a.rate,b.rate,true)}
  {pair("主测触发率",a.abnormalRate,b.abnormalRate,true)}
  {line("未完成",String(a.missing),String(b.missing),"—")}
  {!a.total||!b.total?note("有时段暂无有效样本，暂不能比较。"):Math.min(a.n,b.n)<20?note("至少一个时段成功样本不足 20 个，P95 容易受单次峰值影响。"):null}
  {line("有效晚高峰",String(row.nights)+" 晚","—","—")}
  {row.nights<2?note("晚高峰覆盖不足两晚，请继续积累数据。"):null}
  {row.daily.length?<Button buttonStyle="plain" title={expanded?"收起逐日明细":"查看逐日明细"} action={()=>expand(!expanded)}/>:null}
  {expanded&&row.daily.length?<VStack spacing={6} alignment="leading">
   {line("日期","晚高峰","非高峰","差值",true)}
   {row.daily.map(day=><VStack key={day.date} spacing={2}>
    {line(day.date+" 均值 ms",val(day.peak.mean),val(day.off.mean),diff(day.peak.mean,day.off.mean))}
    {line("P95 ms",val(day.peak.p95),val(day.off.p95),diff(day.peak.p95,day.off.p95))}
    {line("成功 / 有效",day.peak.n+"/"+day.peak.total,day.off.n+"/"+day.off.total,"—")}
   </VStack>)}
   {note("逐日按当地日期拆分，跨午夜的晚高峰分两行显示。首尾日期可能只覆盖部分时段。")}
  </VStack>:null}
  {note("晚高峰有有效样本即计一晚。差值为晚高峰减非高峰，比例差用百分点。主测触发率按高延迟和请求失败的样本占比计算，包含短时波动。未完成和 Google 复测不计入。")}
 </Card>
}

function Main(){
 const diag=diagnostic()
 const [key,setKey]=useState("")
 const [portText,setPortText]=useState(String(localPort()))
 const [ready,setReady]=useState(hasKey())
 const [d,setD]=useState<Dashboard>(hasKey()?cached():{snap:null,overview:null,connectionVerified:false,error:"请先设置 API Key"})
 const savedConfig=localConfig(),restoredConfig=recoverDraft(savedConfig,Storage.get<DraftRecord>(DRAFT_KEY))
 const [cfg,setCfg]=useState<Config>(restoredConfig)
 const [buckets,setBuckets]=useState<Choice[][]>([[{name:"DIRECT",id:"DIRECT"}]])
 const [groups,setGroups]=useState<string[]>(["内置与本地"])
 const [groupIndex,setGroupIndex]=useState(0)
 const nodes=buckets[groupIndex]??[]
 const [candidate,setCandidate]=useState("DIRECT")
 const [cross,setCross]=useState(crossEnabled())
 const [notice,setNotice]=useState("")
 const [busy,setBusy]=useState(false)
 const [actionLock]=useState({busy:false})
 const [showSettings,setShowSettings]=useState(Script.queryParameters?.page==="settings"||!ready||!sameConfig(savedConfig,restoredConfig))
 const [expanded,setExpanded]=useState<string|null>(null)
 const [confirmReset,setConfirmReset]=useState(false)
 const [saveState,setSaveState]=useState<SaveState>({phase:sameConfig(savedConfig,restoredConfig)?"idle":"pending"})
 const [autosave]=useState(new MonitorAutosave(savedConfig,restoredConfig,saveConfig,setCfg,snap=>{setD(v=>({...v,snap}));try{Widget.reloadAll()}catch{}},setSaveState,record=>{try{Storage.set(DRAFT_KEY,record)}catch{}}))
 const [connection,setConnection]=useState<ConnectionState>(ready?"unverified":"missing")
 activeAutosave=autosave
 const edit=(change:(cfg:Config)=>Config,delay=0)=>{if(!actionLock.busy)autosave.edit(change,delay)}
 const rows=d.snap?.rows??[]
 const [range,setRange]=useState<number[]>(Storage.get<number[]>(HOURS_KEY)??[19,23])
 const [tab,setTab]=useState("score")
 const [days,setDays]=useState<1|7>(Storage.get<number>("surge-probe-insight-days")===1?1:7)
 const period=days===7?"近 7 天":"近 24 小时"
 const report=useMemo(()=>showSettings||!d.snap?null:insights(range[0],range[1],days),[d.snap,showSettings,range,days])
 const hourPicker=(i:number)=><Picker title={i===0?"开始":"结束"} value={String(range[i])} pickerStyle="menu" onChanged={v=>{
  const next=[...range];next[i]=Number(v)
  if(next[0]===next[1])return
  Storage.set(HOURS_KEY,next);setRange(next)
 }}>{hoursList.filter(h=>h!==range[1-i]).map(h=><Text key={String(h)} tag={String(h)}>{hh(h)}</Text>)}</Picker>
 useEffect(()=>{if(ready)void work(async()=>{await reload();if(showSettings)await lookup()});else autosave.resume()},[])
 const intervalMs=sampleIntervalOf(cfg)*60000
 const canSample=ready&&cfg.enabled&&!showSettings&&cfg.routes.some(r=>r.enabled)
 useEffect(()=>{
  if(!canSample)return
  let cancelled=false, timer:ReturnType<typeof setTimeout>|undefined
  function schedule(lastRun:number|null|undefined){
   if(cancelled)return
   const now=Date.now()
   const wait=lastRun&&lastRun<=now?Math.max(250,lastRun+intervalMs-now):intervalMs
   timer=setTimeout(()=>void tick(),wait)
  }
  async function tick(){
   if(cancelled)return
   if(actionLock.busy){timer=setTimeout(()=>void tick(),1500);return}
   let stamp:number|null=null
   try{
    await work(async()=>{
     if(cancelled||!hasKey()||!autosave.current.enabled)return
     const result=await reload(false)
     if(result.connectionVerified)stamp=result.snap?.lastRun??null
    })
   }finally{
    // A failed API call must wait a full interval, even when history is overdue.
    schedule(stamp&&stamp+intervalMs>Date.now()?stamp:null)
   }
  }
  schedule(d.error?null:d.snap?.lastRun)
  const stop=()=>{cancelled=true;if(timer!==undefined)clearTimeout(timer)}
  stopPanelTimer=stop
  return ()=>{stop();if(stopPanelTimer===stop)stopPanelTimer=null}
 },[canSample,intervalMs,d.snap?.lastRun])
 function update(id:string,patch:Partial<Route>,delay=0){
 const current=autosave.current,next=current.routes.map(r=>r.id===id?{...r,...patch}:r)
 const previousCount=current.routes.filter(r=>r.enabled&&r.visible).length, nextCount=next.filter(r=>r.enabled&&r.visible).length
 if(nextCount>MAX_VISIBLE&&nextCount>previousCount){setNotice("最多同时展示 4 条线路，请先关闭其他线路的展示");return}
 edit(v=>({...v,routes:next}),delay)
}
 function add(n:string){const current=autosave.current;if(!n.trim()||current.routes.length>=12){setNotice("请选择节点，最多 12 条线路");return};if(current.routes.some(r=>r.node===n)){setNotice("已添加该线路");return};const route={...newRoute(n.trim(),current.routes.length),name:nodes.find(x=>x.id===n)?.name??n,visible:displayed(current.routes).length<MAX_VISIBLE};edit(v=>({...v,routes:[...v.routes,route]}));setExpanded(route.id)}
 function openSettings(){setShowSettings(true);if(hasKey())void work(lookup)}
 function work(fn:()=>Promise<unknown>){if(actionLock.busy)return;actionLock.busy=true;setBusy(true);setNotice("");const task=(async()=>{try{await autosave.pause();await fn()}catch(e){setNotice(err(e))}finally{autosave.resume();actionLock.busy=false;setBusy(false);activeWork=null}})();activeWork=task;return task}
 async function reload(syncWidget=true){const next=await loadDashboard();const previous=d.overview,o=next.overview;setD(next);setConnection(next.connectionVerified===true?"verified":hasKey()?"failed":"missing");if(next.error)setNotice(next.error);if(next.snap){autosave.adopt(next.snap.config)}if(syncWidget&&o&&(o.profile!==previous?.profile||o.policy!==previous?.policy||o.exit!==previous?.exit||o.mode!==previous?.mode)){try{Widget.reloadAll()}catch{}}return next}
 async function refresh(){try{const result=await probeNow();const next=await reload(false);const status=result?.result;setNotice(status?.warning??next.error??(status?.skipped==="busy"?"采样器正在运行，请稍后刷新":status?.skipped==="no_routes"?"没有启用的线路":status?.skipped==="history_reset"?"历史数据已清除，请重新刷新":status?.skipped?"未执行采样":status?.incomplete?"有 "+status.incomplete+" 条线路采样失败":"采样完成"))}catch(e){setD(cached());throw e}finally{Widget.reloadAll()}}
 function editKey(value:string){setKey(value);setConnection(value.trim()||ready?"unverified":"missing")}
 function editPort(value:string){setPortText(value);setConnection(ready||key.trim()?"unverified":"missing")}
 async function testAndSave(){
  setConnection("testing")
  try{
   await saveKey(key,parseMcpPort(portText));setPortText(String(localPort()));setKey("");setReady(true);setConnection("verified");
   await autosave.flush();const result=await reload();await lookup();setNotice("API 已连接 · "+(result.error??(result.snap?.rows.some(x=>x.lastMs!=null)?"已收到测速数据":"请添加线路并点刷新")));Widget.reloadAll()
  }catch(e){setConnection("failed");throw e}
 }
 async function lookup(){const r=await discover();setGroups(r.map(x=>x.group));setBuckets(r.map(x=>x.items));setGroupIndex(0);setCandidate(r[0].items[0].id);setNotice("已读取 "+r.length+" 组线路")}
 async function resetHistory(){const r=await clearHistory();setD(r.dashboard);setConfirmReset(false);setNotice("历史数据已清除，将从下一次采样重新积累");Widget.reloadAll()}
 async function returnToPanel(){
  if(!await autosave.flush())return
  setShowSettings(false)
  if(hasKey())await reload()
 }
 return <NavigationStack><ScrollView navigationTitle={showSettings?"探针设置":"Surge Probe"} navigationBarTitleDisplayMode="inline">
  <VStack alignment="leading" spacing={14} padding={16}>
    {showSettings?<HStack><Button title="返回面板" action={()=>void work(returnToPanel)} disabled={busy}/><Spacer/><Text font={12} foregroundStyle={saveState.phase==="error"?ORANGE:T2}>{({idle:"修改自动保存",pending:"等待保存",saving:"正在保存…",saved:"已保存",error:"未保存"} as const)[saveState.phase]}</Text></HStack>:<>
    <Header d={d} action={<HStack spacing={9}><Button action={openSettings} buttonStyle="plain"><Image systemName="gearshape" font={15} foregroundStyle={BLUE}/></Button><Button action={()=>void work(refresh)} buttonStyle="plain" disabled={busy||!ready}><HStack spacing={4}><Text font={10} foregroundStyle={T2} monospacedDigit>{d.overview?.updated?time(d.overview.updated):"—"}</Text><Image systemName="arrow.clockwise" font={15} foregroundStyle={BLUE}/></HStack></Button></HStack>}/>
    {!hasPanelData(d)?<EmptyPanel d={d} action={panelState(d).kind==="loading"?undefined:<Button action={openSettings} buttonStyle="plain"><PanelActionLabel title="前往设置"/></Button>}/>:<>
    <Summary d={d}/><Footer d={d}/>
    <Explorer rows={rows} asOf={d.snap?.generatedAt??Date.now()} hours={chartHoursOf(d.snap?.config??cfg)} interval={sampleIntervalOf(cfg)} onRange={h=>{if(!actionLock.busy)edit(x=>({...x,chartHours:h}),0)}}/>
    {d.stale?note(d.connectionVerified===false?"离线缓存 · "+time(d.overview?.updated):"采样暂未更新 · "+time(d.overview?.updated)):null}
    </>}

    </>}
    {notice?<Text font={12} foregroundStyle={notice.includes("失败")||notice.includes("无法")?ORANGE:BLUE}>{notice}</Text>:null}
    {showSettings?<>
      {saveState.phase==="error"?<HStack spacing={8}><Text font={12} foregroundStyle={ORANGE}>{saveState.error}</Text><Spacer/><Button title="重试" action={()=>void work(async()=>{await autosave.flush()})} disabled={busy}/></HStack>:null}
      <Card title="API 设置" accessory={<ConnectionIndicator state={connection}/>}>
        <HStack spacing={6} frame={{maxWidth:"infinity"}}>{fieldLabel("Key")}<SecureField title="" accessibilityLabel="Key" prompt={ready?"已保存，可替换":"粘贴授权 Key"} value={key} onChanged={editKey} disabled={busy} frame={{minWidth:0,maxWidth:"infinity"}}/><Button title="保存" action={()=>void work(testAndSave)} disabled={busy||(!ready&&!key.trim())||!portText.trim()}/></HStack>
        <HStack spacing={6} frame={{maxWidth:"infinity"}}>{fieldLabel("端口")}<TextField title="" accessibilityLabel="端口" prompt="6171" value={portText} onChanged={editPort} disabled={busy} frame={{minWidth:0,maxWidth:"infinity"}}/><Button title="默认" action={()=>editPort(String(DEFAULT_API_PORT))} disabled={busy}/></HStack>
        {note("在 Surge 本机启用 HTTP API，填写其密钥与端口。仅连接 127.0.0.1，密钥保存在本机钥匙串。")}
      </Card>
      <Card title="测速方式">
       <Picker title="模式" value={cfg.method??"https"} pickerStyle="menu" disabled={busy} onChanged={v=>edit(x=>({...x,method:v as Config["method"]}))}>
        <Text tag="native">Surge 原生（试验）</Text><Text tag="https">HTTPS 请求耗时</Text><Text tag="warm">预热后复测</Text>
       </Picker>
       {cfg.method==="native"?<>
        {note("使用 Surge 策略测速接口，目标为 Cloudflare。批量匹配成功时无需开启逐条测试。")}
        <Toggle title="异常时用 Google 复测" value={cross} onChanged={v=>{setCrossEnabled(v);setCross(v)}} disabled={busy}/>
        {note("固定节点的 Cloudflare 主测超时或达到高延迟阈值时，向 www.google.com 复测一次。复测不增加主测次数，也不单独判定线路故障。")}
        <Button title="手动对照两个目标（不计入历史）" buttonStyle="plain" disabled={busy||!ready} action={()=>void work(async()=>{if(await autosave.flush())setNotice(await compareOnce())})}/>
        <Toggle title="逐条测试" value={!!cfg.nativeSingle} onChanged={v=>edit(x=>({...x,nativeSingle:v}))} disabled={busy}/>
        {note("仅在批量匹配失败时开启。每个节点单独调用接口，不按返回顺序猜测节点。")}
        {diag?note("上次匹配 "+diag.matched+"/"+diag.total+" · 首条返回 "+(diag.fields.map(x=>x.key+"="+x.value).join(" · ")||"暂无数值字段")):null}
        <Picker title="延迟字段" value={cfg.nativeField||""} pickerStyle="menu" disabled={busy} onChanged={v=>edit(x=>({...x,nativeField:String(v)}))}>
         <Text tag="">自动识别（优先 receive）</Text>
         {[...new Set([...(diag?.fields.map(x=>x.key)??[]),...(cfg.nativeField?[cfg.nativeField]:[])])].map(k=><Text key={k} tag={k}>{k}</Text>)}
        </Picker>
        {note("自动模式优先读取 receive，不用 tcp 或首轮总耗时替代。手动指定字段后单独统计。")}
        <Picker title="无单位数值按" value={cfg.nativeSeconds?"s":"ms"} pickerStyle="menu" disabled={busy} onChanged={v=>edit(x=>({...x,nativeSeconds:v==="s"}))}><Text tag="ms">毫秒（默认）</Text><Text tag="s">秒</Text></Picker>
       </>:note(cfg.method==="warm"?"先请求一次，成功后计时第二次 GET。可能复用连接，每条线路最多两次请求。":"记录一次 HTTPS 请求从发出到收到响应的时间。")}
       {note("高延迟阈值取三者最大值，分别为中位数的 2 倍、中位数加 100 ms、中位数加 4 倍中位绝对偏差。每条线路取近 24 小时内最近 20 次成功主测，至少 5 次。成功样本间隔超过 30 分钟后重新积累。连续触发时沿用起始阈值。")}
       {note("不同测速方式和单位分别保存历史。切换后返回面板，点刷新即可采样。")}
      </Card>
      <Card title="探针周期">
        <Toggle title="开启自动采样" value={cfg.enabled} onChanged={v=>edit(x=>({...x,enabled:v}))} disabled={busy}/>
        <HStack spacing={6} frame={{maxWidth:"infinity"}}><Image systemName="timer" font={14} foregroundStyle={T2} frame={{width:19,alignment:"center"}} accessibilityHidden/><Text font={14} foregroundStyle={T1} accessibilityHidden>{"最短间隔"}</Text><Spacer minLength={8}/><Picker title="" accessibilityLabel="最短间隔 采样间隔" value={String(sampleIntervalOf(cfg))} onChanged={v=>edit(x=>({...x,cellularInterval:Number(v),interval:sampleIntervalOf({interval:Number(v)})}))} pickerStyle="menu" disabled={busy}>{SAMPLE_INTERVALS.map(m=><Text key={m} tag={String(m)}>{m} 分钟{m===DEFAULT_SAMPLE_INTERVAL?"（默认）":""}</Text>)}</Picker></HStack>
        {note("面板打开时按间隔自动采样，进入设置暂停，返回后检查是否到期。关闭面板后仅在小组件等触发时检查，后台时间由系统决定。")}
      </Card>
      <Card title="晚高峰时段">
       {hourPicker(0)}{hourPicker(1)}
       {note("按设备当地时间分组，含开始、不含结束。可跨午夜。修改后重算所选时段的对比，不影响采样。")}
      </Card>
      <Card title="图表时间范围">
        <Picker title="最近时长" value={String(chartHoursOf(cfg))} onChanged={v=>edit(x=>({...x,chartHours:Number(v) as ChartHours}))} pickerStyle="menu" disabled={busy}>{CHART_HOURS.map(h=><Text key={h} tag={String(h)}>{h>24?h/24+" 天":h+" 小时"}{h===6?"（默认）":""}</Text>)}</Picker>
        {note(chartBucket(chartHoursOf(cfg))?`为保证图表可读性，曲线自动取 ${chartBucket(chartHoursOf(cfg))} 分钟中值，最新一次延迟如实显示。\n超出纵轴的峰值用三角标记，图内峰值用实测点标记。`:"曲线展示原始采样，超出纵轴的峰值用三角标记。")}
        {note("仅改变图表横轴展示范围，采样周期和历史统计范围不变。\n历史不足时按现有数据缩放。")}
      </Card>
      <Card title={`图表监测线路 · 展示 ${displayed(cfg.routes).length}/4`}>
        <Button title="读取 Surge 节点列表" action={()=>void work(lookup)} disabled={busy||!ready}/>
        <Picker title="策略组" value={String(groupIndex)} onChanged={v=>{const i=Number(v);setGroupIndex(i);setCandidate(buckets[i]?.[0]?.id??"")}} pickerStyle="menu" disabled={busy}>{groups.map((g,i)=><Text key={String(i)} tag={String(i)}>{g}</Text>)}</Picker>
        <HStack spacing={8} frame={{maxWidth:"infinity",alignment:"leading"}}>
          <Text font={14} foregroundStyle={T1} lineLimit={1} accessibilityHidden>选择节点</Text>
          <Picker title="" accessibilityLabel="选择节点" value={candidate} onChanged={setCandidate} pickerStyle="menu" disabled={busy} frame={{minWidth:0,maxWidth:260,alignment:"leading"}}>{nodes.map(n=><Text key={n.id} tag={n.id}>{n.name}</Text>)}</Picker>
          <Button title="添加所选节点" action={()=>add(candidate)} disabled={busy} frame={{minWidth:100}}/>
        </HStack>
        {cfg.routes.map(r=><VStack key={r.id} alignment="leading" spacing={8} padding={8} background={<RoundedRectangle cornerRadius={11} fill={{light:"#FFFFFF",dark:"#1C1C1E"} as const}/>}>
          <Button action={()=>setExpanded(expanded===r.id?null:r.id)} buttonStyle="plain"><HStack spacing={8}><Image systemName="circle.fill" foregroundStyle={/^#[\da-f]{6}$/i.test(r.color)?r.color as `#${string}`:BLUE}/><VStack alignment="leading" spacing={3}><Text font={14} fontWeight="semibold" lineLimit={1}>{r.name}</Text><Text font={11} foregroundStyle={T2} lineLimit={1}>{r.node.startsWith('["member",')?JSON.parse(r.node)[1]:r.node} · {r.enabled?"已启用":"已暂停"}{r.visible?" · 显示":""}</Text></VStack><Spacer/><Image systemName={expanded===r.id?"chevron.up":"chevron.down"} font={12} foregroundStyle={T2}/></HStack></Button>
          {expanded===r.id?<>
          <TextField title="显示名称" value={r.name} onChanged={v=>update(r.id,{name:v},450)} disabled={busy}/>
          <TextField title="颜色 #RRGGBB" value={r.color} onChanged={v=>update(r.id,{color:v},450)} disabled={busy}/>
          <HStack spacing={10}>{COLORS.map(c=><Button key={c} buttonStyle="plain" action={()=>update(r.id,{color:c})} disabled={busy}><Image systemName={r.color===c?"checkmark.circle.fill":"circle.fill"} font={23} foregroundStyle={c}/></Button>)}</HStack>
          <Toggle title="启用探测" value={r.enabled} onChanged={v=>update(r.id,{enabled:v})} disabled={busy}/>
          <Toggle title="显示于面板" value={r.visible} onChanged={v=>update(r.id,{visible:v})} disabled={busy}/>
          <Button title="移除监测线路" action={()=>edit(v=>({...v,routes:v.routes.filter(x=>x.id!==r.id)}))} disabled={busy}/></>:null}
        </VStack>)}
        {note("最多监测 12 条，显示 4 条。顶部显示首条启用线路。订阅节点需 Surge iOS 6+。测试目标为 Cloudflare 204。")}
      </Card>
      <Card title="历史数据">
        {!confirmReset?<Button title="清除历史数据" action={()=>setConfirmReset(true)} disabled={busy}/>:<>
          {note("确认清除当前模式近 7 天的全部历史？清除后无法恢复。")}
          <HStack spacing={10}><Button title="取消" action={()=>setConfirmReset(false)} disabled={busy}/><Button title="确认清除" action={()=>void work(resetHistory)} disabled={busy}/></HStack>
        </>}
        {note("滚动保留最近 7 天。清除将移除当前模式的全部 7 天记录，保留密钥与监测设置。")}
      </Card>
    </>:null}
    {report&&report.routes.length?<>
     <HStack spacing={8}>
      <Text font={16} fontWeight="semibold">历史分析</Text><Spacer/>
      {report.events.some(e=>e.phase==="仍在持续")?<Button title="有持续异常" foregroundStyle={RED} action={()=>setTab("events")}/>:null}
      <Picker title="统计范围" pickerStyle="menu" value={String(days)} onChanged={v=>{
       const next=String(v)==="1"?1:7
       Storage.set("surge-probe-insight-days",next);setDays(next)
      }}>
       <Text tag="1">近 24 小时</Text><Text tag="7">近 7 天</Text>
      </Picker>
     </HStack>
     <Picker title="" accessibilityLabel="历史分析视图" pickerStyle="segmented" value={tab} onChanged={setTab}>
      <Text tag="score">评分</Text><Text tag="period">高峰</Text><Text tag="events">异常</Text><Text tag="detail">明细</Text>
     </Picker>
     {tab==="score"?<Ratings ratings={report.ratings} days={days}/>:null}
     {tab==="period"?<PeriodCard routes={report.routes} range={range} period={period}/>:null}
     {tab==="events"?<IncidentCard key={period} events={report.events} period={period}/>:null}
    </>:null}
    {report&&tab==="detail"&&report.routes.length?<Card title={period+"历史明细"}>
      <HistoryTable rows={report.rows}/>
      {note("极差为最高与最低延迟之差。相邻波动为连续成功采样的延迟差绝对值的平均数。请求失败率为失败次数占成功与失败总次数的比例，未完成不计入。")}
    </Card>:null}
  </VStack>
 </ScrollView></NavigationStack>
}
async function main(){await Navigation.present(<Main/>);stopPanelTimer?.();if(activeWork)await activeWork;await activeAutosave?.flush();Script.exit()}
void main()