// Shared by the isolated tab monitor and worker. A live target must keep the
// exact normalized label around its one changing percentage. Fail closed.
(function(root) {
  'use strict';
  const parser = typeof module !== 'undefined' && module.exports ? require('./parser.js') : root.WebQuotaParser;
  const normalize = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd').toLowerCase().replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim();
  const windows = new Set(['five-hour','weekly','daily','general','pro','thinking','fast','deep-research']);
  const providers = new Set(['chatgptweb','geminiweb']);
  // Ignore only a recognizable relative reset countdown. Its units must not
  // become a second quota window (e.g. Weekly, resets in 5 hours), and
  // its changing minutes must not change the confirmed label fingerprint.
  const resetPattern = () => /\b(?:dat lai sau|resets? in|refresh(?:es)? in)\s+(?:\d{1,3}\s*(?:ngay|gio|phut|giay|tuan|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|weeks?)\b(?:\s*(?:,|and\b|va\b)\s*)?\s*){1,4}/g;
  function quotaLabel(text) {
    return normalize(text).replace(resetPattern(),' reset-countdown ').replace(/\s+/g,' ').trim();
  }
  const unitMs = {tuan:604800000,week:604800000,weeks:604800000,ngay:86400000,day:86400000,days:86400000,
    gio:3600000,hour:3600000,hours:3600000,hr:3600000,hrs:3600000,
    phut:60000,minute:60000,minutes:60000,min:60000,mins:60000,giay:1000,second:1000,seconds:1000,sec:1000,secs:1000};
  const maxResetMs = 31*86400000;
  function relativeReset(text, window, now) {
    const normalized = normalize(text);
    const matches = [...normalized.matchAll(resetPattern())];
    // Only one unambiguous explicit countdown, inside the confirmed row.
    if (matches.length !== 1 || [...normalized.matchAll(/\b(?:dat lai sau|resets? in|refresh(?:es)? in)\b/g)].length !== 1)
      return {resetsAt:null,resetPrecisionMs:null};
    // A partial parse of a decimal, unsupported unit or fifth unit is not a reset.
    const tail=normalized.slice(matches[0].index+matches[0][0].length);
    if (/^[-+]?\d/.test(tail) && !/^\d{1,3}(?:[.,]\d+)?\s*%/.test(tail))
      return {resetsAt:null,resetPrecisionMs:null};
    const units = [...matches[0][0].matchAll(/(\d{1,3})\s*(ngay|gio|phut|giay|tuan|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|weeks?)\b/g)];
    let duration=0, precision=Infinity;
    for (const [,n,unit] of units) {
      const ms=unitMs[unit], count=Number(n);
      if (!ms || ms>=precision || (precision!==Infinity && count*ms>=precision))
        return {resetsAt:null,resetPrecisionMs:null};
      duration += count*ms; precision=ms;
    }
    const max = ({'five-hour':5*3600000,weekly:7*86400000,daily:86400000})[window] || maxResetMs;
    // Do not invent a timestamp for zero, malformed, past or out-of-window durations.
    if (!duration || duration>max || !Number.isFinite(precision))
      return {resetsAt:null,resetPrecisionMs:null};
    const resetsAt=now+duration;
    return {resetsAt:validReset(resetsAt,now),resetPrecisionMs:precision};
  }
  function validReset(ts, now=Date.now()) {
    return Number.isSafeInteger(ts) && ts>now && ts-now<=maxResetMs ? ts : null;
  }
  function stableReset(previous, next, now=Date.now()) {
    const current=validReset(next?.resetsAt,now), prior=validReset(previous,now);
    if (current===null || prior===null) return current;
    const precision=next.resetPrecisionMs;
    // A rounded label does not establish a new reset every time it is read.
    const tolerance=[1000,60000,3600000,86400000,604800000].includes(precision) ? precision+2000 : 0;
    return Math.abs(prior-current)<=tolerance ? prior : current;
  }
  function identify(text, now=Date.now()) {
    if (typeof text !== 'string' || text.length > 350) return null;
    const label = quotaLabel(text);
    const parsed = parser.parseUsage(label);
    if (!parsed) return null;
    // No generic percent-only element: require the same explicitly selected
    // usage label, including the surrounding words and limit type.
    const signature = label.replace(/\d{1,3}(?:[.,]\d+)?\s*%/, '#%');
    return { ...parsed, signature, ...relativeReset(text,parsed.window,now) };
  }
  function sameTarget(anchor, text, now=Date.now()) {
    const next = identify(text,now);
    return next && anchor && next.window === anchor.window && next.signature === anchor.signature ? next : null;
  }
  function validReading(r) {
    return !!r && providers.has(r.provider) && windows.has(r.window) &&
      typeof r.remaining === 'number' && Number.isFinite(r.remaining) && r.remaining >= 0 && r.remaining <= 100;
  }
  function payload(r,now=Date.now()) {
    return validReading(r) ? {provider:r.provider, window:r.window, remaining:r.remaining, resetsAt:validReset(r.resetsAt,now)} : null;
  }
  function validPort(port) { return Number.isInteger(port) && port >= 1024 && port <= 65535; }
  function shouldSend(last, next, now) {
    return !last || (now - last.at >= 1000 && (last.remaining !== next.remaining || (last.resetsAt??null)!==(next.resetsAt??null) || now - last.at >= 60000));
  }
  const api = {identify,sameTarget,validReading,payload,validPort,shouldSend,validReset,stableReset,relativeReset};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WebQuotaLive = api;
})(globalThis);
