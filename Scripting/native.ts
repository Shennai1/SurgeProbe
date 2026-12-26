import {Config,Route,Row,Snapshot,chartHoursOf,chartBucket,displayed,ChartHours,sampleIntervalOf} from "./model"
export type Sample=[number,number|null,string,{reason:string,google:number}?,Mark?]
export const isIncomplete=(s:Sample)=>String(s[2]).startsWith("未完成")||
 (s[1]===null?!/^(请求失败|非 204|超时|HTTPS 失败|TCP 失败)$/.test(s[2]):!Number.isFinite(s[1])||s[1]<0)
export type History={node:string,samples:Sample[]}
export type Histories=Record<string,History>
const DAY=86400000
export function append(h:Histories,r:Route,s:Sample,t=Date.now()):Histories{
 const prior=h[r.id];const samples=(prior?.node===r.node?prior.samples:[]).filter(x=>x[0]>=t-7*DAY)
 return {...h,[r.id]:{node:r.node,samples:[...samples,s]}}
}
function median(v:number[]){if(!v.length)return null;const a=[...v].sort((x,y)=>x-y),i=Math.floor(a.length/2);return Math.round(a.length%2?a[i]:(a[i-1]+a[i])/2)}
// Aggregate only within continuous successful runs. Null markers split the
// drawing without adding any synthetic samples to the statistics.
export function aggregateChart(raw:[number,number|null][],minutes:number,gapMs=Infinity){
 const points:[number,number|null][]=[],spikePoints:[number,number][]=[]
 let chunk:[number,number][]=[]
 const flush=()=>{
  if(!chunk.length)return
  const typical=median(chunk.map(x=>x[1]))!
  points.push([chunk[chunk.length-1][0],typical])
  const peak=chunk.reduce((m,x)=>x[1]>m[1]?x:m)
  if(peak[1]>=Math.max(typical+150,typical*1.8))spikePoints.push(peak)
  chunk=[]
 }
 const sorted=[...raw].sort((a,b)=>a[0]-b[0])
 const bucket=(t:number)=>Math.floor(t/(minutes*60000))
 sorted.forEach(([t,v],i)=>{
  const prev=sorted[i-1]
  if(prev&&prev[1]!=null&&v!=null&&t-prev[0]>gapMs){
   flush();points.push([(t+prev[0])/2,null])
  }
  if(v===null||!minutes||i===sorted.length-1){flush();points.push([t,v]);return}
  if(chunk.length&&bucket(t)!==bucket(chunk[0][0]))flush()
  chunk.push([t,v])
 })
 return {points,spikePoints}
}
export function snapshot(cfg:Config,h:Histories,lastRun:number|null,t=Date.now(),days=1,includeChart=true):Snapshot{
 const gapMs=sampleIntervalOf(cfg)*90000
 const hours=chartHoursOf(cfg),bucket=chartBucket(hours),shown=new Set(displayed(cfg.routes).map(r=>r.id))
 const rows:Row[]=cfg.routes.map(r=>{
   const all=h[r.id]?.node===r.node?h[r.id].samples:[]
   const a=all.filter(s=>s[0]>=t-days*DAY&&s[0]<=t).sort((x,y)=>x[0]-y[0])
   const measured=a.filter(s=>!isIncomplete(s)),incomplete=a.length-measured.length
   const values=measured.flatMap(s=>s[1]===null||!Number.isFinite(s[1])||s[1]<0?[]:[s[1]]).sort((x,y)=>x-y)
   const diffs:number[]=[];for(let i=1;i<a.length;i++){const x=a[i-1][1],y=a[i][1];if(x!==null&&y!==null&&a[i][0]>a[i-1][0]&&adjacent(a[i-1],a[i][0],a[i][4]?.interval??sampleIntervalOf(cfg))&&!isIncomplete(a[i])&&!isIncomplete(a[i-1]))diffs.push(Math.abs(y-x))}
   const last=a[a.length-1]
   const rawPoints:[number,number|null][]=includeChart&&shown.has(r.id)?all.filter(s=>s[0]>=t-hours*3600000&&s[0]<=t).map(s=>[s[0],isIncomplete(s)?null:s[1]]):[]
   const {points,spikePoints}=aggregateChart(rawPoints,bucket,gapMs)
   return {...r,lastAt:last?.[0]??null,lastMs:last&&!isIncomplete(last)?last[1]:null,lastStatus:last&&isIncomplete(last)?"未完成":last?.[2]??null,count:measured.length,failed:measured.length-values.length,incomplete,mean:values.length?Math.round(values.reduce((sum,n)=>sum+n,0)/values.length):null,median:median(values),min:values[0]??null,max:values[values.length-1]??null,p95:values.length?values[Math.ceil(values.length*.95)-1]:null,jitter:diffs.length?Math.round(diffs.reduce((x,y)=>x+y,0)/diffs.length):null,failureRate:measured.length?(measured.length-values.length)/measured.length:null,pairs:diffs.length,missingAt:includeChart&&shown.has(r.id)?all.filter(s=>s[0]>=t-hours*3600000&&s[0]<=t&&isIncomplete(s)).map(s=>s[0]):[],points,rawPoints,spikePoints}
 })
 return {version:2,config:{...cfg,chartHours:hours},lastRun,rows,generatedAt:t}
}
export function chartRange(rows:Row[],now=Date.now(),hours:ChartHours=24){
 const window=hours*3600000
 const stamps=rows.flatMap(r=>(r.rawPoints??r.points).map(p=>p[0])).filter(t=>Number.isFinite(t)&&t>=now-window&&t<=now)
 if(!stamps.length)return {start:now-60000,end:now,span:60000}
 const first=Math.min(...stamps),last=Math.max(...stamps),actual=last-first
 const span=Math.min(window,Math.max(60000,actual*1.12))
 const center=(first+last)/2
 const end=Math.min(now,Math.max(last,center+span/2))
 const start=end-span
 return {start,end,span}
}
export function clockLabel(t:number,span:number){
 const d=new Date(t),p=(n:number)=>String(n).padStart(2,"0")
 if(span>=DAY)return (d.getMonth()+1)+"/"+d.getDate()+" "+p(d.getHours())+":"+p(d.getMinutes())
 return span<5*60*1000?p(d.getHours())+":"+p(d.getMinutes())+":"+p(d.getSeconds()):p(d.getHours())+":"+p(d.getMinutes())
}

