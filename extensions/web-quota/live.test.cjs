const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const live = require('./live-core.js');

test('a confirmed live target permits only changes to its one percentage',()=>{
  const anchor = live.identify('5-hour limit: 70% left');
  assert.equal(live.sameTarget(anchor,'5-hour limit: 65% left').remaining,65);
  assert.equal(live.sameTarget(anchor,'5-hour limit: 64,5% left').remaining,64.5);
  for (const s of ['Weekly limit: 65% left','5-hour limit: 65% used','5-hour limit: 65% left 100% used',
    '5-hour limit: 65% left in another account','65%','5-hour limit: -1% left','5-hour limit: 101% left']) {
    assert.equal(live.sameTarget(anchor,s),null,s);
  }
  assert.equal(live.identify('x'.repeat(351)),null);
});
test('changed values sync immediately after the one-second guard, unchanged readings after a minute',()=>{
  const last={remaining:70,at:1000};
  assert.equal(live.shouldSend(last,{remaining:69},1999),false);
  assert.equal(live.shouldSend(last,{remaining:69},2000),true);
  assert.equal(live.shouldSend(last,{remaining:70},60999),false);
  assert.equal(live.shouldSend(last,{remaining:70},61000),true);
  assert.deepEqual(live.payload({provider:'chatgptweb',window:'weekly',remaining:72,raw:'ignored',url:'ignored'}),
    {provider:'chatgptweb',window:'weekly',remaining:72,resetsAt:null});
  assert.equal(live.payload({provider:'geminiweb',window:'weekly',remaining:101}),null);
});

