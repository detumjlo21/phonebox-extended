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
  let now=100000, handler, update, close, allowBegin=true, responseOk=true;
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
    tabs:{get:async id=>({id,active:true,url:observer.url}),sendMessage:async (id,m)=>{sent.push([id,m]);return {ok:allowBegin};},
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
  return {send,start,reading,popup,observer,posts,sent,entries,update,close,advance:ms=>now+=ms,denyBegin:()=>allowBegin=false,denyPost:()=>responseOk=false};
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
  tick();
  await new Promise(res=>setImmediate(res));
  assert.equal(messages[1].type,'pb-live-end');
  assert.equal(stopped,true);
  assert.equal(messages.length,2);
});
