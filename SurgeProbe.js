// Surge Probe for iOS 0.1.4 | local 24-hour HTTPS monitor
(function () {
  const key = 'SurgeProbe.ios.1', day = 86400000;
  const panel = typeof $input !== "undefined" && $input && $input.purpose === 'panel';
  const args = String(typeof $argument === 'string' ? $argument : '').split('|').map(x => x.trim());
  const names = args.slice(0,4).filter((x,i,a) => x && (i === 0 || x !== 'OFF') && a.indexOf(x) === i);
  const url = args[4], minutes = Number(args[5]);
  const started = Date.now();
  function finish(content, color, time) {
    if (!panel) { if (!time) console.log(content); return $done({}); }
    const d = new Date(time || started);
    const clock = [d.getHours(),d.getMinutes()].map(x=>('0'+x).slice(-2)).join(':');
    $done({title:'网络探针 · HTTPS' + (time ? '   '+clock : ''),content:content,
      icon:'waveform.path.ecg','icon-color':color});
  }
  function read() {
    try {
      const r = JSON.parse($persistentStore.read(key) || 'null');
      if (r && r.url === url && Array.isArray(r.rows)) return r.rows;
    } catch (_) {}
    return [];
  }
  function history(rows,name) {
    const row = rows.find(r=>r && r.name===name);
    return row && Array.isArray(row.data) ? row.data.filter(s=>Array.isArray(s) &&
      s[0]>Date.now()-day && s[0]<=Date.now() && (s[1]===null || Number.isFinite(s[1]))) : [];
  }
  function describe(row) {
    const data=row.data, last=data[data.length-1];
    const good=data.map(s=>s[1]).filter(v=>v!==null);
    const sorted=good.slice().sort((a,b)=>a-b);
    const pct=p=>sorted.length ? sorted[Math.ceil(sorted.length*p)-1] : '—';
    const jitter=good.length<2?'—':Math.round(good.slice(1).reduce((s,v,i)=>s+Math.abs(v-good[i]),0)/(good.length-1));
    const failed=data.length-good.length;
    const rate=Number((100*failed/data.length).toFixed(1));
    const status=last[1]===null ? last[2] || '失败' : last[1]+' ms';
    const bars=data.slice(-18).map(s=>s[1]===null?'×':'▁▂▃▄▅▆▇█'[[50,100,150,200,300,500,800].filter(n=>s[1]>=n).length]).join('');
    const label=pinned && row.name===names[0] ? group+' › '+pinned.name : row.name;
    let line=label+'  ·  '+status+'   '+bars;
    if (names.length===1) {
      const mean=good.length?Math.round(good.reduce((a,b)=>a+b,0)/good.length):'—';
      line+='\n均值 '+mean+'   P50 '+pct(.5)+'   P95 '+pct(.95)+' ms';
      line+='\n抖动 '+jitter+' ms   失败 '+rate+'% ('+failed+'/'+data.length+')';
    } else line+='\nP95 '+pct(.95)+' ms   抖动 '+jitter+' ms   失败 '+rate+'%';
    return line;
  }
  function show(rows,saved) {
    const latest=rows.map(r=>r.data[r.data.length-1]);
    const bad=latest.some(s=>s[1]===null);
    const note=!saved?'未能保存历史':bad?'请核对策略名及测试地址':'近 24h · 每 '+minutes+' 分钟';
    finish(rows.map(describe).join('\n')+'\n'+note,
      bad||!saved?'E05B47':latest.some(s=>s[1]>=500)?'DB8B22':'159B81',Math.max(...latest.map(s=>s[0])));
  }
  if (!names.length || ![6,7].includes(args.length) || !/^https:\/\/[^\s]+$/i.test(url) ||
      !Number.isInteger(minutes) || minutes<1 || minutes>30 || 60%minutes!==0)
    return finish('请检查策略、HTTPS 地址或采样间隔','E05B47');
  // Resolve only the primary route. Never change the user's selected policy.
  const group=args[0], target=args[6] || 'GROUP';
  let pinned=null;
  function stop(message) {return finish(group+' · '+message,'E05B47');}
  function resolve(info,details) {
    const external=info['external-policies'] || [];
    const local=info.proxies || [];
    const groups=info['policy-groups'] || [];
    const rows=[];
    function add(name,id) {
      if(typeof name==='string' && typeof id==='string' && id &&
        !rows.some(r=>r.id===id)) rows.push({name,id});
    }
    for(const item of external) if(item.group===group) add(item.name,item.identifier);
    const raw=details[group] || (details.groups || {})[group] || [];
    const members=Array.isArray(raw)?raw:raw.policies || raw.options || raw.members || [];
    if(Array.isArray(members)) for(const member of members) {
      if(!member) continue;
      const name=typeof member==='string'?member:member.name || member.policy;
      const id=member.identifier || name;
      const ext=external.filter(e=>e.identifier===id);
      if(ext.length) {ext.forEach(e=>add(e.name,e.identifier));continue;}
      if(typeof name!=='string' || groups.includes(name)) continue;
      if(local.includes(name) || name==='DIRECT') add(name,name);
    }
    if(!rows.length) return stop('未找到可用节点，请核对组名。订阅节点需 Surge iOS 6+，嵌套组请填下一级组名。');
    const list=/^LIST(\d*)$/i.exec(target);
    if(list) {
      const pages=Math.ceil(rows.length/5);
      const page=Math.min(pages,Math.max(1,Number(list[1])||1));
      const lines=rows.slice((page-1)*5,page*5).map(r=>r.name);
      return finish([group+' · '+page+'/'+pages+' 页',...lines,
        '将 node 改为节点全名'+(page<pages?' · 下页 LIST'+(page+1):'')].join('\n'),'3385CD',started);
    }
    const matches=rows.filter(r=>r.name===target);
    if(matches.length!==1) return stop(matches.length?'节点重名，无法固定':'找不到「'+target+'」，请用 LIST 查名称');
    pinned=matches[0];
    names[0]=JSON.stringify([group,pinned.name,pinned.id]);
    sample();
  }
  function lookup() {
    if(typeof $httpAPI!=='function') return stop('无法使用 Surge 内部接口');
    $httpAPI('GET','/v1/policies',{include_external:true},info=>{
      if(!info || info.error) return stop('读取策略失败，请检查 Surge 版本');
      let details={};
      try {details=$surge.selectGroupDetails().groups || {};} catch (_) {}
      if(Array.isArray(details[group])) return resolve(info,details);
      $httpAPI('GET','/v1/policy_groups',{},response=>{
        resolve(info,response || {});
      });
    });
  }
  if(target==='GROUP') return sample();
  if(!panel && /^LIST\d*$/i.test(target)) return $done({});
  return lookup();

  function sample() {
    const cache=read().filter(Boolean);
    const old=names.map(name=>({name,data:history(cache,name)}));
    if (panel && typeof $trigger!=="undefined" && $trigger==='auto-interval' &&
        old.every(r=>r.data.length && started-r.data[r.data.length-1][0]<minutes*60000)) return show(old,true);
    const results=[];
    let remaining=names.length;
    names.forEach((name,i)=>{
      let ended=false;
      const t=Date.now();
      function record(value,reason) {
        if(ended) return;
        ended=true;
        results[i]=[t,value,reason];
        if(--remaining) return;
        const existing=read();
        const rows=names.map((name,j)=>{
          const data=history(existing,name);
          data.push(results[j]);
          data.sort((a,b)=>a[0]-b[0]);
          return {name,data:data.slice(-1500)};
        });
        let saved=false;
        try {saved=$persistentStore.write(JSON.stringify({url,rows}),key)!==false;} catch (_) {}
        show(rows,saved);
      }
      try {
        $httpClient.get({url,policy:(i===0 && pinned ? pinned.id : name),timeout:6,'auto-redirect':false,'auto-cookie':false,
          headers:{'Cache-Control':'no-cache'}},(err,res)=>{
          if(err || !res) return record(null,'请求失败');
          if(Number(res.status)!==204) return record(null,'HTTP '+res.status);
          record(Math.max(0,Date.now()-t),'');
        });
      } catch (_) {record(null,'调用失败');}
    });
  }
})();
