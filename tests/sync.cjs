// Run from the project root with Node >=20. No requests leave the process.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const html=fs.readFileSync('index.html','utf8')
const js=html.split('<script>').at(-1).split('</script>')[0].replace('\nboot();','')
const data=new Map(),events={},notices=[]
const env={console,crypto:require('node:crypto').webcrypto,URLSearchParams,navigator:{onLine:false},
 window:{addEventListener:(k,f)=>events[k]=f},document:{addEventListener(){},getElementById(){return {}},documentElement:{setAttribute(){}}},
 location:{reload(){env.reloaded=true}},setInterval(){},setTimeout(){},clearTimeout(){},
 localStorage:{setItem:(k,v)=>data.set(k,v),getItem:k=>data.get(k)??null,removeItem:k=>data.delete(k)},
 notices,assert}
vm.createContext(env)
vm.runInContext(js,env)
vm.runInContext(`
render=()=>{}; showToast=m=>notices.push(m);touchLastSeen=()=>{};
Object.assign(auth,{accessToken:'old',refreshToken:'ref',userId:'a',expiresAt:Date.now()+3600000});
state.loggedIn=true;state.loaded=true;
const response=(status,rows=[])=>({status,ok:status>=200&&status<300,json:async()=>rows,text:async()=>'error'});
const date=todayKey();
`,env)
const run=code=>vm.runInContext('(async()=>{'+code+'})()',env)
async function test(name,code){await run(code); console.log('PASS',name)}
;(async()=>{
await test('401 retries with fresh authorization',`
const seen=[]; fetch=async(url,o)=>{if(url.includes('refresh_token')) return response(200,{access_token:'new',refresh_token:'rotated',user:{id:'a'}}); seen.push(o.headers.Authorization);return response(seen.length===1?401:200)};
await sbFetch('test');assert.equal(seen.join(','),'Bearer old,Bearer new');`)
await test('journal rejected, survives reload and sign out',`
fetch=async()=>response(403);
state.journalDraft={entryDate:date,glad:'test'};await persistJournal();assert.equal(pendingSyncCount(),1);
mergePendingJournal();assert.equal(state.journalEntries[0].glad,'test');
logout();assert.ok(localStorage.getItem('arlilia_jpending_a'));assert.equal(state.journalEntries.length,0);
Object.assign(auth,{userId:'b',accessToken:'b'});assert.equal(pendingSyncCount(),0);
Object.assign(auth,{userId:'a',accessToken:'new'});state.loggedIn=true;state.loaded=true;mergePendingJournal();`)
await test('older response cannot discard a newer draft',`
fetch=async(url,o)=>{queueJournal({entryDate:date,glad:'revised'});return response(200,JSON.parse(o.body))};
await flushOutbox();assert.equal(lsGet(jPendKey(),{})[date].glad,'revised');
fetch=async(url,o)=>response(201,JSON.parse(o.body));await flushOutbox();assert.equal(pendingSyncCount(),0);assert.equal(state.journalEntries[0].glad,'revised');`)
await test('partial outage keeps cached journal',`
fetch=async url=>response(url.includes('journal_entries')?503:200);
await loadAll();assert.equal(state.loadOffline,true);assert.equal(lsGet(cacheKey(),{}).journal[0].glad,'revised');`)
await test('goal retry and successful acknowledgement',`
fetch=async()=>{throw new TypeError('offline')};await saveDayGoal(date,'test',''); assert.equal(pendingSyncCount(),1);
fetch=async()=>response(201);await flushOutbox();assert.equal(pendingSyncCount(),0);assert.equal(state.dayGoals[date].goal,'test');`)
await test('lost acknowledgement, one attempt after retry',`
let row;lsSet(outboxKey(),[{tempId:'local-t',row:{user_id:'a',created_at:new Date().toISOString()}}]);
fetch=async(url,o)=>{row=JSON.parse(o.body);throw new TypeError('offline')};await flushOutbox();assert.ok(row.id);
fetch=async(url,o)=>{if(o.method==='POST'){assert.equal(JSON.parse(o.body).id,row.id);return response(201,[])} return response(200,[row])};
await flushOutbox();assert.equal(pendingSyncCount(),0);assert.equal(state.entries.length,1);`)
await test('failed reset and settings save',`
fetch=async()=>response(403);assert.equal(await saveStartDate(date),false);
await resetAllData();assert.ok(notices.at(-1).includes('не завершён'));assert.equal(state.entries.length,1);`)
await test('sleep note, future date, recovery, dashboard',`
assert.equal(isJournalEntryEmpty({sleepHoursNote:'note'}),false);
state.settings.startDate='2099-01-01';assert.equal(daysSinceStart(),null);
state.authMode='forgot';assert.match(renderLogin(),/do-forgot/);
state.authMode='recovery';assert.match(renderLogin(),/do-recover-password/);
assert.match(renderPracticeHome(),/Записать подход/);assert.match(renderSettings(),/max="/);assert.match(renderProgress(),/Динамика месяца/);`)
await test('different tab changes account',`
lsSet('arlilia_session',{user_id:'b',access_token:'other',refresh_token:'r',expires_at:Date.now()+7200000});syncSessionFromStorage();assert.equal(auth.userId,'a');`)
events.storage({key:'arlilia_session'});assert.equal(env.reloaded,true);assert.equal(vm.runInContext('state.entries.length',env),0)
})().catch(e=>{console.error(e);process.exitCode=1})
