// Background mode is opt-in and only accepts a recoverable settings/usage route.
// Persist an exact structural selector and a digest of the confirmed label,
// never the label itself, cookies, chat content or a provider credential.
(function(root) {
  'use strict';
  const parser = typeof module !== 'undefined' && module.exports ? require('./parser.js') : root.WebQuotaParser;
  const live = typeof module !== 'undefined' && module.exports ? require('./live-core.js') : root.WebQuotaLive;
  const origins = {chatgptweb:'https://chatgpt.com/*',geminiweb:'https://gemini.google.com/*'};
  function usageUrl(value) {
    try {
      if (typeof value !== 'string' || value.length > 300) return null;
      const u = new URL(value);
      const overview = u.origin==='https://chatgpt.com' && u.pathname==='/settings/usage' && u.search==='?tab=overview';
      if (!parser.providerOf(u.href) || u.username || u.password || (u.search && !overview)) return null;
      // Never reopen conversation URLs or URL parameters that may carry personal data.
      const path = /^\/(?:u\/\d{1,2}\/)?(?:app\/?|settings(?:\/(?:usage|usage-limits|plan|subscription|account))?\/?|usage(?:-limits)?\/?|codex\/(?:settings\/)?usage\/?|)$/i;
      const hash = /^#\/?(?:settings(?:[\/_-](?:usage(?:[\/_-]limits)?|plan|subscription|account))?|usage(?:[\/_-]limits)?)\/?$/i;
      if (!path.test(u.pathname) || (u.hash && !hash.test(u.hash))) return null;
      return u.href;
    } catch (_) { return null; }
  }
  const selectorPart = /^[a-z][a-z0-9-]{0,31}:nth-of-type\([1-9][0-9]{0,3}\)$/;
  function validSelector(s) {
    if (typeof s !== 'string' || s.length > 1100) return false;
    const parts = s.split(' > ');
    return parts.length <= 40 && (parts.length >= 2 || /^#[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(parts[0])) &&
      (parts[0] === 'body' || /^#[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(parts[0])) &&
      parts.slice(1).every(x=>selectorPart.test(x));
  }
  function validTarget(x) {
    return !!x && live.validReading(x) && live.validPort(x.port) &&
      usageUrl(x.url) === x.url && parser.providerOf(x.url) === x.provider &&
      validSelector(x.selector) && typeof x.digest === 'string' && /^[0-9a-f]{64}$/.test(x.digest);
  }
  function descriptor(el, doc) {
    if (!el || el === doc.body || el === doc.documentElement) return null;
    if (/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(el.id || '') && doc.querySelectorAll('#'+el.id).length === 1) return '#'+el.id;
    const parts = [];
    let node = el;
    // Use a unique simple ID on an ancestor where available; otherwise a bounded
    // structural path. Re-query only that single small element, not the page.
    while (node && node !== doc.body && parts.length < 39) {
      const parent = node.parentElement, tag = node.localName;
      if (!parent || !/^[a-z][a-z0-9-]{0,31}$/.test(tag || '')) return null;
      let n = 1;
      for (let p=node.previousElementSibling;p;p=p.previousElementSibling) if (p.localName === tag) n++;
      if (n > 9999) return null;
      parts.unshift(tag+':nth-of-type('+n+')');
      node = parent;
      if (node !== doc.body && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(node.id || '') &&
          doc.querySelectorAll('#'+node.id).length === 1) {
        parts.unshift('#'+node.id);
        break;
      }
    }
    if (node === doc.body) parts.unshift('body');
    const s = parts.join(' > ');
    if (!validSelector(s)) return null;
    const matches = doc.querySelectorAll(s);
    return matches.length === 1 && matches[0] === el ? s : null;
  }
  async function digest(signature) {
    const bytes = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature));
    return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  }
  const api = {origins,usageUrl,validSelector,validTarget,descriptor,digest};
  if (typeof module !== 'undefined' && module.exports) module.exports=api;
  else root.WebQuotaBackground=api;
})(globalThis);
