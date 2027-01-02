'use strict';
const $ = id => document.getElementById(id);
let tabId = null, provider = null, busy = false;
const providerName = {chatgptweb:'ChatGPT Web', geminiweb:'Gemini Web'};
function message(text, error = false) {
  $('result').textContent = text;
  $('result').classList.toggle('error', error);
}
function validInput() {
  const v = $('remaining').value.trim(), p = Number($('port').value);
  return !!provider && !busy && $('confirmed').checked && v !== '' && Number.isFinite(Number(v)) &&
    Number(v) >= 0 && Number(v) <= 100 && Number.isInteger(p) && p >= 1024 && p <= 65535;
}
function refresh() { $('sync').disabled = !validInput(); $('read').disabled = !provider || busy; }
function changed() { $('confirmed').checked = false; refresh(); }
for (const id of ['window','remaining','reset','port']) $(id).addEventListener('input', changed);
$('confirmed').addEventListener('change', refresh);
$('eid').value = chrome.runtime.id;
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(chrome.runtime.id); message('Đã sao chép ID. Dán vào mục AI quotas trong PhoneBox.'); }
  catch (_) { $('eid').select(); message('Hãy nhấn Ctrl+C để sao chép ID.'); }
});
(async () => {
  try {
    const saved = await chrome.storage.local.get('port');
    if (Number.isInteger(saved.port) && saved.port >= 1024 && saved.port <= 65535) $('port').value = saved.port;
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    provider = WebQuotaParser.providerOf(tab?.url);
    tabId = tab?.id;
    $('tabStatus').textContent = provider ? providerName[provider] + ' · Sẵn sàng' : 'Mở chatgpt.com hoặc gemini.google.com, vào mục Usage.';
  } catch (_) { $('tabStatus').textContent = 'Không đọc được tab hiện tại.'; }
  refresh();
})();
$('read').addEventListener('click', async () => {
  if (!provider || tabId == null) return;
  busy = true; changed();
  try {
    // The user's click granted activeTab; only the selected text is read, never full DOM or account storage.
    const [answer] = await chrome.scripting.executeScript({target:{tabId},func:() => {
      const selected = String(window.getSelection()?.toString() || '');
      return {origin:location.origin, selected:selected.length <= 1000 ? selected : ''};
    }});
    const data = answer?.result;
    if (!data || WebQuotaParser.providerOf(data.origin) !== provider) throw Error('wrong origin');
    const parsed = WebQuotaParser.parseUsage(data.selected);
    if (!parsed) {
      $('remaining').value = '';
      message('Không nhận diện được một phần trăm rõ ràng. Chọn đúng một hạn mức, hoặc nhập số còn lại thực tế bằng tay.', true);
      return;
    }
    $('remaining').value = parsed.remaining;
    $('window').value = parsed.window;
    $('reset').value = '';
    message('Đọc được số liệu. Kiểm tra loại hạn mức, phần trăm và thời điểm reset trước khi đồng bộ.');
  } catch (_) { message('Không thể đọc vùng đã chọn. Mở lại trang Usage rồi thử lại.', true); }
  finally { busy = false; changed(); }
});
$('sync').addEventListener('click', async () => {
  if (!validInput()) return;
  busy = true; refresh();
  try {
    const [current] = await chrome.tabs.query({active:true,currentWindow:true});
    if (current?.id !== tabId || WebQuotaParser.providerOf(current?.url) !== provider) {
      message('Tab đã thay đổi. Mở lại tiện ích trên trang Usage.', true); return;
    }
    const port = Number($('port').value);
    const reset = $('reset').value ? new Date($('reset').value).getTime() : null;
    if (reset !== null && (!Number.isFinite(reset) || reset <= Date.now() || reset > Date.now()+31*86400000)) {
      message('Thời điểm reset phải ở tương lai và không quá 31 ngày.', true); return;
    }
    const body = {provider, window:$('window').value, remaining:Number($('remaining').value), resetsAt:reset};
    // This is the one and only data transfer; never send raw selected text, URLs or credentials.
    const response = await fetch('http://127.0.0.1:' + port + '/api/web-quota/submit', {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
      credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)
    });
    if (!response.ok) {
      message(response.status === 403 ? 'Chưa được cấp quyền. Dán ID tiện ích vào AI quotas, bật nguồn Web và lưu.'
        : response.status === 404 ? 'Chưa có tính năng này. Cập nhật PhoneBox Extended lên 0.14.1.'
        : 'PhoneBox từ chối số liệu. Kiểm tra nguồn, phần trăm và thời điểm reset.', true); return;
    }
    const result = await response.json();
    if (result.ok !== true) throw Error('invalid response');
    await chrome.storage.local.set({port});
    message('Đã đồng bộ ' + body.remaining + '% còn lại. Kiểm tra widget AI quotas trên điện thoại.');
    $('confirmed').checked = false;
  } catch (_) { message('Không kết nối được PhoneBox ở PC. Kiểm tra agent đang chạy và cổng đã nhập.', true); }
  finally { busy = false; refresh(); }
});
