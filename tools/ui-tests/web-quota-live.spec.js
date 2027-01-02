const {test, expect} = require('@playwright/test');
const path = require('path');
const extension = path.join(__dirname,'../../extensions/web-quota');

test('live quota follows only the confirmed DOM label, never unrelated text', async ({page})=>{
  // Entirely synthetic provider tab. The request is fulfilled locally; no actual account or provider network access.
  await page.route('https://chatgpt.com/phonebox-fixture',r=>r.fulfill({
    status:200, contentType:'text/html; charset=utf-8',
    body:'<main><div id="quota">Weekly usage: 70% left</div><div id="unrelated">Daily usage: 99% left</div></main>'
  }));
  await page.goto('https://chatgpt.com/phonebox-fixture');
  await page.evaluate(()=>{
    window.received=[];
    window.chrome = window.chrome || {};
    window.chrome.runtime={id:'fixture',onMessage:{addListener:f=>window.listen=f},
      sendMessage:async msg=>{window.received.push(msg);return {ok:true};}};
  });
  for(const f of ['parser.js','live-core.js','monitor.js']) await page.addScriptTag({path:path.join(extension,f)});
  const preview=await page.evaluate(()=>{
    const r=document.createRange();r.selectNodeContents(document.querySelector('#quota'));
    const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
    return new Promise(res=>window.listen({type:'pb-live-preview'},{id:'fixture'},res));
  });
  expect(preview.ok).toBe(true);
  expect(preview.token).toBeTruthy();
  const started=await page.evaluate(x=>new Promise(res=>window.listen({
    type:'pb-live-begin',token:x.token,provider:'chatgptweb',window:x.reading.window,remaining:x.reading.remaining
  },{id:'fixture'},res)),preview);
  expect(started.ok).toBe(true);
  await page.waitForTimeout(1100);
  await page.locator('#unrelated').evaluate(el=>el.textContent='Daily usage: 1% left');
  await page.waitForTimeout(300);
  expect(await page.evaluate(()=>window.received.length)).toBe(0);
  await page.locator('#quota').evaluate(el=>el.textContent='Weekly usage: 62% left');
  await expect.poll(()=>page.evaluate(()=>window.received.filter(x=>x.type==='pb-live-reading').map(x=>x.remaining))).toEqual([62]);
  await page.locator('#quota').evaluate(el=>el.textContent='Daily usage: 92% left');
  await expect.poll(()=>page.evaluate(()=>window.received.some(x=>x.type==='pb-live-end')),{timeout:15000}).toBe(true);
  expect(await page.evaluate(()=>window.received.filter(x=>x.type==='pb-live-reading').length)).toBe(1);
});

test('quota event refreshes the phone widget without waiting for the 30-second poll', async ({page})=>{
  await page.setViewportSize({width:780,height:360});
  await page.goto('/panel/style.css');
  await page.evaluate(()=>{
    localStorage.clear();
    localStorage.setItem('pb-demo-config',JSON.stringify({night:{enabled:false},rules:[],shortcuts:[],display:{idleReturnSec:0},
      pages:[{id:'q',title:'Web quota',widgets:[{id:'q1',type:'quotas',x:0,y:0,w:12,h:6,
        options:{providers:['chatgptweb'],showRemaining:true,rotate:false,pageSize:0}}]}]}));
  });
  await page.goto('/panel/');
  await expect(page.locator('.w-quotas')).toHaveCount(1);
  await page.evaluate(async()=>{
    // The web demo serves the agent API through an in-page fetch wrapper, not HTTP.
    // Wrap that function, as the other quota integration tests do.
    const demoFetch=window.fetch;
    window.quotaUsed=30;
    window.quotaReset=Date.now()+3*60*60*1000;
    window.quotaRequests=0;
    window.fetch=(url,opts)=>{
      if (String(url).endsWith('/api/quotas?panel=1')) {
        window.quotaRequests++;
        return Promise.resolve(Response.json({providers:[{id:'chatgptweb',name:'ChatGPT Web',
          plan:'Web snapshot',updatedAt:Date.now(),source:'web-usage',
          limits:[{label:'Weekly',percent:window.quotaUsed,resetsAt:window.quotaReset,severity:'normal'}]}]}));
      }
      return demoFetch(url,opts);
    };
    const {loadQuotas}=await import('/panel/main.js');
    await loadQuotas();
  });
  const pct=page.locator('.w-quotas .q-pct');
  await expect(pct).toHaveText('70%');
  const reset=page.locator('.w-quotas .q-reset');
  await expect(reset).not.toBeEmpty();
  const firstReset=await reset.innerText();
  const before=await page.evaluate(()=>window.quotaRequests);
  expect(before).toBeGreaterThanOrEqual(1);
  await page.evaluate(async()=>{
    window.quotaUsed=38;
    window.quotaReset=Date.now()+2*60*60*1000;
    const {handleEvent}=await import('/panel/main.js');
    handleEvent({kind:'quotas'});
  });
  await expect(pct).toHaveText('62%',{timeout:5000});
  await expect(reset).not.toHaveText(firstReset);
  expect(await page.evaluate(()=>window.quotaRequests)).toBeGreaterThan(before);
});

