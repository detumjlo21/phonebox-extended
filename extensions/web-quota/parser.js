// Only interpret a single explicitly selected numeric usage limit. Never count prompts or infer a quota.
(function (root) {
  'use strict';
  function normalized(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd').toLowerCase().replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim();
  }
  function providerOf(url) {
    try {
      const origin = new URL(url).origin;
      if (origin === 'https://chatgpt.com') return 'chatgptweb';
      if (origin === 'https://gemini.google.com') return 'geminiweb';
    } catch (_) {}
    return null;
  }
  function parseUsage(value) {
    if (typeof value !== 'string' || value.length > 1000) return null;
    const text = normalized(value);
    if (/(?:^|[^0-9])-\s*\d+(?:[.,]\d+)?\s*%/.test(text)) return null;
    const matches = Array.from(text.matchAll(/(?:^|[^\d.,])(\d{1,3}(?:[.,]\d+)?)\s*%(?!\d)/g));
    if (matches.length !== 1) return null;
    const number = Number(matches[0][1].replace(',', '.'));
    if (!Number.isFinite(number) || number < 0 || number > 100) return null;
    // A number alone or a generic progress bar is ambiguous. Require adjacent used/remaining language.
    const marker = String.raw`(?:left|remaining|available|con lai|da dung|da su dung|used|consumed)`;
    const hit = text.match(new RegExp(String.raw`(?:^|\b)(${marker})\s*[:=-]?\s*(\d{1,3}(?:[.,]\d+)?)\s*%|(?:^|[^\d.,])(\d{1,3}(?:[.,]\d+)?)\s*%\s*(${marker})(?:\b|$)`));
    if (!hit) return null;
    const direction = hit[1] || hit[4];
    const remaining = /^(used|consumed|da dung|da su dung)$/.test(direction) ? 100 - number : number;
    const windows = [];
    if (/\b(?:5\s*-?\s*(?:hour(?:s)?|h|gio))\b/.test(text)) windows.push('five-hour');
    if (/\b(?:weekly|week|hang tuan|tuan)\b/.test(text)) windows.push('weekly');
    if (/\b(?:daily|hang ngay|moi ngay|24\s*-?\s*hour)\b/.test(text)) windows.push('daily');
    if (windows.length > 1) return null;
    const window = windows[0] || (/\bdeep research\b/.test(text) ? 'deep-research'
      : /\bthinking\b/.test(text) ? 'thinking' : /\bpro\b/.test(text) ? 'pro'
      : /\bfast\b/.test(text) ? 'fast' : 'general');
    return { window, remaining: Math.round(remaining * 100) / 100 };
  }
  const api = { providerOf, parseUsage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WebQuotaParser = api;
})(globalThis);