// Persist the decision with each primary sample, independent of whether a second
// target was available. Freeze the threshold during a run of high readings.
export type Mark={interval:number,reason:string,limit:number|null}
export function highLimit(history:number[]){
 if(history.length<5)return null
 const data=history.slice(-20)
 const center=(a:number[])=>{
  a.sort((x,y)=>x-y)
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2
 }
 const mid=center(data)
 // A naturally spread out route needs a higher bar than a stable one.
 const mad=center(data.map(x=>Math.abs(x-mid)))
 return Math.ceil(Math.max(mid*2,mid+100,mid+4*mad))
}
function adjacent(before:Sample|undefined,at:number,interval:number){
 if(!before)return false
 const step=before[4]?.interval??interval
 return step===interval&&at>before[0]&&at-before[0]<=interval*90000
}
const baselineGap=30*60000
export function classify(samples:Sample[],now:number,v:number,interval:number,native:boolean):Mark{
 const last=samples[samples.length-1]
 const prior=last?.[4]
 let limit=prior?.reason&&prior.limit!=null&&last&&!isIncomplete(last)&&adjacent(last,now,interval)?prior.limit:null
 if(limit==null){
  const a:number[]=[]
  let newer=now
  for(let i=samples.length-1;i>=0&&a.length<20;i--){
   const s=samples[i]
   if(s[0]<now-DAY||newer-s[0]>baselineGap)break
   if(s[0]<now&&!isIncomplete(s)&&s[1]!=null&&s[1]>0){a.push(s[1]);newer=s[0]}
  }
  limit=highLimit(a)
 }
 const reason=v===-1?(native?"超时":"请求失败"):v===-2?"非 204":v>=0&&limit!=null&&v>=limit?"高延迟":""
 return {interval,limit,reason}
}
type Entry={sample:Sample,reason:string,limit:number|null,counted:boolean,concurrent:number}
const requiredRounds=3
export const sustained=(event:Incident)=>event.rounds>=requiredRounds
// Short refresh bursts remain visible in the raw data but cannot confirm an incident.
const roundSpacing=(minutes:number)=>minutes*60000*0.8
export type Incident={id:string,routeId:string,name:string,start:number,end:number,items:Entry[],rounds:number,lastRound:number,peak:number|null,failed:number,recovery:number|null,phase:string}
function periodStats(list:number[],failed:number,abnormal:number,missing:number){
 const values=list.sort((a,b)=>a-b),n=values.length,total=n+failed
 return {n,total,missing,failed,abnormal,rate:total?failed/total:null,abnormalRate:total?abnormal/total:null,
  median:median(values),p95:n?values[Math.ceil(.95*n)-1]:null,mean:n?Math.round(values.reduce((a,b)=>a+b,0)/n):null}
}
export function analyze(cfg:Config,h:Histories,startHour:number,endHour:number,now=Date.now(),days=1){
 const events:Incident[]=[]
 const affected=new Map<number,Set<string>>()
 const interval=sampleIntervalOf(cfg)
 const routes=cfg.routes.filter(r=>r.enabled).map(r=>{
  const binsFor=()=>[0,1].map(()=>({values:[] as number[],failed:0,abnormal:0,missing:0}))
  const bins=binsFor(),byDay=new Map<string,ReturnType<typeof binsFor>>()
  const nights=new Set<string>()
  const samples=h[r.id]?.node===r.node?h[r.id].samples.filter(s=>s[0]>=now-days*DAY&&s[0]<=now).sort((a,b)=>a[0]-b[0]):[]
  const recent:{at:number,v:number}[]=[]
  let open:Incident|undefined,previous:Sample|undefined
  for(const s of samples){
   const [at,v,status,check,mark]=s
   const date=new Date(at),hour=date.getHours()
   const dayKey=(d:Date)=>(d.getMonth()+1)+"/"+d.getDate()
   const key=dayKey(date)
   if(!byDay.has(key))byDay.set(key,binsFor())
   const peak=startHour<endHour?hour>=startHour&&hour<endHour:hour>=startHour||hour<endHour
   const bin=bins[peak?0:1],daily=byDay.get(key)![peak?0:1]
   const missing=isIncomplete(s)
   if(open&&(missing||!adjacent(previous,at,mark?.interval??interval))){
    open.phase="采样中断";open=undefined
   }
   previous=s
   if(missing){bin.missing++;daily.missing++;continue}
   if(peak){
    if(startHour>endHour&&hour<endHour)date.setDate(date.getDate()-1)
    nights.add(dayKey(date))
   }
   // Older records lack a stored decision. Prefer their actual retest reason.
   if(!mark){
    if(recent.length&&at-recent[recent.length-1].at>baselineGap)recent.length=0
    while(recent.length&&at-recent[0].at>DAY)recent.shift()
   }
   const limit=mark?mark.limit:(open?.items[0].limit??highLimit(recent.map(x=>x.v)))
   const reason=mark?.reason??(check?.reason||(v===null?status||"请求失败":limit!=null&&v>=limit?"高延迟":""))
   if(v==null){bin.failed++;daily.failed++}
   else {bin.values.push(v);daily.values.push(v);if(v>0){recent.push({at,v});if(recent.length>20)recent.shift()}}
   if(!reason){
    if(open){open.phase="已恢复";open.recovery=at;open=undefined}
    continue
   }
   bin.abnormal++;daily.abnormal++
   if(!affected.has(at))affected.set(at,new Set<string>())
   affected.get(at)!.add(r.node)
   if(!open){
    open={routeId:r.id,id:r.id+"-"+at,name:r.name,start:at,end:at,items:[],rounds:0,lastRound:at,peak:null,failed:0,recovery:null,phase:"待确认"}
    events.push(open)
   }
   const counted=!open.rounds||at-open.lastRound>=roundSpacing(mark?.interval??interval)
   if(counted){open.rounds++;open.lastRound=at}
   open.end=at;open.items.push({sample:s,reason,limit,counted,concurrent:1})
   if(v==null)open.failed++
   else open.peak=Math.max(open.peak??0,v)
  }
  if(open){
   if(now-open.end>(previous?.[4]?.interval??interval)*90000)open.phase="采样中断"
   else if(sustained(open))open.phase="仍在持续"
  }
  const [peak,off]=bins.map(b=>periodStats(b.values,b.failed,b.abnormal,b.missing))
  const daily=Array.from(byDay,([date,parts])=>{
   const [peak,off]=parts.map(b=>periodStats(b.values,b.failed,b.abnormal,b.missing))
   return {date,peak,off}
  }).reverse()
  return {id:r.id,name:r.name,peak,off,daily,nights:nights.size}
 })
 for(const e of events)for(const item of e.items)item.concurrent=affected.get(item.sample[0])?.size??1
 return {events:events.sort((a,b)=>b.end-a.end),routes}
}
