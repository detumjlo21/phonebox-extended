const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const {webcrypto}=require('node:crypto');
const bg=require('./background-core.js');
const live=require('./live-core.js');
const usage='https://chatgpt.com/#settings/usage';
const token='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const digest='a'.repeat(64);
test('only opted-in HTTPS settings routes and exact structural selectors can be persisted',()=>{
  for(const u of [usage,'https://chatgpt.com/codex/settings/usage','https://chatgpt.com/settings/usage?tab=overview','https://gemini.google.com/app','https://gemini.google.com/u/0/app'])
    assert.equal(bg.usageUrl(u),u);
  for(const u of ['https://chatgpt.com/c/private-thread','https://gemini.google.com/app/chat-id',
    'https://chatgpt.com/?token=secret','https://chatgpt.com/settings/usage?tab=overview&token=secret','https://chatgpt.com/#secret','https://chatgpt.com.evil.invalid/usage',
    'https://user:pass@chatgpt.com/usage','http://chatgpt.com/usage']) assert.equal(bg.usageUrl(u),null,u);
  for(const s of ['#quota','body > div:nth-of-type(1) > span:nth-of-type(2)','#settings > div:nth-of-type(1)'])
    assert.equal(bg.validSelector(s),true);
  for(const s of ['body','*','#quota, body','div','#quota > input','body > div:nth-child(1)']) assert.equal(bg.validSelector(s),false,s);
});

