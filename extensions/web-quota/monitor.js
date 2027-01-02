// Injected only by an explicit extension action on the selected provider tab.
// Never scans the document, storage, cookies or network. Holds a single DOM
// reference per confirmed quota; stops if that reference or label is lost.
(() => {
  'use strict';
  if (globalThis.PhoneBoxWebQuotaMonitorLoaded) return;
  globalThis.PhoneBoxWebQuotaMonitorLoaded = true;
  const parser = globalThis.WebQuotaParser;
  const live = globalThis.WebQuotaLive;
  const bg = globalThis.WebQuotaBackground;
  const active = new Map();
  let pending = null;
  function readElement(el) {
    if (!el?.isConnected || el === document.body || el === document.documentElement || !el.getClientRects().length ||
        el.closest('input,textarea,[contenteditable]:not([contenteditable="false"]),[aria-hidden="true"],[hidden]')) return null;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility !== 'visible') return null;
    const text = el.innerText;
    return typeof text === 'string' && text.length <= 350 ? text : null;
  }
  // A real Usage row commonly has its heading and value in sibling elements.
  // Starting from the user's selected text, inspect only its nearby ancestors.
  // Never cross a container holding another percentage or a different window.
  function selectedTarget(el,selected) {
    let fallback = null, named = null;
    for (let depth=0;el && depth<7;depth++,el=el.parentElement) {
      const text=readElement(el);
      if (!text) break;
      const anchor=live.identify(text);
      if (!anchor || anchor.remaining !== selected.remaining) break;
      if (selected.window !== 'general' && anchor.window !== selected.window) break;
      if (anchor.window !== 'general') {
        if (named && named.anchor.window!==anchor.window) break;
        if (!named) named={el,anchor};
        if (anchor.resetsAt!==null) return {el,anchor};
      } else if(named) break;
      if (!fallback) fallback={el,anchor};
      // General is only a fallback while looking for the named quota nearby.
      // A container with multiple numeric percentages fails identify().
    }
    return named || fallback;
  }
  function preview() {
    pending = null;
    const provider = parser.providerOf(location.href);
    const selection = window.getSelection();
    if (!provider || !selection || selection.rangeCount !== 1) return {ok:false};
    const text = String(selection.toString());
    const selected = live.identify(text);
    if (!selected) return {ok:false};
    const node = selection.getRangeAt(0).commonAncestorContainer;
    const el = node.nodeType === 1 ? node : node.parentElement;
    // A broad selection is still available for one-time manual sync, never live.
    const target = selectedTarget(el,selected);
    if (!target) return {ok:true,reading:{window:selected.window,remaining:selected.remaining,resetsAt:selected.resetsAt},token:null};
    const {anchor,el:anchorEl}=target;
    const token = crypto.randomUUID();
    pending = {selector:bg?.descriptor(anchorEl,document),el:anchorEl,anchor,provider,url:location.href,token};
    return {ok:true, reading:{window:anchor.window,remaining:anchor.remaining,resetsAt:anchor.resetsAt}, token,
      canBackground:!!bg?.usageUrl(location.href) && !!bg.descriptor(anchorEl,document)};
  }
  function current(item) {
    if (location.href !== item.url || parser.providerOf(location.href) !== item.provider) return null;
    if (!item.el.isConnected && item.selector && bg.validSelector(item.selector)) {
      const nodes=document.querySelectorAll(item.selector);
      if(nodes.length!==1 || !live.sameTarget(item.anchor,readElement(nodes[0])))return null;
      item.el=nodes[0];
      if(item.observer){
        item.observer.disconnect();
        item.observer.observe(item.el,{subtree:true,childList:true,characterData:true,attributes:true});
      }
    }
    return live.sameTarget(item.anchor, readElement(item.el));
  }
  function stop(item, report) {
    if (active.get(item.token) !== item) return;
    active.delete(item.token);
    item.observer?.disconnect();
    clearInterval(item.interval);
    clearTimeout(item.timer);
    if (report) chrome.runtime.sendMessage({type:'pb-live-end',token:item.token,provider:item.provider,window:item.anchor.window}).catch(() => {});
  }
  async function check(item) {
    if (active.get(item.token) !== item || item.busy) return;
    const next = current(item);
    if (!next) {
      if(location.href!==item.url || ++item.misses>=6)stop(item,true);
      return;
    }
    item.misses=0;
    const now = Date.now();
    next.resetsAt = live.stableReset(item.last?.resetsAt,next,now);
    if (now < item.retryAt || !live.shouldSend(item.last,next,now)) return;
    item.busy = true;
    try {
      const result = await chrome.runtime.sendMessage({type:'pb-live-reading',token:item.token,
        provider:item.provider,window:next.window,remaining:next.remaining,resetsAt:next.resetsAt});
      if (result?.stop) stop(item,false);
      else if (result?.ok) item.last = {remaining:next.remaining,resetsAt:next.resetsAt,at:Date.now()};
      else item.retryAt = Date.now()+15000;
    } catch (_) { item.retryAt = Date.now()+15000; }
    finally { item.busy = false; }
  }
  function begin(msg) {
    const candidate = pending;
    if (!candidate || msg.token !== candidate.token || msg.provider !== candidate.provider ||
      msg.window !== candidate.anchor.window || msg.remaining !== candidate.anchor.remaining) return {ok:false};
    const value = current(candidate);
    if (!value || value.remaining !== msg.remaining) return {ok:false};
    pending = null;
    const item = {...candidate,misses:0,last:{remaining:value.remaining,resetsAt:value.resetsAt,at:Date.now()},retryAt:0,busy:false};
    active.set(item.token,item);
    item.observer = new MutationObserver(() => {
      if (item.timer) return;
      item.timer = setTimeout(() => { item.timer = null; void check(item); }, 200);
    });
    item.observer.observe(item.el,{subtree:true,childList:true,characterData:true,attributes:true});
    item.interval = setInterval(() => void check(item), 2000);
    return {ok:true,resetsAt:value.resetsAt};
  }
  async function confirmBackground(msg) {
    const candidate = pending;
    if (!bg || !candidate || msg.token !== candidate.token || msg.provider !== candidate.provider ||
      msg.window !== candidate.anchor.window || msg.remaining !== candidate.anchor.remaining) return {ok:false};
    const value = current(candidate), url = bg.usageUrl(location.href);
    const selector = bg.descriptor(candidate.el,document);
    if (!url || !selector || value?.remaining !== msg.remaining) return {ok:false};
    const digest = await bg.digest(candidate.anchor.signature);
    const again=current(candidate);
    if (pending !== candidate || !again || again.remaining !== msg.remaining) return {ok:false};
    pending = null;
    return {ok:true,url,selector,digest,resetsAt:again.resetsAt};
  }
  async function readBackground(msg) {
    if (!bg || !bg.validTarget(msg) || location.href !== msg.url) return {ok:false};
    // A freshly reloaded SPA may create its Usage panel after document load.
    // Only retry the one exact selector; no document-wide text or API scanning.
    for (let attempt=0;attempt<15;attempt++) {
      if (location.href !== msg.url) return {ok:false};
      const matches = document.querySelectorAll(msg.selector);
      if (matches.length === 1) {
        const el = matches[0];
        const value = live.identify(readElement(el));
        if (value && value.window === msg.window && await bg.digest(value.signature) === msg.digest &&
            location.href === msg.url && el.isConnected) {
          // Recheck after the asynchronous digest in case the app replaced the label.
          const again = live.identify(readElement(el));
          if (again && again.signature === value.signature && again.remaining === value.remaining)
            return {ok:true,remaining:again.remaining,resetsAt:again.resetsAt,resetPrecisionMs:again.resetPrecisionMs};
        }
      }
      if (attempt < 14) await new Promise(resolve=>setTimeout(resolve,750));
    }
    return {ok:false};
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply) => {
    if (sender.id !== chrome.runtime.id || !msg) return;
    if (msg.type === 'pb-live-preview') reply(preview());
    else if (msg.type === 'pb-live-begin') reply(begin(msg));
    else if (msg.type === 'pb-bg-confirm') { confirmBackground(msg).then(reply,()=>reply({ok:false})); return true; }
    else if (msg.type === 'pb-bg-read') { readBackground(msg).then(reply,()=>reply({ok:false})); return true; }
    else if (msg.type === 'pb-live-stop-tab') {
      const item = active.get(msg.token);
      if (item) stop(item,false);
      reply({ok:true});
    }
  });
  window.addEventListener('pagehide', () => {
    for (const item of active.values()) stop(item,true);
    pending = null;
  });
})();
