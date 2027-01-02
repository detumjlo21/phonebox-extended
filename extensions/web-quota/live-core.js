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
  function quotaLabel(text) {
    return normalize(text).replace(/\b(?:dat lai sau|resets? in|refresh(?:es)? in)\s+(?:\d{1,3}\s*(?:ngay|gio|phut|giay|tuan|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|weeks?)\b(?:\s*(?:,|and\b|va\b)\s*)?\s*){1,4}/g,' reset-countdown ').replace(/\s+/g,' ').trim();
  }
  function identify(text) {
    if (typeof text !== 'string' || text.length > 350) return null;
    const label = quotaLabel(text);
    const parsed = parser.parseUsage(label);
    if (!parsed) return null;
    // No generic percent-only element: require the same explicitly selected
    // usage label, including the surrounding words and limit type.
    const signature = label.replace(/\d{1,3}(?:[.,]\d+)?\s*%/, '#%');
    return { ...parsed, signature };
  }
  function sameTarget(anchor, text) {
    const next = identify(text);
    return next && anchor && next.window === anchor.window && next.signature === anchor.signature ? next : null;
  }
  function validReading(r) {
    return !!r && providers.has(r.provider) && windows.has(r.window) &&
      typeof r.remaining === 'number' && Number.isFinite(r.remaining) && r.remaining >= 0 && r.remaining <= 100;
  }
  function payload(r) {
    return validReading(r) ? {provider:r.provider, window:r.window, remaining:r.remaining, resetsAt:null} : null;
  }
  function validPort(port) { return Number.isInteger(port) && port >= 1024 && port <= 65535; }
  function shouldSend(last, next, now) {
    return !last || (now - last.at >= 1000 && (last.remaining !== next.remaining || now - last.at >= 60000));
  }
  const api = {identify,sameTarget,validReading,payload,validPort,shouldSend};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WebQuotaLive = api;
})(globalThis);