test('background restores only the confirmed label after a fresh provider page load', async ({page})=>{
  let remaining=82, minutes=40;
  const url='https://chatgpt.com/settings/usage?tab=overview';
  const now=1800000000000;
  await page.clock.setFixedTime(now);
  // Pure local fixture: the synthetic Usage page can be reopened and changes its displayed value.
  await page.route('https://chatgpt.com/**',r=>r.fulfill({status:200,contentType:'text/html; charset=utf-8',
    body:`<main><div id="quota"><h3>Giới hạn trong 5 giờ</h3><div>Đặt lại sau 3 giờ, ${minutes} phút</div><span id="quota-value">Còn lại ${remaining}%</span></div><div id="other"><h3>Giới hạn hằng tuần</h3><div>Đặt lại sau 6 ngày, 9 giờ</div><span>Còn lại 74%</span></div></main>`}));
  const inject=async()=>{
    await page.evaluate(()=>{
      window.chrome=window.chrome||{};
      window.chrome.runtime={id:'fixture',onMessage:{addListener:f=>window.listen=f},sendMessage:async()=>({ok:true})};
    });
    for (const f of ['parser.js','live-core.js','background-core.js','monitor.js'])
      await page.addScriptTag({path:path.join(extension,f)});
  };
  await page.goto(url); await inject();
  const preview=await page.evaluate(()=>{
    const range=document.createRange();range.selectNodeContents(document.querySelector('#quota-value'));
    const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
    return new Promise(res=>window.listen({type:'pb-live-preview'},{id:'fixture'},res));
  });
  expect(preview.canBackground).toBe(true);
  expect(preview.reading).toEqual({window:'five-hour',remaining:82,resetsAt:now+220*60000});
  const target=await page.evaluate(p=>new Promise(res=>window.listen({type:'pb-bg-confirm',token:p.token,
    provider:'chatgptweb',window:p.reading.window,remaining:p.reading.remaining},{id:'fixture'},res)),preview);
  expect(target.ok).toBe(true);
  expect(target.selector).toBe('#quota');
  expect(target.digest).toMatch(/^[0-9a-f]{64}$/);
  expect(target.signature).toBeUndefined();
  expect(target.resetsAt).toBe(now+220*60000);
  remaining=81; minutes=39;
  await page.clock.setFixedTime(now+60000);
  await page.reload();await inject();
  const read=()=>page.evaluate(x=>new Promise(res=>window.listen({...x,type:'pb-bg-read',
    provider:'chatgptweb',window:'five-hour',remaining:82,port:8765},{id:'fixture'},res)),target);
  expect(await read()).toEqual({ok:true,remaining:81,resetsAt:now+220*60000,resetPrecisionMs:60000});
  // Wrong context at the exact selector must not be replaced with the other matching label.
  await page.locator('#quota').evaluate(el=>el.textContent='Giới hạn hằng tuần — Còn lại 88%');
  expect(await read()).toEqual({ok:false});
});