function fixture(shared) {
  let stored=shared?.stored||{}, session={}, nextTab=10, alarm=null, permitted=true, value=70, reset=null, resetPrecision=null, match=true, agentOk=true,
    hold=null, holdRead=false, failRead=false, currentTab=null, log=[], posts=[], now=100000, timerId=0;
  const timers=new Map();
  const listeners={};
  const tabs=new Map([[1,{id:1,url:usage,active:true,pinned:false,status:'complete'}]]);
  const event=name=>({addListener:f=>listeners[name]=f});
  const storage=x=>({get:async k=>k===null?{...x}:{[k]:x[k]},set:async o=>Object.assign(x,o),
    remove:async k=>{delete x[k];}});
  const chrome={storage:{local:storage(stored),session:storage(session)},
    alarms:{get:async()=>alarm,create:async(n,d)=>{alarm={name:n,...d};log.push(['alarm',d.periodInMinutes]);},clear:async()=>{alarm=null;},onAlarm:event('alarm')},
    runtime:{onStartup:event('startup'),onInstalled:event('installed')},
    permissions:{contains:async()=>permitted,remove:async()=>{permitted=false;return true;},onRemoved:event('permission')},
    tabs:{get:async id=>{if(!tabs.has(id))throw Error('missing');return {...tabs.get(id)};},
      create:async opt=>{assert.equal(opt.active,false);assert.equal(opt.pinned,true);assert.equal(opt.url,usage);
        const t={...opt,id:nextTab++,status:'complete'};tabs.set(t.id,t);currentTab=t.id;log.push(['create',t.id]);return {...t};},
      reload:async id=>{assert.notEqual(id,1);assert.ok(tabs.has(id));log.push(['reload',id]);},
      remove:async id=>{assert.notEqual(id,1);tabs.delete(id);log.push(['remove',id]);},
      sendMessage:async(id,msg)=>{
        if(msg.type==='pb-bg-confirm'){assert.equal(id,1);return {ok:true,url:usage,selector:'#quota',digest,resetsAt:reset};}
        assert.equal(msg.type,'pb-bg-read');assert.notEqual(id,1);assert.equal(msg.url,usage);assert.equal(msg.selector,'#quota');assert.equal(msg.digest,digest);
        log.push(['read',id]);
        if (failRead) throw Error('temporary loading failure');
        if(holdRead) return new Promise(resolve=>hold=resolve);
        return match?{ok:true,remaining:value,resetsAt:reset,resetPrecisionMs:resetPrecision}:{ok:false};
      }},
    scripting:{executeScript:async req=>{assert.notEqual(req.target.tabId,1);log.push(['inject',req.target.tabId]);}}};
  const ctx=vm.createContext({URL,TextEncoder,crypto:webcrypto,setTimeout,clearTimeout,console});
  for (const f of ['parser.js','live-core.js','background-core.js','background-scheduler.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname,f),'utf8'),ctx);
  let q=Promise.resolve();
  const serialized=fn=>{const p=q.then(fn);q=p.catch(()=>{});return p;};
  const scheduler=ctx.WebQuotaScheduler.create({chrome,serialized,now:()=>now,sleep:async()=>{},
    schedule:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,at:now+ms});return id;},cancel:id=>timers.delete(id),
    post:async(port,r)=>{assert.equal(port,8765);posts.push(live.payload(r,now));return {ok:agentOk,stop:!agentOk};}});
  const start=()=>serialized(()=>scheduler.start({provider:'chatgptweb',window:'weekly',remaining:70,port:8765,token},tabs.get(1)));
  const until=async pred=>{for(let i=0;i<100;i++){if(await pred())return;await new Promise(res=>setImmediate(res));}throw Error('timed out');};
  const settled=async n=>{await until(()=>posts.length>=n);await until(async()=>{const x=await scheduler.list();return x[0]?.status==='ok';});await new Promise(res=>setImmediate(res));await q;};
  return {stored,session,tabs,posts,log,listeners,scheduler,start,until,settled,serialized,alarm:()=>alarm,
    next:v=>{value=v;now+=5000;},setValue:v=>{value=v;},
    advance:async ms=>{now+=ms;for(const [id,t] of [...timers]) if(t.at<=now){timers.delete(id);t.fn();}
      await new Promise(res=>setImmediate(res));await q;},
    timerDelays:()=>[...timers.values()].map(t=>t.at-now),failRead:()=>failRead=true,recover:()=>failRead=false,setReset:(v,precision)=>{reset=v;resetPrecision=precision;},noMatch:()=>match=false,deny:()=>permitted=false,denyAgent:()=>agentOk=false,
    close:()=>tabs.delete(currentTab),navigate:()=>{tabs.get(currentTab).url='https://chatgpt.com/c/private-thread';},
    hold:()=>holdRead=true,held:()=>!!hold,resolve:()=>hold?.({ok:true,remaining:10})};
}
test('background refreshes automatically every five seconds with a one-minute recovery alarm',async()=>{
  const f=fixture();
  assert.equal((await f.start()).ok,true);
  await f.settled(2);
  assert.equal(f.alarm().periodInMinutes,1);
  assert.equal(f.log.filter(x=>x[0]==='create').length,1);
  assert.deepEqual(f.timerDelays(),[5000]);
  f.setValue(62);
  await f.advance(4999);
  assert.equal(f.posts.at(-1).remaining,70);
  assert.equal(f.log.filter(x=>x[0]==='reload').length,0);
  await f.advance(1);
  await f.settled(3);
  assert.equal(f.posts.at(-1).remaining,62);
  assert.equal(f.log.filter(x=>x[0]==='reload').length,1);
  assert.equal(f.log.filter(x=>x[0]==='create').length,1);
  assert.deepEqual(Object.keys(f.posts.at(-1)),['provider','window','remaining','resetsAt']);
  f.close();f.next(58);
  await f.scheduler.cycle();
  assert.equal(f.log.filter(x=>x[0]==='create').length,2);
  assert.equal(f.posts.at(-1).remaining,58);
});
test('persistent config resumes after browser restart without reusing a user tab',async()=>{
  const f=fixture();
  await f.start();await f.settled(2);
  const reopened=fixture({stored:f.stored}); reopened.next(55);
  reopened.listeners.startup();
  await reopened.settled(1);
  assert.equal(reopened.posts[0].remaining,55);
  assert.equal(reopened.log.filter(x=>x[0]==='create').length,1);
  assert.equal(reopened.tabs.get(1).active,true);
  const saved=Object.values(reopened.stored).find(x=>x.provider);
  assert.equal(saved.digest,digest);
  assert.equal(saved.signature,undefined);
});
test('missing label or changed route pauses, and revoked permission sends no new quota',async()=>{
  const f=fixture();await f.start();await f.settled(2);f.noMatch();f.next(68);
  await f.scheduler.cycle();
  assert.equal((await f.scheduler.list())[0].status,'needs-page');
  assert.equal((await f.scheduler.list())[0].paused,true);
  assert.equal(f.posts.length,2);
  const n=fixture();await n.start();await n.settled(2);n.navigate();n.next(68);
  await n.scheduler.cycle();
  assert.equal((await n.scheduler.list())[0].status,'needs-page');
  assert.equal(n.log.filter(x=>x[0]==='reload').length,0);
  const p=fixture();await p.start();await p.settled(2);p.deny();p.next(68);
  await p.scheduler.cycle();
  assert.equal((await p.scheduler.list())[0].status,'permission');
  assert.equal(p.posts.length,2);
});
test('stop clears the alarm and owned tab and discards an in-flight reading',async()=>{
  const f=fixture();await f.start();await f.settled(2);
  f.next(68);f.hold();const run=f.scheduler.cycle();await f.until(f.held);
  await f.serialized(()=>f.scheduler.stopAll());
  f.resolve();await run;
  assert.equal((await f.scheduler.list()).length,0);
  assert.equal(f.alarm(),null);
  assert.deepEqual(f.timerDelays(),[]);
  await f.advance(60000);
  assert.equal(f.posts.length,2);
  assert.equal(f.tabs.has(1),true);
  assert.equal(f.log.filter(x=>x[0]==='remove').length,1);
});
test('background requires site permission and stops on agent rejection',async()=>{
  const f=fixture();f.deny();
  assert.equal((await f.start()).permission,true);
  assert.equal(f.posts.length,0);
  const a=fixture();await a.start();await a.settled(2);a.denyAgent();a.next(68);
  await a.scheduler.cycle();
  assert.equal((await a.scheduler.list())[0].status,'agent-rejected');
  assert.equal((await a.scheduler.list())[0].paused,true);
});

