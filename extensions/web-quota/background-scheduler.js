// A five-second best-effort refresh while the worker is active, with a
// one-minute Chrome alarm to recover after suspension. Background mode uses
// normal browser navigation of a dedicated inactive tab, never a
// provider API. All state changes (and the final local submission) are queued
// with the live monitor so Stop cannot be overtaken by an old tab response.
(function(root) {
  'use strict';
  const bg = root.WebQuotaBackground;
  const live = root.WebQuotaLive;
  const prefix='pb-bg:', tabPrefix='pb-bg-tab:', alarmName='pb-web-quota-background';
  const keyOf=(p,w)=>prefix+p+':'+w;
  const refreshMs=5000, retryMs=30000;
  function create({chrome,post,serialized,now=()=>Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),
    schedule=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id)}) {
    const retryAt=new Map();
    let tick=null, cycling=false, nextAt=0;
    const configs=async()=>{
      const all=await chrome.storage.local.get(null);
      return Object.entries(all).filter(([k,x])=>k.startsWith(prefix) && bg.validTarget(x) && k===keyOf(x.provider,x.window));
    };
    const get=async key=>(await chrome.storage.local.get(key))[key];
    const granted=provider=>chrome.permissions.contains({origins:[bg.origins[provider]]});
    const same=(a,b)=>a && b && a.token===b.token;
    function clearTick() {
      if (tick!==null) {cancel(tick);tick=null;}
    }
    async function ensureAlarm() {
      if ((await configs()).some(([,x])=>!x.paused)) {
        if (!await chrome.alarms.get(alarmName)) await chrome.alarms.create(alarmName,{periodInMinutes:1});
        // Chrome alarms cannot fire every five seconds. Regular extension API
        // work normally keeps the worker active; the alarm is only a fallback.
        if (!cycling && tick===null) {
          tick=schedule(()=>{tick=null;void cycle().catch(()=>{});},Math.max(0,nextAt-now()));
        }
      } else {
        clearTick();nextAt=0;retryAt.clear();
        await chrome.alarms.clear(alarmName);
      }
    }
    async function status(key,old,state,pause=false) {
      return serialized(async()=>{
        const x=await get(key);
        if (!same(old,x) || x.paused) return;
        await chrome.storage.local.set({[key]:{...x,status:state,paused:pause}});
      });
    }
    async function failure(items,state,pause=false) {
      if (state==='loading' && items.length) retryAt.set(items[0][1].provider,now()+retryMs);
      for (const [key,x] of items) await status(key,x,state,pause);
    }
    async function lookup(id) {
      try { return await chrome.tabs.get(id); } catch (_) { return null; }
    }
    async function getTab(items) {
      return serialized(async()=>{
        // The user might have pressed Stop while this cycle was waiting.
        const provider=items[0][1].provider, url=items[0][1].url;
        const current=(await configs()).filter(([,x])=>x.provider===provider && x.url===url && !x.paused);
        if (!current.length || !await granted(provider)) return null;
        const mapKey=tabPrefix+provider;
        const saved=(await chrome.storage.session.get(mapKey))[mapKey];
        let tab=saved?.url===url ? await lookup(saved.id) : null;
        if (tab) {
          // Never reload a tab that the user has navigated elsewhere or unpinned.
          const intended=tab.url===url || tab.pendingUrl===url;
          if (!intended || !tab.pinned) return {moved:true};
          if (!tab.active && tab.status==='complete') {
            await chrome.tabs.reload(tab.id);
          }
        } else {
          tab=await chrome.tabs.create({url,active:false,pinned:true});
          if (!Number.isInteger(tab?.id)) return null;
          await chrome.storage.session.set({[mapKey]:{id:tab.id,url}});
        }
        return {id:tab.id,url};
      });
    }
    async function waitReady(id,url) {
      for (let i=0;i<40;i++) {
        const t=await lookup(id);
        if (!t) return {closed:true};
        if (t.status==='complete') return t.url===url && t.pinned ? {ok:true} : {moved:true};
        await sleep(500);
      }
      return {timeout:true};
    }
    async function withTimeout(work,ms) {
      let timer;
      try {return await Promise.race([work,new Promise((_,fail)=>{timer=setTimeout(()=>fail(Error('timeout')),ms);})]);}
      finally {clearTimeout(timer);}
    }
    async function submit(key,old,tab,ans) {
      await serialized(async()=>{
        const x=await get(key);
        if (!same(x,old) || x.paused) return;
        if (!await granted(x.provider)) {
          await chrome.storage.local.set({[key]:{...x,status:'permission',paused:true}});
          return;
        }
        // The reading might have been made just before a navigation or stop.
        const t=await lookup(tab.id);
        if (t?.url!==x.url || !t.pinned || t.status!=='complete') return;
        const reading={provider:x.provider,window:x.window,remaining:ans.remaining,resetsAt:live.stableReset(x.resetsAt,ans,now())};
        if (ans.ok!==true || !live.validReading(reading)) {
          await chrome.storage.local.set({[key]:{...x,status:'needs-page',paused:true}});
          return;
        }
        const result=await post(x.port,reading);
        const next=result.ok ? {...x,remaining:ans.remaining,resetsAt:reading.resetsAt,lastSent:now(),status:'ok'} :
          {...x,status:result.stop?'agent-rejected':'agent-offline',paused:!!result.stop};
        await chrome.storage.local.set({[key]:next});
      });
    }
    async function run(items) {
      const provider=items[0][1].provider,url=items[0][1].url;
      if ((retryAt.get(provider)||0)>now()) return;
      try {
        if (!await granted(provider)) { await failure(items,'permission',true); return; }
        const tab=await getTab(items);
        if (!tab) return;
        if (tab.moved) { await failure(items,'needs-page',true); return; }
        const ready=await waitReady(tab.id,url);
        if (ready.moved) {await failure(items,'needs-page',true);return;}
        if (!ready.ok) {await failure(items,'loading');return;}
        if (!await granted(provider)) {await failure(items,'permission',true);return;}
        const active=(await configs()).filter(([,x])=>x.provider===provider && x.url===url && !x.paused);
        if (!active.length) return;
        // No permanent content script: inject on the exact opted-in tab only.
        await chrome.scripting.executeScript({target:{tabId:tab.id},files:['parser.js','live-core.js','background-core.js','monitor.js']});
        await Promise.all(active.map(async([key,x])=>{
          try {
            const response=await withTimeout(chrome.tabs.sendMessage(tab.id,{type:'pb-bg-read',
              provider:x.provider,window:x.window,remaining:x.remaining,port:x.port,url:x.url,selector:x.selector,digest:x.digest}),18000);
            await submit(key,x,tab,response || {});
          } catch (_) {await failure([[key,x]],'loading');}
        }));
      } catch (_) {await failure(items,'loading');}
    }
    async function cycle() {
      // One cycle at a time even if an alarm and timer wake together.
      if (cycling) return;
      if (now()<nextAt) {await serialized(ensureAlarm);return;}
      clearTick();
      cycling=true;
      nextAt=now()+refreshMs;
      try {
        const groups=new Map();
        for (const item of await configs()) {
          const x=item[1]; if (x.paused) continue;
          if (!groups.has(x.provider)) groups.set(x.provider,[]);
          groups.get(x.provider).push(item);
        }
        await Promise.all([...groups.values()].map(run));
      } finally {
        // Slow navigation must finish before another reload, with a short
        // breathing room. Temporary loading errors retry no sooner than 30s.
        nextAt=Math.max(nextAt,now()+1000);
        cycling=false;
        await serialized(ensureAlarm).catch(()=>{});
      }
    }
    async function start(msg,tab) {
      if (!tab?.active || !bg.usageUrl(tab.url) || !await granted(msg.provider)) return {ok:false,permission:true};
      const target=await chrome.tabs.sendMessage(tab.id,{type:'pb-bg-confirm',token:msg.token,
        provider:msg.provider,window:msg.window,remaining:msg.remaining});
      const x={provider:msg.provider,window:msg.window,remaining:msg.remaining,port:msg.port,token:msg.token,
        url:target?.url,selector:target?.selector,digest:target?.digest,resetsAt:live.validReset(target?.resetsAt,now()),lastSent:now(),status:'waiting',paused:false};
      if (!target?.ok || !bg.validTarget(x) || x.url!==tab.url) return {ok:false,changed:true};
      if ((await configs()).some(([,y])=>y.provider===x.provider && y.url!==x.url)) return {ok:false,conflict:true};
      const key=keyOf(x.provider,x.window);
      const result=await post(x.port,x);
      if (!result.ok) return result;
      await chrome.storage.local.set({[key]:x});
      // Begin immediately if idle, otherwise the next scheduled cycle reads this target.
      retryAt.delete(x.provider);
      await ensureAlarm();
      void cycle().catch(()=>{});
      return {ok:true};
    }
    async function list() {
      return (await configs()).map(([,x])=>({provider:x.provider,window:x.window,remaining:x.remaining,resetsAt:x.resetsAt??null,
        lastSent:x.lastSent,status:x.status,mode:'background',paused:x.paused}));
    }
    async function stopAll() {
      clearTick();nextAt=0;retryAt.clear();
      const keys=(await configs()).map(([k])=>k);
      for (const key of keys) await chrome.storage.local.remove(key);
      for (const p of Object.keys(bg.origins)) {
        const k=tabPrefix+p, saved=(await chrome.storage.session.get(k))[k];
        await chrome.storage.session.remove(k);
        if (!saved) continue;
        const tab=await lookup(saved.id);
        // Closing a tab the user has taken over or navigated away from could lose work.
        if (tab && !tab.active && tab.pinned && (tab.url===saved.url || tab.pendingUrl===saved.url))
          try { await chrome.tabs.remove(tab.id); } catch (_) {}
      }
      await chrome.alarms.clear(alarmName);
      // Remove persistent site permission as well; one-shot activeTab still works.
      try {await chrome.permissions.remove({origins:Object.values(bg.origins)});} catch (_) {}
    }
    function wake() {
      void serialized(ensureAlarm).then(cycle).catch(()=>{});
    }
    chrome.alarms.onAlarm.addListener(a=>{if (a.name===alarmName) void cycle().catch(()=>{});});
    chrome.runtime.onStartup.addListener(wake);
    chrome.runtime.onInstalled.addListener(wake);
    chrome.permissions.onRemoved.addListener(wake);
    // A restarted worker restores both the short timer and the recovery alarm.
    void serialized(ensureAlarm).catch(()=>{});
    return {start,list,stopAll,cycle,has:async(p,w)=>!!await get(keyOf(p,w))};
  }
  root.WebQuotaScheduler={create};
})(globalThis);
