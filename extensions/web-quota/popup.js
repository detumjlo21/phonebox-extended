'use strict';
const $ = id => document.getElementById(id);
let tabId = null, provider = null, busy = false, candidate = null;
const statusName={ok:'Đang cập nhật',waiting:'Đang mở tab nền',loading:'Đang chờ trang / thử lại',
  'needs-page':'Tạm dừng: không tìm thấy vùng Usage',permission:'Tạm dừng: mất quyền trang web',
  'agent-offline':'Đang chờ PhoneBox', 'agent-rejected':'Tạm dừng: PhoneBox từ chối'};
const providerName = {chatgptweb:'ChatGPT Web', geminiweb:'Gemini Web'};
const windowName={'five-hour':'5 giờ',weekly:'Hằng tuần',daily:'Hằng ngày',general:'Chung',pro:'Pro',thinking:'Thinking',fast:'Fast','deep-research':'Deep Research'};
function message(text, error = false) {
  $('result').textContent = text;
  $('result').classList.toggle('error', error);
}
function localResetInput(ts) {
  if (!Number.isSafeInteger(ts) || ts<=Date.now()) return '';
  const d=new Date(ts);
  return new Date(ts-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function resetCountdown(ts) {
  if (!Number.isSafeInteger(ts) || ts<=Date.now()) return '';
  const minutes=Math.ceil((ts-Date.now())/60000);
  const days=Math.floor(minutes/1440), hours=Math.floor(minutes%1440/60), mins=minutes%60;
  return ' · Reset ≈ '+[days?days+'n':'',hours?hours+'g':'',mins||!days&&!hours?mins+'p':''].filter(Boolean).join(' ');
}
function validInput() {
  const v = $('remaining').value.trim(), p = Number($('port').value);
  return !!provider && !busy && $('confirmed').checked && v !== '' && Number.isFinite(Number(v)) &&
    Number(v) >= 0 && Number(v) <= 100 && Number.isInteger(p) && p >= 1024 && p <= 65535;
}
function refresh() {
  $('sync').disabled = !validInput();
  $('read').disabled = !provider || busy;
  $('startLive').disabled = !validInput() || !candidate?.token || $('reset').value !== (candidate?.resetInput??'') ||
    candidate.reading.window !== $('window').value || candidate.reading.remaining !== Number($('remaining').value);
  $('startBackground').disabled = $('startLive').disabled || !candidate?.canBackground;
}
async function refreshLive() {
  try {
    const r = await chrome.runtime.sendMessage({type:'pb-live-list'});
    const items = r?.ok ? r.items : [];

    const allowed = await Promise.all(Object.values(WebQuotaBackground.origins).map(o=>chrome.permissions.contains({origins:[o]})));
    $('liveList').textContent = '';
    $('stopLive').disabled = !items.length && !allowed.some(Boolean);
    if (!items.length) $('liveList').textContent = 'Chưa theo dõi hạn mức nào.';
    for (const item of items) {
      const line = document.createElement('div');
      line.textContent = providerName[item.provider]+' · '+item.window+' · '+item.remaining+'% còn lại'+resetCountdown(item.resetsAt)+' · '+new Date(item.lastSent).toLocaleTimeString('vi-VN')+' · '+
        (item.mode==='background'?'Nền: '+(statusName[item.status]||item.status):'Trực tiếp');
      $('liveList').append(line);
    }
  } catch (_) { $('liveList').textContent = 'Không đọc được trạng thái theo dõi.'; }
}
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
  await refreshLive();
})();
$('read').addEventListener('click', async () => {
  if (!provider || tabId == null) return;
  candidate = null; busy = true; changed();
  try {
    // The click grants activeTab. Keep the selected label and its DOM reference
    // inside the isolated tab script; only numeric result and random ID return.
    await chrome.scripting.executeScript({target:{tabId},files:['parser.js','live-core.js','background-core.js','monitor.js']});
    const data = await chrome.tabs.sendMessage(tabId,{type:'pb-live-preview'});
    const parsed = data?.ok ? data.reading : null;
    if (!parsed) {
      $('remaining').value = '';
      message('Không nhận diện được một phần trăm rõ ràng. Chọn đúng một hạn mức, hoặc nhập số còn lại thực tế bằng tay.', true);
      return;
    }
    $('remaining').value = parsed.remaining;
    $('window').value = parsed.window;
    $('reset').value = localResetInput(parsed.resetsAt);
    candidate = data.token ? {...data,resetInput:$('reset').value} : null;
    message(candidate
      ? (candidate.canBackground?'Đã nhận diện '+windowName[parsed.window]+' · '+parsed.remaining+'% còn lại. Tích xác nhận rồi chọn Chạy ngầm hoặc Theo dõi trực tiếp.':'Đã nhận diện '+windowName[parsed.window]+' · '+parsed.remaining+'% còn lại. Dùng theo dõi trực tiếp; URL hoặc vị trí không thể mở lại an toàn để chạy ngầm.')
      : 'Đọc được số liệu, nhưng vùng chọn quá rộng hoặc không có nhãn ổn định. Có thể đồng bộ một lần.');
  } catch (_) { message('Không thể đọc vùng đã chọn. Mở lại trang Usage rồi thử lại.', true); }
  finally { busy = false; changed(); }
});
async function startMode(background) {
  if ($(background?'startBackground':'startLive').disabled || !candidate) return;
  busy = true; refresh();
  try {
    if (background) {
      // Optional host permission requested only from this explicit button click.
      const allowed = await chrome.permissions.request({origins:[WebQuotaBackground.origins[provider]]});
      if (!allowed) {message('Bạn chưa cấp quyền chạy nền. Vẫn có thể theo dõi trực tiếp.',true);return;}
    }
    const port = Number($('port').value);
    const r = await chrome.runtime.sendMessage({type:background?'pb-live-background':'pb-live-start',tabId,provider,
      window:candidate.reading.window,remaining:candidate.reading.remaining,token:candidate.token,port});
    if (r?.ok) {
      await chrome.storage.local.set({port});
      message(background?'Đã bật chạy ngầm. Tab nền riêng sẽ được làm mới khoảng mỗi 5 giây. Theo dõi trạng thái bên dưới.':'Đã bật theo dõi trực tiếp. Giữ vùng hạn mức trên tab Usage mở.');
      candidate = null;
      $('confirmed').checked = false;
    } else if (r?.conflict) message('Hạn mức này đang được theo dõi ở tab khác. Dừng theo dõi cũ trước.',true);
    else if (r?.permission) message('Chưa có quyền hoặc URL này không thể khôi phục an toàn. Mở trang Usage trực tiếp.',true);
    else if (r?.changed) { candidate = null; message('Số liệu hoặc vùng chọn đã thay đổi. Đọc và xác nhận lại.',true); }
    else message('Không thể bắt đầu. Kiểm tra ID, nguồn Web, cổng và vùng chọn rồi đọc lại.',true);
  } catch (_) { message('Không kết nối được tiện ích hoặc PhoneBox.',true); }
  finally { busy = false; refresh(); await refreshLive(); }
}
$('startLive').addEventListener('click',()=>void startMode(false));
$('startBackground').addEventListener('click',()=>void startMode(true));
$('stopLive').addEventListener('click',async()=>{
  try {
    const r = await chrome.runtime.sendMessage({type:'pb-live-stop-all'});
    if (r?.ok) message('Đã dừng theo dõi. Số liệu cuối hết hạn sau 15 phút nếu không đồng bộ lại.');
    else message('Không dừng được theo dõi.',true);
  } catch (_) { message('Không dừng được theo dõi.',true); }
  await refreshLive();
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
        : response.status === 404 ? 'Chưa có tính năng này. Cập nhật PhoneBox Extended lên 0.14.3.'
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

setInterval(()=>{if(!busy)void refreshLive()},3000);
