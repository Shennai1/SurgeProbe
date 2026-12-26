import {VStack,HStack,Text,Image,Spacer,Button,Slider,DatePicker,Picker,PathShape,RoundedRectangle,useState,useMemo} from "scripting"
import {inspectSeries,nearest,lowerBound} from "./analysis"
import type {Rating} from "./analysis"
import {Row,ChartHours,displayed,CHART_HOURS,chartBucket,ms,time} from "./model"
import {chartRange} from "./native"
import {Trend,Rows,routeHeaderColor,T1,T2,BLUE,CARD,ORANGE} from "./views"

const subdued=(text:string)=><Text font={12} foregroundStyle={T2}>{text}</Text>
const paint=(n:number|null)=>n==null?T2:n>=85?{light:"#187548",dark:"#51D39B"} as const:n>=65?{light:"#A05C07",dark:"#FFC15B"} as const:{light:"#B73835",dark:"#FF8080"} as const
export function Ratings({ratings,days}:{ratings:Rating[],days:number}){
 const [id,choose]=useState("")
 const [help,explain]=useState(false)
 return <VStack alignment="leading" spacing={10} padding={14} frame={{maxWidth:"infinity",alignment:"leading"}} background={<RoundedRectangle cornerRadius={15} fill={CARD}/>}>
  <HStack><Text font={17} fontWeight="semibold">线路综合评分</Text><Spacer/>
   <Button title={help?"收起说明":"评分依据"} foregroundStyle={BLUE} buttonStyle="plain" action={()=>explain(!help)}/>
  </HStack>
  {ratings.map(r=>{
   const open=id===r.id,score=r.score
   return <VStack key={r.id} alignment="leading" spacing={5}>
    <Button action={()=>choose(open?"":r.id)} buttonStyle="plain" accessibilityLabel={r.name+" 评分明细"}>
     <HStack spacing={8} frame={{maxWidth:"infinity",alignment:"leading"}}>
      <VStack alignment="leading" spacing={4} frame={{maxWidth:"infinity",alignment:"leading"}}>
       <Text font={14} fontWeight="semibold" lineLimit={1} minScaleFactor={0.65} foregroundStyle={routeHeaderColor(r.color)}>{r.name}</Text>
       <Text font={11} foregroundStyle={T2} lineLimit={2}>{r.n+" 次 · "+(score==null?"":r.peakIncluded?"含高峰 · ":"参考 · ")+r.main}</Text>
      </VStack>
      <Text font={22} fontWeight="semibold" foregroundStyle={paint(score)} monospacedDigit>{score==null?"—":String(score)}</Text>
      <Image systemName={open?"chevron.up":"chevron.down"} font={10} foregroundStyle={T2}/>
     </HStack>
    </Button>
    <PathShape frame={{maxWidth:"infinity",height:5}} fill="clear" stroke={{shapeStyle:{light:"#DEDFE5",dark:"#45454C"} as const,strokeStyle:{lineWidth:4,lineCap:"round"}}} draw={(p:any,s:any)=>{p.move({x:2,y:2.5});p.addLine({x:s.width-2,y:2.5})}}
     overlay={score!=null&&score>0?<PathShape fill="clear" stroke={{shapeStyle:paint(score),strokeStyle:{lineWidth:4,lineCap:"round"}}} draw={(p:any,s:any)=>{p.move({x:2,y:2.5});p.addLine({x:2+(s.width-4)*score/100,y:2.5})}}/>:undefined}/>
    {open?<VStack spacing={5} alignment="leading" padding={{vertical:5}}>
     {subdued("有效 "+r.n+" 次 · 未完成 "+r.missing+" 次 · 有晚高峰记录 "+r.nights+" 晚")}
     {r.parts.map(p=><HStack key={p.name} spacing={6}>
       <Text font={12} foregroundStyle={T2}>{p.name}</Text><Spacer minLength={0}/>
       <Text font={12} monospacedDigit>{p.detail}</Text>
       {score!=null?<Text font={12} foregroundStyle={T2} monospacedDigit frame={{width:82,alignment:"trailing"}}>{(p.weight-p.loss).toFixed(1)+" / "+p.weight}</Text>:null}
     </HStack>)}
     {score==null?subdued(r.unavailable+"，暂不评分。"):subdued("按 "+r.possible+" 分折算为百分制。"+(r.limited?"本次得分受请求成功率限制。":""))}
    </VStack>:null}
   </VStack>
  })}
  {ratings.some(r=>r.score!=null&&!r.peakIncluded)?subdued("参考分未计入高峰差异。高峰与非高峰各需 20 次成功主测"+(days===7?"，且覆盖至少两晚":"")+"。"):null}
  {help?<VStack alignment="leading" spacing={5}>
   {subdued("按实际采到的数据评分，采样空白不算成功。少于 20 次有效主测、少于 5 对相邻成功样本或未完成多于有效样本时不评分。")}
   {subdued("P50、P95、相邻波动各占 10、15、15 分，分别在 500、1000、150 ms 扣完。失败率占 30 分，达到 10% 扣完。")}
   {subdued("连续异常占 20 分，按异常轮数加两倍事件数占有效样本的比例扣分，达到 20% 扣完。高峰 P95 比非高峰每增加 10% 扣 1 分，最多 10 分。总分不超过请求成功率的百分数。")}
   {subdued("这是经验分。建议比较相同测速方式、相似覆盖时段的线路，点线路看明细。")}
  </VStack>:null}
 </VStack>
}

