'use strict';
const PROJECT_URL='https://ofenmlzmksngytbppvgs.supabase.co';
const PUBLIC_KEY='sb_publishable_9aa7VtZa-GvnjvvzjNQTvA__ccMBk8P';
const client=window.supabase?.createClient(PROJECT_URL,PUBLIC_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const CATEGORIES=['Personal & professional answers','Proactive questions','Proactive comments','Personalized comments','Operations & deviations'];
const $=s=>document.querySelector(s), app=$('#app'), account=$('#account');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shuffle=a=>{const b=[...a];for(let i=b.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[b[i],b[j]]=[b[j],b[i]]}return b};
const fmt=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
const validBank=b=>Array.isArray(b)&&b.length>0&&new Set(b.map(x=>x?.id)).size===b.length&&b.every(x=>x&&['number','string'].includes(typeof x.id)&&Number.isInteger(x.c)&&x.c>=0&&x.c<5&&typeof x.q==='string'&&x.q.trim()&&typeof x.a==='string'&&x.a.trim()&&Array.isArray(x.d)&&x.d.length===4&&x.d.every(y=>typeof y==='string'&&y.trim())&&new Set([x.a,...x.d].map(y=>y.trim().toLowerCase())).size===5);
const validAttempt=a=>a&&['number','string'].includes(typeof a.id)&&typeof a.ok==='boolean'&&Number.isFinite(a.seconds)&&a.seconds>=0&&a.seconds<86400;
const validRow=r=>r&&typeof r.id==='string'&&Number.isInteger(r.question_count)&&r.question_count>0&&r.question_count<=20&&Number.isInteger(r.correct_count)&&r.correct_count>=0&&r.correct_count<=r.question_count&&Number.isFinite(r.answer_seconds)&&r.answer_seconds>=0&&r.answer_seconds<86400&&Number.isFinite(Date.parse(r.completed_at))&&(!r.attempts||(Array.isArray(r.attempts)&&[0,r.question_count].includes(r.attempts.length)&&r.attempts.every(validAttempt)));
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const write=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true}catch{$('#message').textContent='Local storage is unavailable. Keep this tab open until results sync.';return false}};
const legacy=read('english-recall-v2',null);
const BASE_ADDED='2026-12-31T16:12:08.000Z',BASE_EDITED='2026-12-31T16:51:16.000Z';
const baseBank=window.TRAINER_BANK.map(q=>({...q,added_at:BASE_ADDED,updated_at:q.revision===2?BASE_EDITED:BASE_ADDED,archived:false}));
let bank=baseBank.slice(),catalog=baseBank.slice(),phraseEvents=[],checkRows=[],pendingEvents=[],pendingChecks=[];
let settings=read('recall-settings',{cats:[0,1,2,3,4],count:15,opts:3,priority:'random'});
if(!Array.isArray(settings.cats)||!settings.cats.every(x=>Number.isInteger(x)&&x>=0&&x<5)||!Number.isInteger(settings.count)||settings.count<15||settings.count>20||![3,4,5].includes(settings.opts)) settings={cats:[0,1,2,3,4],count:15,opts:3};
if(!['random','unseen','review','errors'].includes(settings.priority))settings.priority='random';
if(![0,2,3,5].includes(settings.distractorsV5))settings.distractorsV5=0;
if(!['all','3','7','30','50latest'].includes(settings.added))settings.added='all';
let user=null,phase='home',history=[],pending=[],syncing=false,syncAgain=false,syncText='',authOpen=false,authMessage='';
let round=[],idx=0,errors=[],attempts=[],correct=0,elapsed=0,started=0,locked=false,advance,opts=[],roundStates=[],cycleId='',firstByIndex=new Map(),checkCount=0;
const uuid=()=>crypto.randomUUID();
const revisionOf=q=>String(q.revision||1);
const validPhrase=q=>q&&['number','string'].includes(typeof q.id)&&String(q.id).length<=80&&Number.isInteger(q.c)&&q.c>=0&&q.c<5&&typeof q.q==='string'&&q.q.trim()&&q.q.length<=500&&typeof q.a==='string'&&q.a.trim()&&q.a.length<=500;
const validEvent=e=>e&&typeof e.id==='string'&&typeof e.phrase_id==='string'&&validPhrase(e.phrase)&&String(e.phrase.id)===e.phrase_id&&['add','edit','archive','restore'].includes(e.action)&&Number.isFinite(Date.parse(e.added_at))&&Number.isFinite(Date.parse(e.event_at));
const validCheck=e=>e&&typeof e.id==='string'&&typeof e.cycle_id==='string'&&typeof e.phrase_id==='string'&&typeof e.revision==='string'&&typeof e.ok==='boolean'&&Number.isFinite(e.seconds)&&e.seconds>=0&&e.seconds<86400&&Number.isFinite(Date.parse(e.checked_at));
const mergeById=(old,rows,valid)=>{const m=new Map(old.map(r=>[r.id,r]));for(const r of rows)if(valid(r))m.set(r.id,r);return [...m.values()]};
const eventOrder=(a,b)=>Date.parse(a.event_at)-Date.parse(b.event_at)||a.id.localeCompare(b.id);
function rebuildBank(){
 const m=new Map(baseBank.map(q=>[String(q.id),q]));
 for(const e of [...phraseEvents].sort(eventOrder))m.set(e.phrase_id,{...e.phrase,added_at:e.added_at,updated_at:e.event_at,archived:e.action==='archive'});
 catalog=[...m.values()];bank=catalog.filter(q=>!q.archived);
}
function scope(){return user?.id||'guest'}
function loadHistory(){
 const k=scope();history=read('recall-history:'+k,[]).filter(validRow);pending=read('recall-pending:'+k,[]).filter(validRow);
 phraseEvents=read('recall-events:'+k,[]).filter(validEvent);pendingEvents=read('recall-event-pending:'+k,[]).filter(validEvent);
 checkRows=read('recall-checks:'+k,[]).filter(validCheck);pendingChecks=read('recall-check-pending:'+k,[]).filter(validCheck);
 rebuildBank();
}
function persist(){
 const k=scope();write('recall-history:'+k,history);write('recall-pending:'+k,pending);
 write('recall-events:'+k,phraseEvents);write('recall-event-pending:'+k,pendingEvents);
 write('recall-checks:'+k,checkRows);write('recall-check-pending:'+k,pendingChecks);
}
function merge(rows){history=mergeById(history,rows,validRow).sort((a,b)=>b.completed_at.localeCompare(a.completed_at));persist()}
function waiting(){return pending.length+pendingEvents.length+pendingChecks.length}
function setSync(t){syncText=t;const e=$('#sync-status');if(e)e.textContent=t;$('#top-status').textContent=user?(waiting()?'Pending sync':'Signed in'):'Local practice'}
function recordPhrase(q,action){
 const now=new Date().toISOString(),id=uuid(),old=catalog.find(p=>String(p.id)===String(q.id));
 const added=old?.added_at||now;
 // Ensure an offline edit cannot predate an already known version of the same phrase.
 const eventAt=new Date(Math.max(Date.now(),Date.parse(old?.updated_at||added)+1,Date.parse(added))).toISOString();
 const {added_at,updated_at,archived,...phrase}=q;
 const e={id,phrase_id:String(q.id),action,added_at:added,event_at:eventAt,phrase};
 phraseEvents.push(e);if(user)pendingEvents.push(e);rebuildBank();persist();if(user)sync();
 return catalog.find(p=>String(p.id)===String(q.id));
}
function recordCheck(q,result,seconds,firstForCycle,firstForRevision){
 const e={id:uuid(),cycle_id:cycleId,phrase_id:String(q.id),revision:revisionOf(q),checked_at:new Date().toISOString(),ok:result.ok,seconds,first_for_cycle:firstForCycle,first_for_revision:firstForRevision,error_types:result.types,distractors:settings.distractorsV5};
 checkRows.push(e);if(user)pendingChecks.push(e);persist();checkCount++;return e;
}
function renderAccount(){
 if(phase==='quiz'){account.hidden=true;return}account.hidden=false;
 if(user){account.innerHTML='<div class="accountbody"><div class="row"><div><strong>Cloud progress</strong><div class="muted" id="account-email">'+esc(user.email||'Signed in')+'</div></div><button id="signout">Sign out</button></div><div id="sync-status" role="status">'+esc(syncText)+'</div><div class="foot"><button id="refresh">Sync now</button>'+((read('recall-history:guest',[])||[]).length||(read('recall-events:guest',[])||[]).length||(read('recall-checks:guest',[])||[]).length?'<button id="guest-import">Import local practice</button>':'')+'</div></div>';
 $('#signout').onclick=async()=>{const {error}=await client.auth.signOut({scope:'local'});if(error)setSync(error.message);else setUser(null)};
 $('#refresh').onclick=()=>sync();
 if($('#guest-import'))$('#guest-import').onclick=()=>{importCollections(read('recall-history:guest',[]).filter(validRow),read('recall-events:guest',[]).filter(validEvent),read('recall-checks:guest',[]).filter(validCheck));if(phase==='home')home();else if(phase==='bank')renderBankList();else refreshHistory()};return}
 account.innerHTML='<button id="account-toggle"><span><strong>Sync across devices</strong><br><small>Sign in to share your progress.</small></span><span>'+(authOpen?'−':'+')+'</span></button>'+(authOpen?'<div class="accountbody"><form id="auth-form"><label class="sr-only" for="email">Email</label><input id="email" type="email" placeholder="Email" autocomplete="email" required><label class="sr-only" for="password">Password</label><input id="password" type="password" placeholder="Password (min. 8 characters)" autocomplete="current-password" minlength="8" required><div class="row"><button class="primary" type="submit" id="signin">Sign in</button><button type="button" id="signup">Create account</button></div><p id="auth-msg" role="status">'+esc(authMessage)+'</p></form><small>Choose one account and use it on both devices.</small></div>':'');
 $('#account-toggle').onclick=()=>{authOpen=!authOpen;renderAccount()};
 if(authOpen){$('#auth-form').onsubmit=e=>{e.preventDefault();authenticate(false)};$('#signup').onclick=()=>{if($('#auth-form').reportValidity())authenticate(true)}}
}
async function authenticate(create){
 const e=$('#email').value.trim(),p=$('#password').value;const msg=$('#auth-msg');if(!client){msg.textContent='Cloud connection unavailable. You can still practice locally.';return}
 $('#signin').disabled=$('#signup').disabled=true;msg.textContent=create?'Creating account…':'Signing in…';
 try{const res=create?await client.auth.signUp({email:e,password:p,options:{emailRedirectTo:'https://sapsdconsultant.github.io/english-trainer/'}}):await client.auth.signInWithPassword({email:e,password:p});
 if(res.error)throw res.error;
 if(res.data.session){setUser(res.data.session.user);return}
 authMessage='Check your email and confirm the account, then return here and sign in.';msg.textContent=authMessage;
 }catch(err){msg.textContent=err.message||'Could not connect. Try again.'}
 finally{if($('#signin'))$('#signin').disabled=$('#signup').disabled=false}
}
function setUser(next){
 if((user?.id||null)===(next?.id||null)){user=next;return}
 if(phase==='quiz'){clearTimeout(advance);phase='home'}
 user=next;authOpen=false;authMessage='';loadHistory();home();if(user){setSync('Connecting…');sync()}else setSync('');
}
async function sync(){
 if(!client||!user)return;if(syncing){syncAgain=true;return}
 syncing=true;const id=user.id;setSync('Syncing…');
 try{
  const upload=async(table,snapshot,serialize)=>{
   for(let i=0;i<snapshot.length;i+=100){if(user?.id!==id)throw Error('Account changed');const {error}=await client.from(table).upsert(snapshot.slice(i,i+100).map(r=>({...serialize(r),user_id:id})),{onConflict:'id',ignoreDuplicates:true});if(error)throw error}
  };
  const cycles=pending.slice(),events=pendingEvents.slice(),checks=pendingChecks.slice();
  await upload('trainer_phrase_events',events,r=>{const {id,phrase_id,action,added_at,event_at,phrase}=r;return {id,phrase_id,action,added_at,event_at,phrase}});
  await upload('trainer_checks',checks,r=>{const {user_id, ...rest}=r;return rest});
  await upload('practice_cycles',cycles,r=>({id:r.id,completed_at:r.completed_at,question_count:r.question_count,correct_count:r.correct_count,answer_seconds:r.answer_seconds,categories:r.categories||[],attempts:r.attempts||[]}));
  if(user?.id!==id)return;
  const remove=(list,snapshot)=>{const done=new Set(snapshot.map(r=>r.id));return list.filter(r=>!done.has(r.id))};
  pending=remove(pending,cycles);pendingEvents=remove(pendingEvents,events);pendingChecks=remove(pendingChecks,checks);persist();
  const fetchAll=async(table,columns,order)=>{const all=[];for(let from=0;;from+=500){const {data,error}=await client.from(table).select(columns).order(order,{ascending:false}).order('id',{ascending:false}).range(from,from+499);if(error)throw error;all.push(...data);if(data.length<500)break}return all};
  const [all,allEvents,allChecks]=await Promise.all([fetchAll('practice_cycles','id,completed_at,question_count,correct_count,answer_seconds,categories,attempts','completed_at'),fetchAll('trainer_phrase_events','id,phrase_id,action,added_at,event_at,phrase','event_at'),fetchAll('trainer_checks','id,cycle_id,phrase_id,revision,checked_at,ok,seconds,first_for_cycle,first_for_revision,error_types,distractors','checked_at')]);
  if(user?.id!==id)return;const prior=new Set(phraseEvents.map(e=>e.id));const changed=allEvents.some(e=>!prior.has(e.id));
  phraseEvents=mergeById(phraseEvents,allEvents,validEvent);checkRows=mergeById(checkRows,allChecks,validCheck);rebuildBank();merge(all);
  if(changed&&phase==='home')home();else if(changed&&phase==='bank')renderBankList();else refreshHistory();
  setSync(waiting()?'New progress waiting to sync.':'All progress synced.');
 }catch(err){if(user?.id===id)setSync('Sync pending — progress saved on this device. Retry when online.')}
 finally{syncing=false;if(syncAgain){syncAgain=false;sync()}}
}
function plannedCount(r){const n=r.attempts?.[0]?.planned_count;return Number.isInteger(n)&&n>=r.question_count&&n<=20?n:r.question_count}
function historyHTML(){return '<div id="history">'+(history.length?'<section><h3>History · '+history.length+' saved cycles</h3><table><thead><tr><th>Date</th><th>Mode</th><th>Answered</th><th>Score</th><th>Time</th><th>Avg.</th></tr></thead><tbody>'+history.slice(0,30).map(r=>'<tr><td>'+esc(new Date(r.completed_at).toLocaleDateString(undefined,{month:'short',day:'numeric'}))+'</td><td>'+(r.attempts?.some(a=>a.mode==='compose')?'Build':'Choice')+'</td><td>'+r.question_count+'/'+plannedCount(r)+'</td><td>'+Math.round(100*r.correct_count/r.question_count)+'%</td><td>'+fmt(r.answer_seconds)+'</td><td>'+(r.answer_seconds/r.question_count).toFixed(1)+'s</td></tr>').join('')+'</tbody></table></section>':'')+'</div>'}
function refreshHistory(){const h=$('#history');if(h)h.outerHTML=historyHTML();const d=$('#dashboard');if(d){const open=$('#question-details')?.open;d.outerHTML=dashboardHTML();wireDashboard(open)}}
let dashboardFilter='all',dashboardCategory='all',dashboardSort='needs';
function checkRecords(rows=history,includeChoices=false){
 const ids=new Set(checkRows.map(e=>e.id)),records=checkRows.map(e=>({id:e.phrase_id,revision:e.revision,ok:e.ok,seconds:e.seconds,at:e.checked_at,key:e.id,first:e.first_for_revision,cycleFirst:e.first_for_cycle,compose:true,n:1,types:e.error_types||[]}));
 for(const r of rows)for(const a of r.attempts||[]){
  const compose=a.mode==='compose';if(!compose&&!includeChoices)continue;
  if(a.check_id&&ids.has(a.check_id))continue;
  const base={id:String(a.id),revision:String(a.revision||1),at:r.completed_at,key:r.id,compose,types:a.error_types||[]};
  records.push({...base,ok:a.ok,seconds:a.seconds,first:true,cycleFirst:true,n:1});
  // Earlier releases recorded the number of rebuilds, and whether the last repair succeeded, but not their individual durations.
  if(compose&&!a.check_id&&Number.isInteger(a.retries)&&a.retries>0){
   const good=a.repaired?1:0,bad=a.retries-good;
   if(bad)records.push({...base,key:r.id+'-r1',ok:false,seconds:null,first:false,cycleFirst:false,n:bad,types:[]});
   if(good)records.push({...base,key:r.id+'-r2',ok:true,seconds:null,first:false,cycleFirst:false,n:good,types:[]});
  }
 }
 return records.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.key.localeCompare(b.key));
}
function questionStats(rows=history,mode='all'){
 const stats=new Map(),revisions=new Map(catalog.map(q=>[String(q.id),revisionOf(q)]));
 for(const a of checkRecords(rows,mode==='all')){
  if(mode==='compose'&&(!a.compose||a.revision!==(revisions.get(a.id)||'1')))continue;
  let s=stats.get(a.id);if(!s){s={n:0,correct:0,streak:0,seconds:0,timed:0,last:false,lastFirst:false,firstN:0,firstCorrect:0,retries:0,errorTypes:{}};stats.set(a.id,s)}
  s.n+=a.n;s.correct+=a.ok?a.n:0;s.last=a.ok;
  if(a.seconds!==null){s.seconds+=a.seconds;s.timed+=a.n}
  if(a.first){s.firstN++;s.firstCorrect+=a.ok?1:0;s.streak=a.ok?s.streak+1:0;s.lastFirst=a.ok}else s.retries+=a.n;
  for(const t of a.types)if(ERROR_LABELS[t])s.errorTypes[t]=(s.errorTypes[t]||0)+a.n;
 }
 return stats;
}
const statusOf=s=>!s?'unseen':s.streak>=3?'learned':s.lastFirst&&s.last?'learning':'review';
const statusLabel={unseen:'Not composed',learned:'3+ correct in a row',learning:'Practicing',review:'Needs review'};
function dashboardHTML(){
 const stats=questionStats(history,'compose'),items=bank.map(q=>({q,s:stats.get(String(q.id))}));
 const previous=history.filter(r=>!r.attempts?.some(a=>a.mode==='compose')).length;
 const seen=items.filter(x=>x.s).length, learned=items.filter(x=>statusOf(x.s)==='learned').length, review=items.filter(x=>statusOf(x.s)==='review').length;
 const composed=checkRecords(),total=composed.reduce((n,a)=>n+a.n,0),correctTotal=composed.reduce((n,a)=>n+(a.ok?a.n:0),0),first=composed.filter(a=>a.cycleFirst),timed=composed.filter(a=>a.seconds!==null),secs=timed.reduce((n,a)=>n+a.seconds,0),timedN=timed.reduce((n,a)=>n+a.n,0),totalAll=checkRecords(history,true).reduce((n,a)=>n+a.n,0)+history.filter(r=>!r.attempts?.length).reduce((n,r)=>n+r.question_count,0),err=Object.entries(errorProfile()).sort((a,b)=>b[1]-a[1]);
 return '<div id="dashboard"><section><div class="row"><h2 style="margin:0">Practice dashboard</h2><small>'+history.length+' saved cycles</small></div><div class="dash-metrics">'+
 [[seen+'/'+bank.length,'Current phrases composed'],[bank.length-seen,'Not composed'],[learned,'3+ in a row'],[review,'Needs review'],[total,'Composition checks'],[total-correctTotal,'Composition errors'],[total?Math.round(correctTotal/total*100)+'%':'—','All-check accuracy'],[first.length?Math.round(first.filter(a=>a.ok).length/first.length*100)+'%':'—','First-attempt accuracy'],[timedN?(secs/timedN).toFixed(1)+'s':'—','Avg. timed check'],[totalAll,'All attempts']].map(([v,l])=>'<div><div class="metric">'+v+'</div><small>'+l+'</small></div>').join('')+
 '</div><div class="coverage"><div class="row"><strong>Current phrase coverage</strong><small>'+Math.round(seen/Math.max(1,bank.length)*100)+'%</small></div><progress max="'+Math.max(1,bank.length)+'" value="'+seen+'"></progress>'+
 CATEGORIES.map((c,i)=>{const all=items.filter(x=>x.q.c===i),n=all.filter(x=>x.s).length;return '<div class="row coverage-row"><small>'+esc(c)+'</small><small>'+n+'/'+all.length+'</small></div><progress max="'+Math.max(all.length,1)+'" value="'+n+'"></progress>'}).join('')+
 '</div>'+(catalog.some(q=>revisionOf(q)!=='1')&&history.length?'<p class="muted">Edited phrases have a new mastery streak. Earlier attempts stay in history and totals. Older rebuild times were not recorded.</p>':'')+(err.length?'<div class="error-summary"><strong>Most frequent errors</strong>'+err.map(([k,n])=>'<div class="row coverage-row"><small>'+esc(ERROR_LABELS[k])+'</small><strong>'+n+'</strong></div>').join('')+'</div>':'')+(previous?'<p class="muted">'+previous+' earlier selection cycle'+(previous===1?'':'s')+' preserved in history. Composition mastery and timing are measured separately.</p>':'')+'<details id="question-details"><summary>View all questions and repetitions</summary><div class="settings" style="margin-top:12px"><label>Status<select id="dash-filter"><option value="all">All questions</option><option value="unseen">Not composed</option><option value="review">Needs review</option><option value="learning">Practicing</option><option value="learned">3+ in a row</option></select></label><label>Category<select id="dash-category"><option value="all">All categories</option>'+CATEGORIES.map((c,i)=>'<option value="'+i+'">'+esc(c)+'</option>').join('')+'</select></label></div><label class="dash-sort">Sort by <select id="dash-sort"><option value="needs">Priority</option><option value="errors">Most errors</option><option value="recent">Newest added</option><option value="most">Most repeated</option><option value="least">Least repeated</option><option value="bank">Bank order</option></select></label><div id="question-list"></div></details></section></div>';
}
function renderQuestionList(){
 const stats=questionStats(history,'compose'),allStats=questionStats();let rows=bank.filter(q=>dashboardCategory==='all'||q.c===+dashboardCategory).map(q=>({q,s:stats.get(String(q.id))})).filter(x=>dashboardFilter==='all'||statusOf(x.s)===dashboardFilter);
 const priority={review:0,unseen:1,learning:2,learned:3};if(dashboardSort==='needs')rows.sort((a,b)=>priority[statusOf(a.s)]-priority[statusOf(b.s)]||(a.s?.n||0)-(b.s?.n||0));else if(dashboardSort==='errors')rows.sort((a,b)=>((b.s?.n||0)-(b.s?.correct||0))-((a.s?.n||0)-(a.s?.correct||0)));else if(dashboardSort==='recent')rows.sort((a,b)=>newest(a.q,b.q));else if(dashboardSort==='most')rows.sort((a,b)=>(b.s?.n||0)-(a.s?.n||0));else if(dashboardSort==='least')rows.sort((a,b)=>(a.s?.n||0)-(b.s?.n||0));
 $('#question-list').innerHTML='<p class="muted">'+rows.length+' questions</p>'+rows.map(({q,s})=>'<div class="question-stat"><p class="muted">'+esc(CATEGORIES[q.c])+'</p><strong>'+esc(q.q)+'</strong><p>'+esc(q.a)+'</p><small>Added '+esc(dateLabel(q.added_at))+'</small><div class="row"><span class="state-tag '+statusOf(s)+'">'+statusLabel[statusOf(s)]+'</span><small>'+(s?s.n+' checks · '+s.correct+' correct · '+(s.n-s.correct)+' wrong · '+Math.round(s.correct/s.n*100)+'% · '+(s.timed?(s.seconds/s.timed).toFixed(1)+'s avg':'no time'):'0 builds')+' · '+(allStats.get(String(q.id))?.n||0)+' lifetime attempts'+(s?.retries?' · '+s.retries+' repeated checks':'')+'</small></div>'+(s&&Object.keys(s.errorTypes).length?'<p class="muted">Errors: '+Object.entries(s.errorTypes).sort((a,b)=>b[1]-a[1]).map(([k,n])=>esc(ERROR_LABELS[k])+' ('+n+')').join(' · ')+'</p>':'')+'</div>').join('');
}
function wireDashboard(open=false){
 const det=$('#question-details');if(!det)return;det.open=open;
 for(const [id,value,setter] of [['#dash-filter',dashboardFilter,v=>dashboardFilter=v],['#dash-category',dashboardCategory,v=>dashboardCategory=v],['#dash-sort',dashboardSort,v=>dashboardSort=v]]){const el=$(id);el.value=value;el.onchange=e=>{setter(e.target.value);renderQuestionList()}}
 if(open)renderQuestionList();det.ontoggle=()=>{if(det.open)renderQuestionList()};
}
const newest=(a,b)=>Date.parse(b.added_at)-Date.parse(a.added_at)||String(b.id).localeCompare(String(a.id),undefined,{numeric:true});
function dateLabel(value){return new Date(value).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}
function filterAdded(items,filter){if(filter==='50latest')return [...items].sort(newest).slice(0,50);if(['3','7','30'].includes(filter)){const cutoff=Date.now()-Number(filter)*86400000;return items.filter(q=>Date.parse(q.added_at)>=cutoff)}return items}
function practiceSelection(){
 const items=shuffle(eligible()),stats=questionStats(history,'compose');
 if(settings.priority==='unseen')items.sort((a,b)=>(stats.get(String(a.id))?.n||0)-(stats.get(String(b.id))?.n||0));
 if(settings.priority==='review'){const rank={review:0,unseen:1,learning:2,learned:3};items.sort((a,b)=>rank[statusOf(stats.get(String(a.id)))]-rank[statusOf(stats.get(String(b.id)))])}
 if(settings.priority==='errors')items.sort((a,b)=>{const x=stats.get(String(a.id)),y=stats.get(String(b.id));return ((y?.n||0)-(y?.correct||0))-((x?.n||0)-(x?.correct||0))});
 return items.slice(0,settings.count);
}
function eligible(){return filterAdded(bank.filter(x=>settings.cats.includes(x.c)),settings.added)}
function addedOptions(){return '<option value="all">All dates</option><option value="3">Last 3 days</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="50latest">Newest 50</option>'}
function home(){
 clearTimeout(advance);phase='home';renderAccount();
 app.innerHTML='<section><div class="row"><h3 style="margin:0">Categories</h3><small>'+bank.length+' exercises</small></div><div class="foot"><button id="all">Select all</button><button id="none">Clear</button></div>'+CATEGORIES.map((c,i)=>'<label class="category"><input type="checkbox" data-c="'+i+'" '+(settings.cats.includes(i)?'checked':'')+'><span>'+esc(c)+'</span><small>'+bank.filter(x=>x.c===i).length+'</small></label>').join('')+'<div class="settings" style="margin-top:16px"><label>Questions<select id="count">'+[15,16,17,18,19,20].map(n=>'<option '+(n===settings.count?'selected':'')+'>'+n+'</option>').join('')+'</select></label><label>Distractors<select id="opts">'+[0,2,3,5].map(n=>'<option value="'+n+'" '+(n===settings.distractorsV5?'selected':'')+'>'+(n===0?'Off':n)+'</option>').join('')+'</select></label></div><label class="priority">Added<select id="added-filter">'+addedOptions()+'</select></label><label class="priority">Practice order<select id="priority"><option value="random">Random mix</option><option value="unseen">Least practiced first</option><option value="review">Needs review first</option><option value="errors">Most errors first</option></select></label><p class="muted" id="available"></p><button class="primary wide" id="start">Start composition</button><button class="wide" id="manage-bank" style="margin-top:8px">Manage phrases</button></section>'+dashboardHTML()+historyHTML()+'<details><summary class="muted">Tools & backup</summary><div class="foot"><button id="edit">Manage phrases</button><button id="export">Export backup</button><button id="import">Import backup</button><input type="file" id="file" hidden accept=".json"></div></details>';
 const update=()=>{const n=eligible().length;$('#available').textContent=n?n+' available · '+Math.min(n,settings.count)+' per cycle':'No matching phrases. Change the category or date filter.';$('#start').disabled=!n;write('recall-settings',settings)};
 document.querySelectorAll('[data-c]').forEach(e=>e.onchange=()=>{settings.cats=[...document.querySelectorAll('[data-c]:checked')].map(x=>+x.dataset.c);update()});
 $('#all').onclick=()=>{settings.cats=[0,1,2,3,4];home()};$('#none').onclick=()=>{settings.cats=[];home()};$('#count').onchange=e=>{settings.count=+e.target.value;update()};$('#opts').onchange=e=>{settings.distractorsV5=+e.target.value;update()};
 $('#added-filter').value=settings.added;$('#added-filter').onchange=e=>{settings.added=e.target.value;update()};$('#manage-bank').onclick=editor;$('#priority').value=settings.priority;$('#priority').onchange=e=>{settings.priority=e.target.value;update()};wireDashboard();$('#start').onclick=()=>begin(practiceSelection());$('#edit').onclick=editor;$('#export').onclick=exportBackup;$('#import').onclick=()=>$('#file').click();$('#file').onchange=importBackup;update();
}
const ERROR_LABELS={verb:'Verb form',preposition:'Preposition',structure:'Structure / article',wordform:'Word form',order:'Word order',missing:'Missing / extra words',selection:'Word choice'};
const wordTokens=s=>(String(s).match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)||[]);
const norm=s=>String(s).toLowerCase().replace(/’/g,"'");
function visibleWord(w){return /^[A-Z]{2,}$/.test(w)||/^(I|I['’].*|Argentina|Mexico|Buenos|Aires|Puerto|Madero|January|Argentine|New|Year['’]s)$/.test(w)?w:w.toLowerCase()}
function countWords(seq){const map=new Map();for(const w of seq){const key=norm(w);map.set(key,(map.get(key)||0)+1)}return map}
function classifySelection(target,chosen){
 const desired=target.map(norm),actual=chosen.map(x=>norm(x.word));
 const ok=desired.length===actual.length&&desired.every((w,i)=>w===actual[i]);
 if(ok)return {ok,types:[]};
 const types=new Set(),remaining=countWords(target),correctSubset=[];
 for(const token of chosen){const w=norm(token.word),n=remaining.get(w)||0;if(n>0){remaining.set(w,n-1);correctSubset.push(w)}else types.add(ERROR_LABELS[token.type]?token.type:'selection')}
 if(chosen.length!==target.length||[...remaining.values()].some(n=>n>0)&&types.size===0)types.add('missing');
 let j=0;for(const w of correctSubset){while(j<desired.length&&desired[j]!==w)j++;if(j===desired.length){types.add('order');break}j++}
 if(!types.size)types.add('selection');
 return {ok:false,types:[...types]};
}
function errorProfile(rows=history,questionId=null){
 const counts={};for(const a of checkRecords(rows))if(questionId===null||a.id===String(questionId))for(const t of a.types)if(ERROR_LABELS[t])counts[t]=(counts[t]||0)+a.n;return counts;
}
function makePool(q,n,globalErrors={},localErrors={}){
 const target=wordTokens(q.a),required=new Set(target.map(norm)),pool=[],seen=new Set();
 function add(word,type){let parts=wordTokens(word);if(parts.length!==1)return;const w=parts[0],key=norm(w);if(required.has(key)||seen.has(key))return;seen.add(key);pool.push({word:visibleWord(w),type:ERROR_LABELS[type]?type:'selection'})}
 for(const d of q.wordDistractors||[])if(d&&typeof d.word==='string')add(d.word,d.type);
 if(pool.length<n){for(const variant of q.d||[])for(const w of wordTokens(variant))add(w,/^(to|for|with|on|of|at|from|in|by)$/i.test(w)?'preposition':/^(was|were|is|are|be|been|do|does|did|have|has|had)$|ing$|ed$/i.test(w)?'verb':'structure')}
 for(const [type,words] of Object.entries({verb:['does','did','been','being','have','has','are','was','went','working'],preposition:['to','at','on','of','with','for','from','in'],structure:['a','the','that','than','as','or','an','it']}))for(const w of words)if(pool.length<n)add(w,type);
 const selected=[];while(selected.length<n&&pool.length){const weights=pool.map(x=>1+Math.min(8,(globalErrors[x.type]||0)*.12+(localErrors[x.type]||0)*1.5));let r=Math.random()*weights.reduce((a,b)=>a+b,0),i=0;while(i<weights.length-1&&(r-=weights[i])>=0)i++;selected.push(pool.splice(i,1)[0])}
 return shuffle([...target.map((w,i)=>({word:visibleWord(w),id:'t'+i,type:null})),...selected.map((w,i)=>({...w,id:'d'+i}))]);
}
let tiles=[],picked=[],focusId=null,buildMode='first',lastCheck=null,variantIndex=0,activePrompt='',targetWords=[],compositionStart=0,activeMs=0,editing=false,cycleBuildSeconds=0,skipped=new Set(),checkedRevisionKeys=new Set();
const pickedTokens=()=>picked.map(id=>tiles.find(t=>t.id===id)).filter(Boolean);
function pauseTimer(){if(compositionStart){activeMs+=Math.max(0,performance.now()-compositionStart);compositionStart=0}}
function resumeTimer(){if(!locked&&!editing)compositionStart=performance.now()}
function activeSeconds(){return (activeMs+(compositionStart?Math.max(0,performance.now()-compositionStart):0))/1000}
function stashState(){pauseTimer();roundStates[idx]={tiles,picked,focusId,buildMode,lastCheck,variantIndex,activePrompt,targetWords,locked,activeMs}}
function begin(items){
 const active=new Map(bank.map(q=>[String(q.id),q]));items=items.map(q=>active.get(String(q.id))).filter(Boolean);if(!items.length){home();return}
 round=shuffle(items);idx=0;errors=[];attempts=[];correct=0;elapsed=0;cycleBuildSeconds=0;checkCount=0;cycleId=uuid();firstByIndex=new Map();checkedRevisionKeys=new Set();roundStates=[];skipped=new Set();editing=false;phase='quiz';renderAccount();question()
}
function question(){
 locked=false;buildMode=firstByIndex.has(idx)?'retry':'first';lastCheck=null;picked=[];focusId=null;activeMs=0;compositionStart=0;editing=false;
 const q=round[idx];targetWords=wordTokens(q.a);const prompts=[q.q,...(Array.isArray(q.variants)?q.variants.filter(x=>typeof x==='string'&&x.trim()):[])];
 variantIndex=(questionStats(history,'compose').get(String(q.id))?.firstN||0)%prompts.length;activePrompt=prompts[variantIndex];
 tiles=makePool(q,settings.distractorsV5,errorProfile(),errorProfile(history,q.id));renderQuestion();resumeTimer();
}
function prevIndex(){for(let i=idx-1;i>=0;i--)if(!skipped.has(i))return i;return -1}
function nextIndex(){for(let i=idx+1;i<round.length;i++)if(!skipped.has(i))return i;return -1}
function goTo(i){if(i<0||i>=round.length)return;stashState();idx=i;editing=false;const state=roundStates[idx];if(!state){question();return}
 ({tiles,picked,focusId,buildMode,lastCheck,variantIndex,activePrompt,targetWords,locked,activeMs}=state);compositionStart=0;renderQuestion();resumeTimer();
}
function goNext(){if(!locked&&!firstByIndex.has(idx))return;const n=nextIndex();if(n<0)finish();else goTo(n)}
function renderQuestion(){
 const q=round[idx];
 app.innerHTML='<section class="quiz-shell"><div class="row"><small>'+esc(CATEGORIES[q.c])+'</small><strong id="clock">'+fmt(cycleBuildSeconds+activeSeconds())+'</strong></div><progress max="'+round.length+'" value="'+attempts.length+'"></progress><div class="row"><small>Question '+(idx+1)+' / '+round.length+'</small><small id="quiz-score">'+correct+' correct · '+checkCount+' checks</small></div><h2>'+esc(activePrompt)+'</h2><div class="builder"><div class="row"><strong>Build your answer</strong><small id="word-count"></small></div><div id="sentence" class="sentence" aria-label="Your sentence"></div><div id="edit-controls" class="edit-controls"></div><div class="row bank-heading"><strong>Available words</strong><small>'+(settings.distractorsV5?settings.distractorsV5+' distractors':'No distractors')+'</small></div><div id="word-bank" class="word-bank" aria-label="Available words"></div><div id="feedback" aria-live="polite"></div><div id="quiz-actions" class="actions"></div></div><div class="foot quiz-footer"><button id="previous" '+(prevIndex()<0?'disabled':'')+'>Previous</button><button id="quick-edit">Edit phrase</button><button id="exit">Save &amp; exit</button></div></section>';
 $('#exit').onclick=()=>{if(attempts.length)finish();else home()};$('#previous').onclick=()=>{const n=prevIndex();if(n>=0)goTo(n)};$('#quick-edit').onclick=()=>{pauseTimer();editing=true;editPhrase(round[idx],true)};renderBuilder();
}
function renderBuilder(){
 const q=round[idx],choice=pickedTokens(),activeIndex=picked.indexOf(focusId),active=activeIndex>=0;
 $('#word-count').textContent=choice.length+' / '+targetWords.length+' words';
 $('#sentence').innerHTML=choice.length?choice.map(t=>'<button type="button" class="word-chip selected '+(focusId===t.id&&!locked?'focused':'')+'" data-picked="'+esc(t.id)+'" aria-pressed="'+(focusId===t.id)+'" '+(locked?'disabled':'')+'>'+esc(t.word)+'</button>').join(''):'<small class="muted">Tap words below to build the sentence.</small>';
 $('#word-bank').innerHTML=tiles.map(t=>'<button type="button" class="word-chip '+(picked.includes(t.id)?'used':'')+'" data-word="'+esc(t.id)+'" '+(locked||picked.includes(t.id)?'disabled':'')+'>'+esc(t.word)+'</button>').join('');
 const edit=$('#edit-controls');
 edit.innerHTML=locked?'':'<button id="undo" '+(!picked.length?'disabled':'')+'>Undo</button><button id="clear" '+(!picked.length?'disabled':'')+'>Clear</button>'+(active?'<button id="move-left" '+(activeIndex===0?'disabled':'')+' aria-label="Move selected word left">←</button><button id="move-right" '+(activeIndex===picked.length-1?'disabled':'')+' aria-label="Move selected word right">→</button><button id="remove-word" aria-label="Remove selected word">Remove</button>':'<small>Tap a chosen word to edit its order.</small>');
 if(!locked){
  document.querySelectorAll('[data-word]').forEach(e=>e.onclick=()=>{if(locked||picked.includes(e.dataset.word))return;picked.push(e.dataset.word);focusId=null;renderBuilder()});
  document.querySelectorAll('[data-picked]').forEach(e=>e.onclick=()=>{focusId=focusId===e.dataset.picked?null:e.dataset.picked;renderBuilder()});
  $('#undo').onclick=()=>{picked.pop();focusId=null;renderBuilder()};
  $('#clear').onclick=()=>{picked=[];focusId=null;renderBuilder()};
  if(active){$('#move-left').onclick=()=>moveWord(-1);$('#move-right').onclick=()=>moveWord(1);$('#remove-word').onclick=()=>{picked=picked.filter(id=>id!==focusId);focusId=null;renderBuilder()}}
 }
 const f=$('#feedback'),actions=$('#quiz-actions');
 if(!locked){
  f.innerHTML=buildMode==='retry'?'<p class="muted">Practice again. Every check counts; your original cycle score stays unchanged.</p>':'';
  actions.innerHTML='<button class="primary wide" id="check-answer" '+(!picked.length?'disabled':'')+'>Check answer</button>'+(firstByIndex.has(idx)?'<button id="next-question">'+(nextIndex()<0?'Finish cycle':'Next')+'</button>':'');$('#check-answer').onclick=checkAnswer;if($('#next-question'))$('#next-question').onclick=goNext;
 }else{
  const {ok,types}=lastCheck;
  f.innerHTML='<div class="answer-feedback '+(ok?'pass':'revise')+'"><strong>'+(ok?'Correct!':'Different from the target')+'</strong><p class="target-answer">'+esc(q.a)+'</p>'+(types.length?'<div class="error-tags">'+types.map(t=>'<span class="state-tag review">'+esc(ERROR_LABELS[t])+'</span>').join('')+'</div>':'')+(q.g?'<p class="muted">'+esc(q.g)+'</p>':'')+(buildMode==='retry'&&ok?'<small>Reconstructed correctly. First-attempt result unchanged.</small>':'')+(!ok&&types.includes('order')?'<small>Other natural word orders can be valid; this exercise measures recall of the target phrase.</small>':'')+'</div>';
  actions.innerHTML='<button id="rebuild">'+(ok?'Practice again':'Rebuild this sentence')+'</button><button class="primary wide" id="next-question">'+(nextIndex()<0?'Finish cycle':'Next')+'</button>';
  if($('#rebuild'))$('#rebuild').onclick=rebuild;
  $('#next-question').onclick=goNext;
 }
}
function moveWord(delta){const i=picked.indexOf(focusId),j=i+delta;if(i<0||j<0||j>=picked.length)return;[picked[i],picked[j]]=[picked[j],picked[i]];renderBuilder()}
function checkAnswer(){
 if(phase!=='quiz'||editing||locked||!picked.length)return;
 const q=round[idx],result=classifySelection(targetWords,pickedTokens());pauseTimer();const seconds=Math.round(Math.min(activeMs/1000,86399)*1000)/1000;
 locked=true;lastCheck=result;focusId=null;activeMs=0;cycleBuildSeconds+=seconds;
 const firstForCycle=!firstByIndex.has(idx),key=idx+':'+revisionOf(q),firstForRevision=!checkedRevisionKeys.has(key);checkedRevisionKeys.add(key);
 const event=recordCheck(q,result,seconds,firstForCycle,firstForRevision);
 if(firstForCycle){
  elapsed+=seconds;const a={id:q.id,c:q.c,ok:result.ok,seconds,mode:'compose',error_types:result.types,variant:variantIndex,revision:q.revision||1,planned_count:round.length,distractors:settings.distractorsV5,retries:0,repaired:false,check_id:event.id};attempts.push(a);firstByIndex.set(idx,a);
  if(result.ok)correct++;else errors.push(q)
 }else{
  const a=firstByIndex.get(idx);a.retries++;if(result.ok&&String(a.revision)===revisionOf(q)&&!a.ok)a.repaired=true
 }
 renderBuilder();const progress=$('.quiz-shell progress');if(progress)progress.value=attempts.length;const clock=$('#clock');if(clock)clock.textContent=fmt(cycleBuildSeconds);$('#quiz-score').textContent=correct+' correct · '+checkCount+' checks';
}
function rebuild(){if(!locked)return;locked=false;buildMode='retry';lastCheck=null;picked=[];focusId=null;activeMs=0;tiles=shuffle(tiles);renderBuilder();resumeTimer()}
function finish(){
 if(phase!=='quiz')return;pauseTimer();
 const n=attempts.length;if(!n){home();return}
 phase='result';editing=false;const planned=round.length,partial=n<planned;
 const r={id:cycleId,completed_at:new Date().toISOString(),question_count:n,correct_count:correct,answer_seconds:Math.min(elapsed,86399),categories:[...new Set(attempts.map(a=>a.c))],attempts:attempts.slice()};
 if(user)pending.push(r);merge([r]);if(user)sync();renderAccount();const p=Math.round(correct/n*100);
 const active=new Map(bank.map(q=>[String(q.id),q]));const review=errors.map(q=>active.get(String(q.id))).filter(Boolean);
 app.innerHTML='<section><h2>'+(partial?'Progress saved':p===100?'Perfect cycle!':'Cycle completed')+'</h2><p><strong>'+n+' / '+planned+' answered</strong>'+(partial?' · '+(planned-n)+' unanswered':'')+'</p><div class="metrics">'+[[p+'%','First try'],[fmt(elapsed),'First-try time'],[(elapsed/n).toFixed(1)+'s','Per first answer']].map(([v,l])=>'<div><div class="metric">'+v+'</div><small>'+l+'</small></div>').join('')+'</div><p class="muted">'+correct+' / '+n+' correct on first attempt · '+checkCount+' total checks'+(partial?' · Unanswered questions are not counted.':'')+'</p>'+(attempts.some(a=>a.retries)?'<p class="muted">'+attempts.filter(a=>a.repaired).length+' sentences reconstructed correctly · '+attempts.reduce((n,a)=>n+a.retries,0)+' repeated checks</p>':'')+'<div class="actions"><button class="primary" id="new">Back to home</button><button id="repeat">Repeat same cycle</button><button id="retry" '+(review.length?'':'disabled')+'>Retry errors ('+review.length+')</button></div>'+review.map(q=>'<div class="review"><p class="muted">'+esc(q.q)+'</p><p>'+esc(q.a)+'</p>'+(q.g?'<p class="muted">'+esc(q.g)+'</p>':'')+'</div>').join('')+'</section>'+historyHTML();
 $('#repeat').onclick=()=>begin(round);$('#retry').onclick=()=>begin(review);$('#new').onclick=home;
}
let managerStatus='active',managerSearch='',managerDate='all',managerSort='newest';
function editor(){
 phase='bank';renderAccount();
 app.innerHTML='<section><div class="row"><h2 style="margin:0">Phrase bank</h2><button id="bank-home">Back to home</button></div><div class="foot"><button class="primary" id="add-phrase">Add phrase</button></div><label class="field">Search<input id="bank-search" type="search" placeholder="Question or answer"></label><div class="settings" style="margin-top:12px"><label>Status<select id="bank-status"><option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option></select></label><label>Added<select id="bank-date">'+addedOptions()+'</select></label></div><label class="field">Sort<select id="bank-sort"><option value="newest">Newest added</option><option value="updated">Recently edited</option><option value="errors">Most errors</option></select></label><div id="bank-list"></div></section>';
 $('#bank-home').onclick=home;$('#add-phrase').onclick=()=>editPhrase(null,false);
 $('#bank-search').value=managerSearch;$('#bank-search').oninput=e=>{managerSearch=e.target.value;renderBankList()};
 for(const [id,value,handler] of [['#bank-status',managerStatus,v=>managerStatus=v],['#bank-date',managerDate,v=>managerDate=v],['#bank-sort',managerSort,v=>managerSort=v]]){$(id).value=value;$(id).onchange=e=>{handler(e.target.value);renderBankList()}}
 renderBankList();
}
function renderBankList(){
 const box=$('#bank-list');if(!box)return;
 const query=managerSearch.toLowerCase().trim(),stats=questionStats(history,'compose'),allStats=questionStats();
 let list=filterAdded(catalog.filter(q=>(managerStatus==='all'||q.archived===(managerStatus==='archived'))&&(!query||(q.q+' '+q.a).toLowerCase().includes(query))),managerDate);
 list.sort((a,b)=>managerSort==='updated'?Date.parse(b.updated_at)-Date.parse(a.updated_at)||newest(a,b):managerSort==='errors'?((stats.get(String(b.id))?.n||0)-(stats.get(String(b.id))?.correct||0))-((stats.get(String(a.id))?.n||0)-(stats.get(String(a.id))?.correct||0)):newest(a,b));
 box.innerHTML='<p class="muted">'+list.length+' matching · '+bank.length+' active · '+(catalog.length-bank.length)+' archived</p>'+list.map(q=>{
  const s=stats.get(String(q.id)),lifetime=allStats.get(String(q.id))?.n||0,versions=phraseEvents.filter(e=>e.phrase_id===String(q.id)).sort((a,b)=>eventOrder(b,a));
  return '<article class="phrase-row"><div class="row"><small>'+esc(CATEGORIES[q.c])+'</small>'+(q.archived?'<span class="state-tag review">Archived</span>':'')+'</div><strong>'+esc(q.q)+'</strong><p class="phrase-answer">'+esc(q.a)+'</p><small>Added '+esc(dateLabel(q.added_at))+' · Updated '+esc(dateLabel(q.updated_at))+'</small><p class="muted">'+(s?s.n+' checks · '+s.correct+' correct · '+(s.n-s.correct)+' wrong · '+Math.round(s.correct/s.n*100)+'%':'0 current checks')+' · '+lifetime+' lifetime attempts</p><div class="foot">'+(q.archived?'':'<button data-edit-id="'+esc(q.id)+'">Edit</button>')+'<button data-archive-id="'+esc(q.id)+'">'+(q.archived?'Restore':'Archive')+'</button></div><details><summary>Version history</summary>'+ (versions.length?versions.map(e=>'<div class="version-entry"><small>'+esc(e.action.charAt(0).toUpperCase()+e.action.slice(1))+' · '+esc(dateLabel(e.event_at))+'</small><p>'+esc(e.phrase.q)+'</p><p>'+esc(e.phrase.a)+'</p></div>').join(''):'<div class="version-entry"><small>Published '+esc(dateLabel(q.added_at))+'</small><p>'+esc(q.a)+'</p></div>')+'</details></article>';
 }).join('');
 document.querySelectorAll('[data-edit-id]').forEach(el=>el.onclick=()=>{const q=catalog.find(x=>String(x.id)===el.dataset.editId);if(q)editPhrase(q,false)});
 document.querySelectorAll('[data-archive-id]').forEach(el=>el.onclick=()=>{const q=catalog.find(x=>String(x.id)===el.dataset.archiveId);if(q){recordPhrase(q,q.archived?'restore':'archive');renderBankList()}});
}
function phraseKey(s){return String(s).normalize('NFKC').toLowerCase().replace(/[’]/g,"'").replace(/[^\p{L}\p{N}' ]/gu,'').replace(/\s+/g,' ').trim()}
function editPhrase(q,inQuiz){
 if(!inQuiz){phase='edit';renderAccount()}
 const isNew=!q;
 app.innerHTML='<section><div class="row"><h2 style="margin:0">'+(isNew?'Add phrase':'Edit phrase')+'</h2></div><form id="phrase-form" class="phrase-form"><label class="field">Category<select id="phrase-category">'+CATEGORIES.map((c,i)=>'<option value="'+i+'" '+(i===(q?.c??0)?'selected':'')+'>'+esc(c)+'</option>').join('')+'</select></label><label class="field">Question / situation<textarea id="phrase-prompt" maxlength="500" required rows="3">'+esc(q?.q||'')+'</textarea></label><label class="field">Target answer<textarea id="phrase-answer" maxlength="500" required rows="2">'+esc(q?.a||'')+'</textarea></label><small id="phrase-length"></small><label class="field">Grammar note (optional)<textarea id="phrase-grammar" maxlength="500" rows="2">'+esc(q?.g||'')+'</textarea></label><p id="phrase-msg" class="muted" role="status"></p><div class="actions"><button type="submit" class="primary">Save phrase</button><button type="button" id="phrase-cancel">Cancel</button>'+(!isNew&&!q.archived?'<button type="button" id="phrase-archive" class="danger-outline">Archive phrase</button>':'')+'</div></form></section>';
 const input=$('#phrase-answer'),grammar=$('#phrase-grammar'),prompt=$('#phrase-prompt');
 const update=()=>{$('#phrase-length').textContent=wordTokens(input.value).length+' words · aim for 15 or fewer'};
 input.oninput=update;update();
 $('#phrase-cancel').onclick=()=>{if(inQuiz){editing=false;renderQuestion();resumeTimer()}else editor()};
 $('#phrase-form').onsubmit=e=>{
  e.preventDefault();const newQ=prompt.value.trim(),newA=input.value.trim(),c=+$('#phrase-category').value;
  if(!newQ||!wordTokens(newA).length){$('#phrase-msg').textContent='Enter a question and an answer.';return}
  if(wordTokens(newA).length>30){$('#phrase-msg').textContent='Keep the answer to 30 words or fewer.';return}
  const duplicate=catalog.find(x=>String(x.id)!==String(q?.id)&&(phraseKey(x.q)===phraseKey(newQ)||phraseKey(x.a)===phraseKey(newA)));
  if(duplicate){$('#phrase-msg').textContent=duplicate.archived?'A matching phrase is archived. Restore it from the bank instead.':'A matching phrase already exists in the bank.';return}
  const targetChanged=isNew||newQ!==q.q||newA!==q.a;
  let g=grammar.value.trim();if(q&&newA!==q.a&&g===(q.g||''))g='';
  const next={...(q||{}),id:q?.id||uuid(),c,q:newQ,a:newA,g,revision:targetChanged?uuid():q.revision||1};
  if(isNew||newQ!==q.q)next.variants=[];
  if(isNew||newA!==q.a){next.d=[];next.wordDistractors=[]}
  const saved=recordPhrase(next,isNew?'add':q.archived?'archive':'edit');
  if(inQuiz){
   round[idx]=saved;editing=false;roundStates[idx]=null;
   if(targetChanged)question();else{renderQuestion();resumeTimer()}
  }else editor();
 };
 if($('#phrase-archive'))$('#phrase-archive').onclick=()=>{
  if(!window.confirm('Archive this phrase? It will leave practice but its history will be kept.'))return;
  recordPhrase(q,'archive');
  if(inQuiz){editing=false;skipped.add(idx);locked=true;compositionStart=0;const n=nextIndex();if(n>=0)goTo(n);else finish()}else editor()
 };
}
function exportBackup(){const u=URL.createObjectURL(new Blob([JSON.stringify({version:6,bank:catalog,history,phraseEvents,checkRows},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='english-recall-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
function importCollections(rows,events,checks){
 const known=new Set([...history,...pending].map(r=>r.id)),knownE=new Set(phraseEvents.map(e=>e.id)),knownC=new Set(checkRows.map(e=>e.id));
 if(user){pending.push(...rows.filter(r=>!known.has(r.id)));pendingEvents.push(...events.filter(e=>!knownE.has(e.id)));pendingChecks.push(...checks.filter(e=>!knownC.has(e.id)))}
 phraseEvents=mergeById(phraseEvents,events,validEvent);checkRows=mergeById(checkRows,checks,validCheck);rebuildBank();merge(rows);if(user)sync()
}
async function importBackup(e){
 try{
  const b=JSON.parse(await e.target.files[0].text());if(!Array.isArray(b.history)||!b.history.every(validRow))throw Error('Invalid history');
  const events=Array.isArray(b.phraseEvents)?b.phraseEvents:[],checks=Array.isArray(b.checkRows)?b.checkRows:[];
  if(!events.every(validEvent)||!checks.every(validCheck))throw Error('Invalid data');
  importCollections(b.history,events,checks);
  if(!b.phraseEvents&&Array.isArray(b.bank)){
   for(const q of b.bank.filter(validPhrase)){const old=catalog.find(x=>String(x.id)===String(q.id));if(!old){recordPhrase({...q,revision:q.revision||uuid()},'add')}else if(q.q!==old.q||q.a!==old.a||q.c!==old.c){recordPhrase({...q,revision:uuid()},'edit')}}
  }home();
 }catch{$('#message').textContent='Invalid backup; check the file format.'}
}
setInterval(()=>{if(phase==='quiz'&&$('#clock'))$('#clock').textContent=fmt(cycleBuildSeconds+(!locked&&!editing?activeSeconds():0))},100);

window.addEventListener('online',()=>sync());document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sync()});setInterval(()=>{if(user)sync()},60000);
loadHistory();
if(legacy?.history?.length&&!read('recall-legacy-imported',false)){const rows=legacy.history.filter(r=>Number.isInteger(r.n)&&r.n>0&&r.n<=20&&Number.isFinite(r.p)&&r.p>=0&&r.p<=100&&Number.isFinite(r.t)&&r.t>=0&&r.t<86400).map(r=>({id:uuid(),completed_at:new Date().toISOString(),question_count:r.n,correct_count:Math.round(r.p*r.n/100),answer_seconds:r.t,categories:[]}));merge(rows);write('recall-legacy-imported',true)}
home();
if(client){client.auth.onAuthStateChange((_event,session)=>setTimeout(()=>setUser(session?.user||null),0));client.auth.getSession().then(({data})=>setUser(data.session?.user||null)).catch(()=>setSync('Cloud unavailable. Local practice is ready.'))}else setSync('Cloud unavailable. Local practice is ready.');
