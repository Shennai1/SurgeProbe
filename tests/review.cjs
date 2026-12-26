// Run with Node.js and TypeScript installed. No network or Scripting data needed.
const ts = require('typescript')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const cache = new Map()
const h = (type, props, ...children) => ({type, props: {...props, children}})
function load(name) {
  if (cache.has(name)) return cache.get(name)
  const base = path.join(__dirname, '../Scripting', name)
  const file = fs.existsSync(base+'.ts') ? base+'.ts' : base+'.tsx'
  const code = ts.transpile(fs.readFileSync(file, 'utf8'), {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.React, jsxFactory: 'h'
  })
  const out = {}
  cache.set(name, out)
  new Function('exports', 'require', 'h', code)(out, load, h)
  return out
}

const {rateRoutes, nearest, lowerBound, inspectSeries} = load('./analysis')
const {snapshot, analyze} = load('./native')
const {DEFAULT} = load('./model')
const cfg = {...DEFAULT, interval: 1, chartHours: 168}
const start = (day, hour) => new Date(2026, 11, day, hour).getTime()
const block = (t, n, value, status = 'OK') =>
  Array.from({length:n}, (_,i)=>[t + i*60000, value, status])
const day = start(26, 10), evening = start(26, 20)
function evaluate(samples, days=7) {
  const history = {direct: {node:'DIRECT', samples}}
  const now = samples.at(-1)[0]
  const snap = snapshot(cfg, history, now, now, days)
  const report = analyze(cfg, history, 19, 23, now, days)
  return {row:snap.rows[0], rating:rateRoutes(snap.rows,report,days)[0]}
}

const good = block(day,20,50)
assert.equal(evaluate(good.slice(1)).rating.score, null)
assert.equal(evaluate(good).rating.score, Math.round(100 * (90 - 1 - 0.75) / 90))
assert.equal(evaluate(good.map(([t,v],i)=>[t+i*60000,v,'OK'])).rating.score, null)
const oneNight = [...good,...block(evening,20,100)]
assert.equal(evaluate(oneNight).rating.possible,90)
assert.equal(evaluate(oneNight,1).rating.possible,100)
const both = evaluate([...oneNight,...block(start(27,20),20,100)])
assert.equal(both.rating.peakIncluded,true)
assert.equal(both.rating.parts.at(-1).loss,10)
const failures = block(day+20*60000,3,null,'请求失败')
const incident = evaluate([...good,...failures])
assert.equal(incident.rating.parts[4].loss,20)
assert.equal(evaluate([...good,...failures.slice(0,2)]).rating.parts[4].loss,0)
assert.equal(evaluate([...good,...failures.map(([t,v,s],i)=>[failures[0][0]+i*1000,v,s])]).rating.parts[4].loss,0)
assert.equal(evaluate(block(day,21,null,'请求失败')).rating.score,null)
const missed = block(day+23*60000,1,null,'未完成')
const {row,rating} = evaluate([...good,...failures,...missed])
assert.equal(rating.missing,1)
assert.equal(row.failureRate,3/23)
assert.equal(evaluate([...good,...block(day+23*60000,21,null,'未完成')]).rating.score,null)
const {series,times} = inspectSeries([row,{...row,visible:false}])
assert.equal(series.length,1)
assert.equal(times.length,24)
assert.equal(series[0].missing.has(times.at(-1)),true)
assert.equal(series[0].missing.has(times.at(-2)),false)
assert.equal(series[0].values.get(times.at(-2)),null)
assert.equal(nearest([],0,1),-1)
assert.equal(nearest(times,day+30000,30000),0)
assert.equal(nearest(times,day+30001,30000),1)
assert.equal(nearest([day,evening],day+3600000,30000),-1)
assert.equal(lowerBound([day,evening],day+3600000),1)
assert.equal(nearest(times,times.at(-1)+1,30000),23)
console.log('Ratings, gaps, incidents and raw sample lookup passed')

function flatten(tree) {
  if (tree == null || typeof tree === 'boolean') return ''
  if (Array.isArray(tree)) return tree.map(flatten).join(' ')
  if (typeof tree !== 'object') return String(tree)
  return flatten(typeof tree.type === 'function' ? tree.type(tree.props) : tree.props.children)
}
let output, dashboard
const Widget = {present: tree=>{output=tree}}
cache.set('scripting',new Proxy({
  Widget, Script:{createRunURLScheme:()=>''},
  AppIntentManager:{register:()=>()=>({})},AppIntentProtocol:{AppIntent:'test'}
},{get:(target,key)=>target[key]??key}))
cache.set('./client',{loadDashboard:async widget=>widget?dashboard:null})
async function render(size) {
  Widget.family = 'system'+size
  Widget.displaySize = {height:size==='Large'?340:155}
  cache.delete('./widget')
  output = null
  load('./widget')
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok(output)
  return flatten(output)
}
async function checkWidgets() {
  const rows = Array.from({length:5},(_,i)=>({...row,id:String(i),name:'Route'+i,
    visible:i>0,score:91,reference:true,lastStatus:'OK',lastMs:50}))
  dashboard={snap:{config:cfg,rows,lastRun:Date.now()},overview:{mode:'HTTPS'}}
  const small=await render('Small')
  assert.match(small,/Route1/)
  assert.doesNotMatch(small,/Route0|Route2/)
  assert.match(small,/≈91/)
  const medium=await render('Medium')
  assert.match(medium,/Route4/)
  assert.doesNotMatch(medium,/Route0|24 小时趋势/)
  assert.match(await render('Large'),/24 小时趋势/)
  dashboard.connectionVerified=false
  dashboard.error='offline'
  assert.match(await render('Medium'),/离线缓存/)
  dashboard={snap:null,overview:null,error:'请先设置 API Key'}
  assert.match(await render('Small'),/API Key/)
  console.log('Small, medium and large widget component checks passed')
}
checkWidgets().catch(e=>{console.error(e);process.exitCode=1})
