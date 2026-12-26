import type {Row} from "./model"
import {analyze,sustained} from "./native"

type Observations=ReturnType<typeof analyze>
export type Rating=ReturnType<typeof rateRoutes>[number]
const bounded=(v:number)=>Math.max(0,Math.min(1,v))

// A policy for comparing observed samples, never an estimate of packet loss.
// Keep unobserved periods out of the denominator and expose every component.
export function rateRoutes(rows:Row[],report:Observations,days:number){
 const runs=new Map<string,{count:number,observed:number}>()
 for(const e of report.events){
  if(!sustained(e))continue
  const totals=runs.get(e.routeId)??{count:0,observed:0}
  totals.count++
  totals.observed+=e.rounds
  runs.set(e.routeId,totals)
 }
 return rows.filter(r=>r.enabled).map(r=>{
  const period=report.routes.find(p=>p.id===r.id)
  const peak=period?.peak,off=period?.off
  const nights=period?.nights??0
  const uplift=peak&&off&&peak.n>=20&&off.n>=20&&nights>=(days===7?2:1)&&peak.p95!=null&&off.p95!=null&&off.p95>0
   ?(peak.p95-off.p95)/off.p95:null
  const events=runs.get(r.id)??{count:0,observed:0}
  const n=r.count,success=n-r.failed,missing=r.incomplete??0
  const unavailable=n<20?"有效样本不足 20 次":!success?"主测全部失败":missing>n?"未完成样本过多":
   r.median==null||r.p95==null||r.jitter==null||(r.pairs??0)<5?"相邻成功样本不足 5 对":""
  const part=(name:string,weight:number,ratio:number,detail:string)=>({name,weight,loss:bounded(ratio)*weight,detail})
  const ms=(v:number|null)=>v==null?"—":v+" ms"
  const parts=[
   part("P50",10,(r.median??0)/500,ms(r.median)),
   part("P95",15,(r.p95??0)/1000,ms(r.p95)),
   part("相邻波动",15,(r.jitter??0)/150,ms(r.jitter)),
   part("请求失败",30,(r.failureRate??0)/0.1,r.failed+" / "+n+" 次"),
   part("连续异常",20,(events.observed+2*events.count)/Math.max(1,n*0.2),events.count+" 起 · "+events.observed+" 轮")
  ]
  if(uplift!=null)parts.push(part("高峰 P95 增幅",10,uplift,(uplift>0?"+":"")+(uplift*100).toFixed(1)+"%"))
  const possible=parts.reduce((a,b)=>a+b.weight,0)
  const raw=100*(1-parts.reduce((a,b)=>a+b.loss,0)/possible)
  const cap=n?100*success/n:0
  const score=unavailable?null:Math.round(Math.max(0,Math.min(raw,cap)))
  const worst=parts.reduce((a,b)=>a.loss>b.loss?a:b)
  return {id:r.id,name:r.name,color:r.color,score,parts,possible,n,missing,nights,unavailable,
    limited:cap<raw,peakIncluded:uplift!=null,
    main:unavailable||(cap<raw?"成功率限制":worst.loss<0.5?"波动较小":worst.name+"扣分最多")}
 })
}

// Sorted timestamps shared by the displayed routes. Binary search lets the
// cursor move without re-reading persistence or interpolating across a gap.
export function lowerBound(times:number[],at:number){
 let lo=0,hi=times.length
 while(lo<hi){const mid=(lo+hi)>>>1;if(times[mid]<at)lo=mid+1;else hi=mid}
 return lo
}
export function nearest(times:number[],at:number,tolerance:number){
 const right=lowerBound(times,at)
 const best=right===times.length||right>0&&at-times[right-1]<=times[right]-at?right-1:right
 return best>=0&&Math.abs(times[best]-at)<=tolerance?best:-1
}
export function inspectSeries(rows:Row[]){
 const union=new Set<number>()
 const series=rows.filter(r=>r.enabled&&r.visible).map(r=>{
  const points=r.rawPoints??r.points
  const values=new Map<number,number|null>(points)
  for(const [t] of points)union.add(t)
  return {id:r.id,name:r.name,color:r.color,values,missing:new Set(r.missingAt??[])}
 })
 const times=Array.from(union).sort((a,b)=>a-b)
 return {series,times}
}
