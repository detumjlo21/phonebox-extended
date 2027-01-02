// Service worker for opt-in tab observers and optional background page reloads.
// Only sanitized numbers reach the explicitly configured localhost endpoint.
importScripts('parser.js','live-core.js','background-core.js','background-scheduler.js');
'use strict';
const live = globalThis.WebQuotaLive;
const parser = globalThis.WebQuotaParser;
const prefix = 'pb-live:';
const keyOf = (p,w) => prefix+p+':'+w;
const isPopup = sender => sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('popup.html');
const isObserver = sender => sender.id === chrome.runtime.id && sender.frameId === 0 &&
  Number.isInteger(sender.tab?.id) && !!parser.providerOf(sender.url);
const validToken = s => typeof s === 'string' && /^[0-9a-f-]{36}$/.test(s);
let queue = Promise.resolve();
function serialized(fn) {
  const pending = queue.then(fn);
  queue = pending.catch(() => {});
  return pending;
}
async function sessions() {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all).filter(([k]) => k.startsWith(prefix));
}
async function remove(key,item,notify = true) {
  await chrome.storage.session.remove(key);
  if (notify) {
    try { await chrome.tabs.sendMessage(item.tabId,{type:'pb-live-stop-tab',token:item.token}); }
    catch (_) {}
  }
}
async function post(port,reading) {
  const data = live.payload(reading);
  if (!data || !live.validPort(port)) return {ok:false,stop:true};
  try {
    const response = await fetch('http://127.0.0.1:'+port+'/api/web-quota/submit',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
      credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)
    });
    if (!response.ok) return {ok:false,stop:[400,403,404,415].includes(response.status)};
    const result = await response.json();
    return {ok:result.ok===true};
  } catch (_) { return {ok:false}; }
}
const scheduler = globalThis.WebQuotaScheduler.create({chrome,post,serialized});
async function handle(msg,sender) {
  if (!msg || typeof msg.type !== 'string') return {ok:false};
  if (isPopup(sender)) {
    if (msg.type === 'pb-live-list') {
      return {ok:true,items:[...(await sessions()).map(([,x])=>({provider:x.provider,window:x.window,remaining:x.remaining,resetsAt:x.resetsAt??null,lastSent:x.lastSent,mode:'live',status:'ok'})),...await scheduler.list()]};
    }
    if (msg.type === 'pb-live-stop-all') {
      for (const [k,x] of await sessions()) await remove(k,x);
      await scheduler.stopAll();
      return {ok:true};
    }
    if (!['pb-live-start','pb-live-background'].includes(msg.type) || !live.validReading(msg) || !validToken(msg.token) ||
        !live.validPort(msg.port) || !Number.isInteger(msg.tabId)) return {ok:false};
    const tab = await chrome.tabs.get(msg.tabId);
    if (!tab?.active || parser.providerOf(tab.url) !== msg.provider) return {ok:false};
    const key = keyOf(msg.provider,msg.window);
    if (msg.type === 'pb-live-background') {
      const result = await scheduler.start(msg,tab);
      if (result.ok) {const prior=(await chrome.storage.session.get(key))[key]; if(prior) await remove(key,prior);}
      return result;
    }
    if (await scheduler.has(msg.provider,msg.window)) return {ok:false,conflict:true};
    const old = (await chrome.storage.session.get(key))[key];
    if (old && old.tabId !== msg.tabId) return {ok:false,conflict:true};
    if (old) await remove(key,old);
    const item = {token:msg.token,tabId:msg.tabId,provider:msg.provider,window:msg.window,
      remaining:msg.remaining,port:msg.port,lastSent:0};
    // Validate the still-selected DOM anchor before accepting any automatic data.
    const confirmed = await chrome.tabs.sendMessage(msg.tabId,{type:'pb-live-begin',token:item.token,
      provider:item.provider,window:item.window,remaining:item.remaining});
    if (!confirmed?.ok) return {ok:false,changed:true};
    item.resetsAt=live.validReset(confirmed.resetsAt);
    const result = await post(item.port,item);
    if (!result.ok) { await remove(key,item); return result; }
    item.lastSent = Date.now();
    await chrome.storage.session.set({[key]:item});
    return {ok:true};
  }
  if (!isObserver(sender) || !validToken(msg.token) || parser.providerOf(sender.url) !== msg.provider) return {ok:false,stop:true};
  const key = keyOf(msg.provider,msg.window);
  const item = (await chrome.storage.session.get(key))[key];
  if (!item || item.token !== msg.token || item.tabId !== sender.tab.id) return {ok:false,stop:true};
  if (msg.type === 'pb-live-end') {
    await remove(key,item,false);
    return {ok:true};
  }
  if (msg.type !== 'pb-live-reading' || !live.validReading(msg)) return {ok:false,stop:true};
  msg.resetsAt=live.validReset(msg.resetsAt);
  if (!live.shouldSend({remaining:item.remaining,resetsAt:item.resetsAt,at:item.lastSent},msg,Date.now()))
    return {ok:item.remaining === msg.remaining && (item.resetsAt??null)===msg.resetsAt};
  const result = await post(item.port,msg);
  if (result.stop) await remove(key,item,false);
  if (result.ok) {
    item.remaining = msg.remaining;
    item.resetsAt = msg.resetsAt;
    item.lastSent = Date.now();
    await chrome.storage.session.set({[key]:item});
  }
  return result;
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if (typeof msg?.type !== 'string' || !msg.type.startsWith('pb-live-')) return;
  serialized(()=>handle(msg,sender)).then(reply,()=>reply({ok:false}));
  return true;
});
function clearTab(tabId) {
  return serialized(async()=>{
    for (const [key,item] of await sessions()) if (item.tabId === tabId) await remove(key,item,false);
  });
}
chrome.tabs.onRemoved.addListener(tabId=>{ void clearTab(tabId); });
chrome.tabs.onUpdated.addListener((tabId,change)=>{ if (change.status === 'loading') void clearTab(tabId); });
