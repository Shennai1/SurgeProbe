import {VStack,HStack,Text,Image,Spacer,Button,Link,Script,Widget} from "scripting"
import {loadDashboard} from "./client"
import {Header,Trend,EmptyPanel,PanelActionLabel,panelState,hasPanelData,T1,T2,BLUE,ORANGE,routeHeaderColor} from "./views"
import {Row,displayed,time,ms,pct,sampleIntervalOf} from "./model"
import {RefreshIntent} from "./app_intents"

const shared={lineLimit:1,minScaleFactor:0.68}
const rating=(r:Row)=>r.score==null?"—":(r.reference?"≈":"")+r.score
const value=(r:Row)=>String(r.lastStatus).startsWith("未完成")?"未完成":r.lastMs==null&&r.count?"失败":ms(r.lastMs)
function Grid({rows,dense}:{rows:Row[],dense:boolean}){
 const cell=(label:string,width:number,strong=false)=><Text font={strong?12:10} fontWeight={strong?"semibold":"regular"} foregroundStyle={strong?T1:T2} monospacedDigit {...shared} frame={{width,alignment:"trailing"}}>{label}</Text>
 return <VStack spacing={dense?2:5} alignment="leading">
  <HStack spacing={3}><Text font={10} foregroundStyle={T2}>近 24 小时</Text><Spacer minLength={1}/>{cell("最新",54)}{cell("P95",52)}{cell("评分",36)}</HStack>
  {rows.map(r=><HStack key={r.id} spacing={3}>
   <Text font={12} fontWeight="medium" foregroundStyle={routeHeaderColor(r.color)} frame={{maxWidth:"infinity",alignment:"leading"}} {...shared}>{r.name}</Text>
   {cell(value(r),54,true)}{cell(ms(r.p95),52)}{cell(rating(r),36,true)}
  </HStack>)}
 </VStack>
}
async function main(){
 const d=await loadDashboard(true)
 const small=Widget.family==="systemSmall",large=String(Widget.family).includes("Large")
 const height=Number(Widget.displaySize?.height)||(large?340:160)
 const dense=height<160
 const url=Script.createRunURLScheme("Surge Probe")
 const settingsURL=Script.createRunURLScheme("Surge Probe",{page:"settings"})
 const rows=displayed(d.snap?.rows??[]),first=rows[0],state=panelState(d)
 const at=d.snap?.lastRun,step=sampleIntervalOf(d.snap?.config)
 const stale=at!=null&&Date.now()-at>step*90000
 const warn=d.error||d.stale?state.kind==="cached"?"离线缓存":"采样异常":stale?"数据已旧":""
 const refresh=<Button intent={RefreshIntent(undefined)} buttonStyle="plain" accessibilityLabel="刷新测速"><HStack spacing={3}>
  <Text font={10} foregroundStyle={warn?ORANGE:T2} monospacedDigit {...shared}>{at?time(at):"—"}</Text><Image systemName="arrow.clockwise" font={12} foregroundStyle={BLUE}/>
 </HStack></Button>
 let content
 if(!hasPanelData(d)){
  const label="action" in state&&state.action?<PanelActionLabel title={state.action} compact={!large}/>:null
  content=<VStack alignment="leading" spacing={5}><Header d={d} compact={small}/>
   <EmptyPanel d={d} compact={small} medium={!large&&!small} action={small?label:label?<Link url={settingsURL}>{label}</Link>:null}/>
  </VStack>
 }else if(!first){
  content=<VStack alignment="leading" spacing={8}><Header d={d} compact={small}/><Text font={12} foregroundStyle={T2}>请在设置中启用线路并开启面板展示</Text></VStack>
 }else if(small){
  content=<VStack alignment="leading" spacing={dense?2:4}>
   <HStack><Image systemName="waveform.path.ecg" foregroundStyle={BLUE} font={13}/><Text font={10} foregroundStyle={T2}>24h</Text><Spacer minLength={1}/>{refresh}</HStack>
   <Spacer minLength={0}/>
   <Text font={12} fontWeight="semibold" foregroundStyle={routeHeaderColor(first.color)} {...shared}>{first.name}</Text>
   <Text font={dense?22:26} fontWeight="bold" monospacedDigit foregroundStyle={T1} {...shared}>{value(first)}</Text>
   <HStack><Text font={10} foregroundStyle={T2}>P95</Text><Spacer/><Text font={11} monospacedDigit>{ms(first.p95)}</Text></HStack>
   <Spacer minLength={0}/>
   <HStack><Text font={10} foregroundStyle={warn?ORANGE:T2} {...shared}>{warn||(first.score==null?"待积累":first.reference?"参考分":"综合分")}</Text><Spacer/><Text font={13} fontWeight="semibold" foregroundStyle={BLUE}>{rating(first)}</Text></HStack>
  </VStack>
 }else{
  const info=warn||(rows.some(r=>r.reference&&r.score!=null)?"≈ 参考分 · 未计高峰":rows.some(r=>r.score==null)?"— 暂无评分":"综合分 · 含高峰")
  content=<VStack spacing={dense?3:6} alignment="leading">
   <Header d={d} action={refresh} logoLink bodyURL={url}/>
   <Spacer minLength={0}/>
   {large?<Link url={url}><VStack spacing={6} alignment="leading">
    <HStack><Text font={12} foregroundStyle={T2}>24 小时趋势</Text><Spacer/><Text font={11} foregroundStyle={T2}>{"首条 "+first.count+" 次 · 失败率 "+pct(first.failureRate)}</Text></HStack>
    <Trend rows={rows} hours={24} height={Math.max(65,Math.min(160,height-145-rows.length*21))} interval={step}/>
   </VStack></Link>:null}
   <Link url={url}><Grid rows={rows} dense={!large}/></Link>
   <Spacer minLength={0}/>
   <HStack><Text font={10} foregroundStyle={warn?ORANGE:T2} {...shared}>{info}</Text><Spacer minLength={1}/><Text font={10} foregroundStyle={T2} {...shared}>{"展示 "+rows.length+" 条"}</Text></HStack>
  </VStack>
 }
 Widget.present(<VStack alignment="leading" padding={{horizontal:small?11:13,vertical:dense?8:11}} frame={{maxWidth:"infinity",maxHeight:"infinity",alignment:"topLeading"}} widgetURL={hasPanelData(d)&&first?url:settingsURL}>{content}</VStack>,{policy:"after",date:new Date(Date.now()+Math.max(1,step)*60000)})
}
void main().catch(()=>{
 const url=Script.createRunURLScheme("Surge Probe",{page:"settings"})
 Widget.present(<VStack alignment="leading" spacing={6} padding={12} widgetURL={url}><Text fontWeight="bold">Surge Probe</Text><Text font={12}>暂时无法刷新，点按检查设置</Text></VStack>)
})