test('background sends and persists reset, stabilizes rounded countdown and supports an old config',async()=>{
  const f=fixture();
  await f.start();await f.settled(2); // pre-upgrade config, no reset
  assert.equal(f.posts.at(-1).resetsAt,null);
  f.setReset(100000+3600000,60000);f.next(69);
  await f.scheduler.cycle();
  assert.equal(f.posts.at(-1).resetsAt,3700000);
  f.next(68);f.setReset(3705000,60000);
  await f.scheduler.cycle();
  assert.equal(f.posts.at(-1).resetsAt,3700000);
  assert.equal((await f.scheduler.list())[0].resetsAt,3700000);
  f.setReset(7300000,60000);f.next(67);
  await f.scheduler.cycle();
  assert.equal(f.posts.at(-1).resetsAt,7300000);
  f.setReset(null,null);f.next(66);
  await f.scheduler.cycle();
  assert.equal(f.posts.at(-1).resetsAt,null);
});

test('alarms or timers never overlap a slow load and resume five-second refreshes',async()=>{
  const f=fixture();await f.start();await f.settled(2);
  f.hold();f.next(62);
  const pending=f.scheduler.cycle();await f.until(f.held);
  const reads=f.log.filter(x=>x[0]==='read').length;
  await f.advance(10000);
  f.listeners.alarm({name:'pb-web-quota-background'});
  await f.scheduler.cycle();
  assert.equal(f.log.filter(x=>x[0]==='read').length,reads);
  f.resolve();await pending;
  assert.equal(f.posts.at(-1).remaining,10);
  assert.deepEqual(f.timerDelays(),[1000]);
});

test('temporary load failure backs off 30 seconds without losing the saved target',async()=>{
  const f=fixture();await f.start();await f.settled(2);
  f.failRead();f.next(62);await f.scheduler.cycle();
  assert.equal((await f.scheduler.list())[0].status,'loading');
  const count=f.log.filter(x=>x[0]==='reload').length;
  f.recover();
  for(let i=0;i<5;i++){f.next(62);await f.scheduler.cycle();}
  assert.equal(f.log.filter(x=>x[0]==='reload').length,count);
  f.next(62);await f.scheduler.cycle();
  assert.equal(f.posts.at(-1).remaining,62);
  assert.equal((await f.scheduler.list())[0].status,'ok');
});