const duration=(h:number)=>h>=24?h/24+" 天":h+" 小时"
function clock(t:number){
 const d=new Date(t)
 return (d.getMonth()+1)+"/"+d.getDate()+" "+time(t)+":"+String(d.getSeconds()).padStart(2,"0")
}
export function Explorer({rows,hours,interval,asOf,onRange}:{rows:Row[],hours:ChartHours,interval:number,asOf:number,onRange:(h:ChartHours)=>void}){
 const [cursor,setCursor]=useState<number|null>(null)
 const {times,series}=useMemo(()=>inspectSeries(rows),[rows])
 const range=useMemo(()=>chartRange(displayed(rows),asOf,hours),[rows,asOf,hours])
 const {start,end}=range
 const at=cursor==null||cursor<start||cursor>end||!times.length?null:cursor
 const i=at==null?-1:nearest(times,at,interval*30000)
 const t=i>=0?times[i]:at
 const next=i>=0?i+1:lowerBound(times,at??end)
 const prev=i>=0?i-1:next-1
 const bucket=chartBucket(hours)
 return <VStack alignment="leading" spacing={8}>
  <HStack spacing={8}>
   <Text font={14} fontWeight="semibold">延迟趋势</Text>
   <Picker title="" accessibilityLabel="曲线时长" pickerStyle="menu" value={String(hours)} onChanged={v=>{setCursor(null);onRange(Number(v) as ChartHours)}}>
    {CHART_HOURS.map(h=><Text key={String(h)} tag={String(h)}>{duration(h)}</Text>)}
   </Picker>
   <Spacer minLength={2}/>
   <Button title={at==null?"按时间查值":"返回实时"} buttonStyle="plain" foregroundStyle={BLUE} disabled={!times.length} action={()=>setCursor(at==null?times[times.length-1]:null)}/>
  </HStack>
  <Trend rows={rows} height={145} interval={interval} hours={hours} range={range} cursor={t} inspect={times.length?setCursor:undefined}/>
  {at!=null&&t!=null?<VStack alignment="leading" spacing={7} padding={10} frame={{maxWidth:"infinity",alignment:"leading"}} background={<RoundedRectangle cornerRadius={12} fill={CARD}/>}>
   <HStack spacing={8}>
    <Button title="上一轮" disabled={prev<0} action={()=>setCursor(times[prev])}/>
    <Spacer minLength={1}/><Text font={12} fontWeight="semibold" monospacedDigit lineLimit={1} minScaleFactor={0.7}>{clock(t)}</Text><Spacer minLength={1}/>
    <Button title="下一轮" disabled={next>=times.length} action={()=>setCursor(times[next])}/>
   </HStack>
   <Slider min={0} max={1000} step={1} value={Math.round((at-start)*1000/(end-start))} onChanged={v=>setCursor(Math.round(start+v*(end-start)/1000))} accessibilityLabel="查值时间"/>
   <DatePicker title="指定时间" startDate={Math.floor(start/60000)*60000} endDate={end} value={Math.floor(at/60000)*60000} onChanged={v=>setCursor(Math.min(end,Math.max(start,Math.floor(v/60000)*60000+30000)))}/>
   {i<0?subdued("该时段没有采样。用上一轮或下一轮跳到实际记录。"):series.map(r=><HStack key={r.id} spacing={6}>
     <Text font={12} foregroundStyle={routeHeaderColor(r.color)} lineLimit={1} minScaleFactor={0.7}>{r.name}</Text><Spacer minLength={0}/>
     <Text font={13} monospacedDigit fontWeight="medium">{!r.values.has(t)?"未采样":r.missing.has(t)?"未完成":r.values.get(t)==null?"请求失败":ms(r.values.get(t))}</Text>
   </HStack>)}
   {subdued("按最近一轮原始主测查值，最多偏移半个采样周期。时间显示为本地时间。")}
  </VStack>:null}
  <Rows rows={rows} limit={4}/>
  {subdued("概览和线路表统计近 24 小时。"+(bucket?"曲线取 "+bucket+" 分钟中位数，":"")+"点击图表可查看实测值。")}
 </VStack>
}
