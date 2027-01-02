const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseUsage, providerOf } = require('./parser.js');

test('only exact HTTPS provider origins', () => {
  assert.equal(providerOf('https://chatgpt.com/#settings/usage'), 'chatgptweb');
  assert.equal(providerOf('https://gemini.google.com/app'), 'geminiweb');
  assert.equal(providerOf('https://chatgpt.com.evil.invalid/'), null);
  assert.equal(providerOf('http://gemini.google.com/'), null);
  assert.equal(providerOf('https://example.com/chatgpt.com'), null);
});
test('explicit remaining and used, English and Vietnamese, convert exactly once', () => {
  assert.deepEqual(parseUsage('5-hour usage limit\n78% left'), {window:'five-hour',remaining:78});
  assert.deepEqual(parseUsage('Weekly usage limit: 28% used'), {window:'weekly',remaining:72});
  assert.deepEqual(parseUsage('Hạn mức 5 giờ — Còn lại 64,5%'), {window:'five-hour',remaining:64.5});
  assert.deepEqual(parseUsage('Hằng tuần đã sử dụng 20%'), {window:'weekly',remaining:80});
  assert.deepEqual(parseUsage('Daily 100% used'), {window:'daily',remaining:0});
  assert.deepEqual(parseUsage('Pro remaining: 100%'), {window:'pro',remaining:100});
});
test('never infer from ambiguous or invalid selections', () => {
  for (const s of ['73%', 'Usage 73%', '5-hour limit 65 messages', 'Weekly 20% used / 80% left',
    '5-hour and weekly 40% left', '101% left', '-1% left', 'Remaining -2%', '1100% left', 'Task cost 52%', 'a'.repeat(1001)])
    assert.equal(parseUsage(s), null, s.slice(0,80));
});

test('extension grants persistent provider access only as an explicit optional permission', () => {
  const manifest = require('./manifest.json');
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab','alarms','scripting','storage']);
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1/*']);
  assert.deepEqual(manifest.optional_host_permissions, ['https://chatgpt.com/*','https://gemini.google.com/*']);
  assert.deepEqual(manifest.background, {service_worker:'background.js'});
  assert.equal(manifest.content_scripts, undefined);
});