function worker() {
  let now=100000, handler, update, close, allowBegin=true, responseOk=true, confirmedReset=null;
  const entries={}, posts=[], sent=[];
  const id='abcdefghijklmnopabcdefghijklmnop';
  const popup={id,url:'chrome-extension://'+id+'/popup.html'};
  const observer={id,frameId:0,tab:{id:4},url:'https://chatgpt.com/#settings/usage'};
  const local={};
  const noopEvent={addListener(){}};
  const chrome={runtime:{id,getURL:p=>'chrome-extension://'+id+'/'+p,onMessage:{addListener:f=>handler=f},onStartup:noopEvent,onInstalled:noopEvent},
    alarms:{onAlarm:noopEvent,get:async()=>null,create:async()=>{},clear:async()=>{}},
    permissions:{contains:async()=>false,remove:async()=>true,onRemoved:noopEvent},
    storage:{local:{get:async k=>k===null?{...local}:{[k]:local[k]},set:async o=>Object.assign(local,o),remove:async k=>{delete local[k];}},
      session:{get:async k=>k===null?{...entries}:{[k]:entries[k]},
      set:async x=>Object.assign(entries,x),remove:async k=>{delete entries[k];}}},
    tabs:{get:async id=>({id,active:true,url:observer.url}),sendMessage:async (id,m)=>{sent.push([id,m]);return {ok:allowBegin,resetsAt:confirmedReset};},
      onUpdated:{addListener:f=>update=f},onRemoved:{addListener:f=>close=f}}};
  const ctx=vm.createContext({chrome,URL,AbortSignal,Date:class extends Date{static now(){return now;}},
    fetch:async(url,opts)=>{posts.push({url,data:JSON.parse(opts.body),credentials:opts.credentials,redirect:opts.redirect});
      return {ok:responseOk,status:responseOk?200:403,json:async()=>({ok:true})};}});
  ctx.importScripts=(...files)=>{for(const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname,f),'utf8'),ctx);};
  vm.runInContext(fs.readFileSync(path.join(__dirname,'background.js'),'utf8'),ctx);
  const send=(msg,sender=popup)=>new Promise(resolve=>handler(msg,sender,resolve));
  const token='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const start={type:'pb-live-start',provider:'chatgptweb',window:'weekly',remaining:70,tabId:4,port:8765,token};
  const reading={type:'pb-live-reading',provider:start.provider,window:start.window,token,remaining:65};
  return {send,start,reading,popup,observer,posts,sent,entries,update,close,advance:ms=>now+=ms,denyBegin:()=>allowBegin=false,denyPost:()=>responseOk=false,setReset:v=>confirmedReset=v};
}
test('worker authenticates popup and bound tab, forwards only sanitized data, updates, and stops',async()=>{
  const w=worker();
  assert.equal((await w.send(w.reading,w.observer)).ok,false);
  assert.equal((await w.send(w.start,w.observer)).ok,false);
  assert.equal(w.posts.length,0);
  assert.equal((await w.send(w.start)).ok,true);
  assert.deepEqual(w.posts[0].data,{provider:'chatgptweb',window:'weekly',remaining:70,resetsAt:null});
  assert.equal(w.posts[0].url,'http://127.0.0.1:8765/api/web-quota/submit');
  assert.equal(w.posts[0].credentials,'omit');
  assert.equal(w.posts[0].redirect,'error');
  w.advance(2000);
  assert.equal((await w.send(w.reading,{...w.observer,tab:{id:42}})).ok,false);
  assert.equal((await w.send(w.reading,{...w.observer,url:'https://example.com/'})).ok,false);
  assert.equal(w.posts.length,1);
  assert.equal((await w.send({...w.reading,extra:'never sent'},w.observer)).ok,true);
  assert.equal(w.posts[1].data.remaining,65);
  assert.equal(Object.keys(w.posts[1].data).length,4);
  const current=await w.send({type:'pb-live-list'});
  assert.equal(current.items[0].remaining,65);
  w.update(4,{status:'loading'});
  assert.equal((await w.send({type:'pb-live-list'})).items.length,0);
  assert.equal((await w.send(w.reading,w.observer)).stop,true);
  assert.equal(w.posts.length,2);
});
test('worker rejects a changed selection and stops after revoked permission',async()=>{
  const w=worker();
  w.denyBegin();
  assert.equal((await w.send(w.start)).changed,true);
  assert.equal(w.posts.length,0);
  const second=worker();
  assert.equal((await second.send(second.start)).ok,true);
  second.advance(2000);
  second.denyPost();
  assert.equal((await second.send(second.reading,second.observer)).stop,true);
  assert.equal((await second.send({type:'pb-live-list'})).items.length,0);
});
test('tab monitor sends a changed label and stops before sending changed context',async()=>{
  let clock=100000, receive, tick, observerCallback, stopped=false;
  const messages=[];
  const el={nodeType:1,isConnected:true,innerText:'Weekly usage: 70% left',getClientRects:()=>[{}],closest:()=>null};
  const selection={rangeCount:1,toString:()=>el.innerText,getRangeAt:()=>({commonAncestorContainer:el})};
  const ctx=vm.createContext({URL,location:{href:'https://chatgpt.com/#settings/usage'},document:{body:{},documentElement:{}},
    window:{getSelection:()=>selection,addEventListener(){}},getComputedStyle:()=>({display:'block',visibility:'visible'}),
    crypto:{randomUUID:()=> 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'},
    Date:class extends Date{static now(){return clock;}},
    MutationObserver:class{constructor(cb){observerCallback=cb;}observe(){}disconnect(){stopped=true;}},
    setInterval:fn=>{tick=fn;return 1;},clearInterval(){},setTimeout:fn=>{fn();return 1;},clearTimeout(){},
    chrome:{runtime:{id:'fixture',onMessage:{addListener:f=>receive=f},sendMessage:async msg=>{messages.push(msg);return {ok:true};}}}});
  for(const f of ['parser.js','live-core.js','monitor.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,f),'utf8'),ctx);
  const send=msg=>new Promise(res=>receive(msg,{id:'fixture'},res));
  const p=await send({type:'pb-live-preview'});
  assert.equal(p.ok,true);assert.ok(p.token);
  assert.equal((await send({type:'pb-live-begin',token:p.token,provider:'chatgptweb',window:'weekly',remaining:70})).ok,true);
  clock+=2000;
  el.innerText='Weekly usage: 63% left';
  observerCallback();
  await new Promise(res=>setImmediate(res));
  assert.equal(messages[0].remaining,63);
  clock+=2000;
  el.innerText='Daily usage: 95% left';
  for(let i=0;i<6;i++)tick();
  await new Promise(res=>setImmediate(res));
  assert.equal(messages[1].type,'pb-live-end');
  assert.equal(stopped,true);
  assert.equal(messages.length,2);
});


test('Vietnamese quota row identity ignores only the relative reset countdown',()=>{
  const first=live.identify('Giới hạn trong 5 giờ\nĐặt lại sau 3 giờ, 40 phút\nCòn lại 82%');
  assert.equal(first.window,'five-hour');assert.equal(first.remaining,82);
  const second=live.sameTarget(first,'Giới hạn trong 5 giờ\nĐặt lại sau 3 giờ, 39 phút\nCòn lại 81%');
  assert.equal(second.remaining,81);
  assert.equal(live.identify('Giới hạn hằng tuần\nĐặt lại sau 5 giờ, 24 phút\nCòn lại 74%').window,'weekly');
  assert.equal(live.identify('Weekly limit\nResets in 5 hours and 10 minutes\n83% left').window,'weekly');
  assert.equal(live.sameTarget(first,'Giới hạn hằng tuần\nĐặt lại sau 3 giờ, 39 phút\nCòn lại 81%'),null);
  assert.equal(live.sameTarget(first,'Giới hạn trong 5 giờ\nĐặt lại sau 3 giờ, 39 phút\nĐã dùng 81%'),null);
  assert.equal(live.identify('Giới hạn trong 5 giờ\nCòn lại 82%\nGiới hạn hằng tuần\nCòn lại 74%'),null);
});

test('selecting only Còn lại 82% uses the nearest labelled quota row, not another quota',async()=>{
  let clock=100000,receive,tick,observed,selected,remaining=82,minutes=40,heading='Giới hạn trong 5 giờ';
  const messages=[];
  const element=(text,parentElement)=>({nodeType:1,isConnected:true,get innerText(){return text();},
    parentElement,getClientRects:()=>[{}],closest:()=>null});
  const body=element(()=> 'unrelated page',null);
  const section=element(()=>row.innerText+'\nGiới hạn hằng tuần\nCòn lại 74%',body);
  const row=element(()=>heading+'\nĐặt lại sau 3 giờ, '+minutes+' phút\nCòn lại '+remaining+'%',section);
  const metrics=element(()=> 'Đặt lại sau 3 giờ, '+minutes+' phút\nCòn lại '+remaining+'%',row);
  const leaf=element(()=> 'Còn lại '+remaining+'%',metrics);
  selected=leaf;
  const selection={rangeCount:1,toString:()=>selected.innerText,getRangeAt:()=>({commonAncestorContainer:selected})};
  const ctx=vm.createContext({URL,location:{href:'https://chatgpt.com/#settings/usage'},document:{body,documentElement:{}},
    window:{getSelection:()=>selection,addEventListener(){}},getComputedStyle:()=>({display:'block',visibility:'visible'}),
    crypto:{randomUUID:()=> 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'},
    Date:class extends Date{static now(){return clock;}},
    MutationObserver:class{observe(el){observed=el;}disconnect(){}},
    setInterval:fn=>{tick=fn;return 1;},clearInterval(){},clearTimeout(){},setTimeout,
    chrome:{runtime:{id:'fixture',onMessage:{addListener:f=>receive=f},sendMessage:async msg=>{messages.push(msg);return {ok:true};}}}});
  for(const f of ['parser.js','live-core.js','monitor.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,f),'utf8'),ctx);
  const send=msg=>new Promise(res=>receive(msg,{id:'fixture'},res));
  const preview=await send({type:'pb-live-preview'});
  assert.equal(preview.reading.window,'five-hour');
  assert.equal(preview.reading.remaining,82);
  assert.equal(preview.reading.resetsAt,clock+220*60000);
  assert.ok(preview.token);
  assert.equal((await send({type:'pb-live-begin',token:preview.token,provider:'chatgptweb',window:'five-hour',remaining:82})).ok,true);
  assert.equal(observed,row);
  clock+=2000;minutes=39;remaining=81;tick();await new Promise(res=>setImmediate(res));
  assert.equal(messages[0].type,'pb-live-reading');assert.equal(messages[0].window,'five-hour');assert.equal(messages[0].remaining,81);
  assert.equal(messages[0].resetsAt,preview.reading.resetsAt);
  heading='Giới hạn hằng tuần';clock+=2000;for(let i=0;i<6;i++)tick();await new Promise(res=>setImmediate(res));
  assert.equal(messages[1].type,'pb-live-end');
  selected=section;assert.equal((await send({type:'pb-live-preview'})).ok,false);
});

test('relative reset parses actual Vietnamese and English labels, preserves confirmed identity and rejects ambiguity',()=>{
  const now=1800000000000;
  const five=live.identify('Giới hạn trong 5 giờ\nĐặt lại sau 3 giờ, 40 phút\nCòn lại 82%',now);
  assert.equal(five.resetsAt,now+220*60000);
  assert.equal(five.resetPrecisionMs,60000);
  const weekly=live.identify('Giới hạn hằng tuần\nĐặt lại sau 6 ngày, 9 giờ\nCòn lại 74%',now);
  assert.equal(weekly.resetsAt,now+(6*24+9)*3600000);
  assert.equal(weekly.resetPrecisionMs,3600000);
  const next=live.sameTarget(five,'Giới hạn trong 5 giờ\nĐặt lại sau 3 giờ, 39 phút\nCòn lại 81%',now+60000);
  assert.equal(next.resetsAt,five.resetsAt);
  assert.equal(live.stableReset(five.resetsAt,next,now+60000),five.resetsAt);
  const english=live.identify('Weekly limit: Resets in 2 days and 5 hours. 62% left',now);
  assert.equal(english.resetsAt,now+53*3600000);
  for (const label of ['0 phút','6 giờ','1 giờ, 2.5 phút','1 giờ, 90 phút','1 giờ, 2 giờ','1 giờ, 2 phút 3 ngày','1 giờ Đặt lại sau 2 giờ']) {
    const value=live.relativeReset('Giới hạn trong 5 giờ Đặt lại sau '+label+' Còn lại 60%', 'five-hour',now);
    assert.equal(value.resetsAt,null,label);
  }
  assert.equal(live.identify('5-hour limit: 60% left',now).resetsAt,null);
  assert.equal(live.stableReset(now+60*60000,{resetsAt:now+61*60000,resetPrecisionMs:60000},now),now+60*60000);
  assert.equal(live.stableReset(now+60*60000,{resetsAt:now+4*3600000,resetPrecisionMs:60000},now),now+4*3600000);
  assert.equal(live.stableReset(now-1,{resetsAt:now+3600000,resetPrecisionMs:60000},now),now+3600000);
  assert.equal(live.stableReset(now+3600000,{resetsAt:null},now),null);
  assert.equal(live.payload({provider:'chatgptweb',window:'five-hour',remaining:61,resetsAt:now+3600000},now).resetsAt,now+3600000);
  for(const bad of [-1, now, now+32*86400000, '123',NaN])
    assert.equal(live.payload({provider:'chatgptweb',window:'five-hour',remaining:61,resetsAt:bad},now).resetsAt,null);
});

test('live worker posts confirmed reset and updates it without changing percentage',async()=>{
  const w=worker();
  w.setReset(100000+3600000);
  assert.equal((await w.send({...w.start,resetsAt:123456789})).ok,true);
  assert.equal(w.posts[0].data.resetsAt,3700000);
  w.advance(2000);
  assert.equal((await w.send({...w.reading,remaining:70,resetsAt:7300000},w.observer)).ok,true);
  assert.equal(w.posts[1].data.resetsAt,7300000);
  assert.equal((await w.send({type:'pb-live-list'})).items[0].resetsAt,7300000);
});
test('popup shows auto reset, keeps automatic buttons enabled and rejects a manual override for auto mode',async()=>{
  const now=1800000000000, reset=now+220*60000;
  const fields=new Map();
  const field=id=>{
    if(!fields.has(id))fields.set(id,{_value:'',get value(){return this._value;},set value(v){this._value=String(v);},checked:false,disabled:false,textContent:'',
      events:{},classList:{toggle(){}},addEventListener(name,fn){this.events[name]=fn;},append(node){this.textContent+=node.textContent+'\\n';}});
    return fields.get(id);
  };
  field('port').value='8765';field('window').value='five-hour';
  const preview={ok:true,reading:{window:'five-hour',remaining:82,resetsAt:reset},token:'fixture',canBackground:true};
  const ctx=vm.createContext({URL,Date:class extends Date{static now(){return now;}},setInterval:()=>1,
    document:{getElementById:field,createElement:()=>({textContent:''})},
    chrome:{runtime:{id:'fixture',sendMessage:async msg=>msg.type==='pb-live-list'?{ok:true,items:[{provider:'chatgptweb',window:'five-hour',remaining:82,resetsAt:reset,lastSent:now,mode:'background',status:'ok'}]}:{ok:true}},
      tabs:{query:async()=>[{id:1,url:'https://chatgpt.com/settings/usage?tab=overview'}],sendMessage:async()=>preview},
      scripting:{executeScript:async()=>{}},storage:{local:{get:async()=>({port:8765})}},permissions:{contains:async()=>true}}});
  for (const f of ['parser.js','live-core.js','background-core.js','popup.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,f),'utf8'),ctx);
  await new Promise(res=>setImmediate(res));
  await field('read').events.click();
  assert.equal(field('remaining').value,'82');
  assert.notEqual(field('reset').value,'');
  field('confirmed').checked=true;
  field('confirmed').events.change();
  assert.equal(field('startLive').disabled,false);
  assert.equal(field('startBackground').disabled,false);
  assert.match(field('liveList').textContent,/Reset ≈ 3g 40p/);
  field('reset').value='2027-01-20T12:00';
  field('reset').events.input();
  field('confirmed').checked=true;field('confirmed').events.change();
  assert.equal(field('startBackground').disabled,true);
  assert.equal(field('sync').disabled,false);
});
