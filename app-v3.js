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
let custom=read('recall-bank-custom',null);
let bank=validBank(custom)?custom:window.TRAINER_BANK;
let settings=read('recall-settings',{cats:[0,1,2,3,4],count:15,opts:3,priority:'random'});
if(!Array.isArray(settings.cats)||!settings.cats.every(x=>Number.isInteger(x)&&x>=0&&x<5)||!Number.isInteger(settings.count)||settings.count<15||settings.count>20||![3,4,5].includes(settings.opts)) settings={cats:[0,1,2,3,4],count:15,opts:3};
if(!['random','unseen','review'].includes(settings.priority))settings.priority='random';
let user=null,phase='home',history=[],pending=[],syncing=false,syncAgain=false,syncText='',authOpen=false,authMessage='';
let round=[],idx=0,errors=[],attempts=[],correct=0,elapsed=0,started=0,locked=false,advance,opts=[];
const uuid=()=>crypto.randomUUID();
function loadHistory(){const scope=user?.id||'guest';history=read('recall-history:'+scope,[]).filter(validRow);pending=read('recall-pending:'+scope,[]).filter(validRow)}
function persist(){const scope=user?.id||'guest';write('recall-history:'+scope,history);write('recall-pending:'+scope,pending)}
function merge(rows){const m=new Map(history.map(r=>[r.id,r]));rows.forEach(r=>{if(validRow(r))m.set(r.id,r)});history=[...m.values()].sort((a,b)=>b.completed_at.localeCompare(a.completed_at));persist()}
function setSync(t){syncText=t;const e=$('#sync-status');if(e)e.textContent=t;$('#top-status').textContent=user?(pending.length?'Pending sync':'Signed in'):'Local practice'}
function renderAccount(){
 if(phase==='quiz'){account.hidden=true;return}account.hidden=false;
 if(user){account.innerHTML='<div class="accountbody"><div class="row"><div><strong>Cloud history</strong><div class="muted" id="account-email">'+esc(user.email||'Signed in')+'</div></div><button id="signout">Sign out</button></div><div id="sync-status" role="status">'+esc(syncText)+'</div><div class="foot"><button id="refresh">Sync now</button>'+((read('recall-history:guest',[])||[]).length?'<button id="guest-import">Import local practice</button>':'')+'</div></div>';
 $('#signout').onclick=async()=>{const {error}=await client.auth.signOut({scope:'local'});if(error)setSync(error.message);else setUser(null)};
 $('#refresh').onclick=()=>sync();
 if($('#guest-import'))$('#guest-import').onclick=()=>{const guest=read('recall-history:guest',[]).filter(validRow);const known=new Set([...history,...pending].map(r=>r.id));pending.push(...guest.filter(r=>!known.has(r.id)));merge(guest);sync();if(phase==='home')home();else refreshHistory()};return}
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
  const snapshot=pending.slice();
  if(snapshot.length){
   for(let i=0;i<snapshot.length;i+=100){const batch=snapshot.slice(i,i+100).map(r=>({id:r.id,user_id:id,completed_at:r.completed_at,question_count:r.question_count,correct_count:r.correct_count,answer_seconds:r.answer_seconds,categories:r.categories||[],attempts:r.attempts||[]}));
    const {error}=await client.from('practice_cycles').upsert(batch,{onConflict:'id',ignoreDuplicates:true});if(error)throw error}
   if(user?.id!==id)return;const done=new Set(snapshot.map(r=>r.id));pending=pending.filter(r=>!done.has(r.id));persist();
  }
  const all=[];for(let from=0;;from+=500){const {data,error}=await client.from('practice_cycles').select('id,completed_at,question_count,correct_count,answer_seconds,categories,attempts').order('completed_at',{ascending:false}).order('id',{ascending:false}).range(from,from+499);if(error)throw error;all.push(...data);if(data.length<500)break}
  if(user?.id!==id)return;merge(all);setSync(pending.length?'New result waiting to sync.':'All completed cycles synced.');refreshHistory();
 }catch(err){if(user?.id===id)setSync('Sync pending — results saved on this device. Retry when online.')}
 finally{syncing=false;if(syncAgain){syncAgain=false;sync()}}
}
function historyHTML(){return '<div id="history">'+(history.length?'<section><h3>History · '+history.length+' cycles</h3><table><thead><tr><th>Date</th><th>Q</th><th>Score</th><th>Time</th><th>Avg.</th></tr></thead><tbody>'+history.slice(0,30).map(r=>'<tr><td>'+esc(new Date(r.completed_at).toLocaleDateString(undefined,{month:'short',day:'numeric'}))+'</td><td>'+r.question_count+'</td><td>'+Math.round(100*r.correct_count/r.question_count)+'%</td><td>'+fmt(r.answer_seconds)+'</td><td>'+(r.answer_seconds/r.question_count).toFixed(1)+'s</td></tr>').join('')+'</tbody></table></section>':'')+'</div>'}
function refreshHistory(){const h=$('#history');if(h)h.outerHTML=historyHTML();const d=$('#dashboard');if(d){const open=$('#question-details')?.open;d.outerHTML=dashboardHTML();wireDashboard(open)}}
let dashboardFilter='all',dashboardCategory='all',dashboardSort='needs';
function questionStats(rows=history){
 const stats=new Map();
 for(const r of [...rows].sort((a,b)=>a.completed_at.localeCompare(b.completed_at)||a.id.localeCompare(b.id))){
  for(const a of r.attempts||[]){
   const key=String(a.id);let s=stats.get(key);if(!s){s={n:0,correct:0,streak:0,seconds:0,last:false};stats.set(key,s)}
   s.n++;s.correct+=a.ok?1:0;s.streak=a.ok?s.streak+1:0;s.seconds+=a.seconds;s.last=a.ok;
  }
 }
 return stats;
}
const statusOf=s=>!s?'unseen':s.streak>=3?'learned':s.last?'learning':'review';
const statusLabel={unseen:'Not practiced',learned:'3+ correct in a row',learning:'Practicing',review:'Needs review'};
function dashboardHTML(){
 const stats=questionStats(),items=bank.map(q=>({q,s:stats.get(String(q.id))}));
 const seen=items.filter(x=>x.s).length, learned=items.filter(x=>statusOf(x.s)==='learned').length, review=items.filter(x=>statusOf(x.s)==='review').length;
 const total=history.reduce((n,r)=>n+r.question_count,0),correctTotal=history.reduce((n,r)=>n+r.correct_count,0),secs=history.reduce((n,r)=>n+r.answer_seconds,0);
 const legacyCount=history.filter(r=>!r.attempts?.length).length;
 return '<div id="dashboard"><section><div class="row"><h2 style="margin:0">Practice dashboard</h2><small>'+history.length+' cycles</small></div><div class="dash-metrics">'+
 [[seen+'/'+bank.length,'Practiced'],[bank.length-seen,'Not practiced'],[learned,'3+ in a row'],[review,'Needs review'],[total,'Total answers'],[total?Math.round(correctTotal/total*100)+'%':'—','Overall accuracy'],[total?(secs/total).toFixed(1)+'s':'—','Avg. answer time']].map(([v,l])=>'<div><div class="metric">'+v+'</div><small>'+l+'</small></div>').join('')+
 '</div><div class="coverage"><div class="row"><strong>Bank coverage</strong><small>'+Math.round(seen/bank.length*100)+'%</small></div><progress max="'+bank.length+'" value="'+seen+'"></progress>'+
 CATEGORIES.map((c,i)=>{const all=items.filter(x=>x.q.c===i),n=all.filter(x=>x.s).length;return '<div class="row coverage-row"><small>'+esc(c)+'</small><small>'+n+'/'+all.length+'</small></div><progress max="'+Math.max(all.length,1)+'" value="'+n+'"></progress>'}).join('')+
 '</div>'+(legacyCount?'<p class="muted">'+legacyCount+' earlier cycle'+(legacyCount===1?'':'s')+' retained in totals; per-question data starts with this new bank.</p>':'')+'<details id="question-details"><summary>View all questions and repetitions</summary><div class="settings" style="margin-top:12px"><label>Status<select id="dash-filter"><option value="all">All questions</option><option value="unseen">Not practiced</option><option value="review">Needs review</option><option value="learning">Practicing</option><option value="learned">3+ in a row</option></select></label><label>Category<select id="dash-category"><option value="all">All categories</option>'+CATEGORIES.map((c,i)=>'<option value="'+i+'">'+esc(c)+'</option>').join('')+'</select></label></div><label class="dash-sort">Sort by <select id="dash-sort"><option value="needs">Priority</option><option value="most">Most repeated</option><option value="least">Least repeated</option><option value="bank">Bank order</option></select></label><div id="question-list"></div></details></section></div>';
}
function renderQuestionList(){
 const stats=questionStats();let rows=bank.filter(q=>dashboardCategory==='all'||q.c===+dashboardCategory).map(q=>({q,s:stats.get(String(q.id))})).filter(x=>dashboardFilter==='all'||statusOf(x.s)===dashboardFilter);
 const priority={review:0,unseen:1,learning:2,learned:3};if(dashboardSort==='needs')rows.sort((a,b)=>priority[statusOf(a.s)]-priority[statusOf(b.s)]||(a.s?.n||0)-(b.s?.n||0));else if(dashboardSort==='most')rows.sort((a,b)=>(b.s?.n||0)-(a.s?.n||0));else if(dashboardSort==='least')rows.sort((a,b)=>(a.s?.n||0)-(b.s?.n||0));
 $('#question-list').innerHTML='<p class="muted">'+rows.length+' questions</p>'+rows.map(({q,s})=>'<div class="question-stat"><p class="muted">'+esc(CATEGORIES[q.c])+'</p><strong>'+esc(q.q)+'</strong><p>'+esc(q.a)+'</p><div class="row"><span class="state-tag '+statusOf(s)+'">'+statusLabel[statusOf(s)]+'</span><small>'+(s?s.n+' attempts · '+s.correct+'/'+s.n+' correct · '+(s.seconds/s.n).toFixed(1)+'s avg':'0 attempts')+'</small></div></div>').join('');
}
function wireDashboard(open=false){
 const det=$('#question-details');if(!det)return;det.open=open;
 for(const [id,value,setter] of [['#dash-filter',dashboardFilter,v=>dashboardFilter=v],['#dash-category',dashboardCategory,v=>dashboardCategory=v],['#dash-sort',dashboardSort,v=>dashboardSort=v]]){const el=$(id);el.value=value;el.onchange=e=>{setter(e.target.value);renderQuestionList()}}
 if(open)renderQuestionList();det.ontoggle=()=>{if(det.open)renderQuestionList()};
}
function practiceSelection(){
 const items=shuffle(eligible()),stats=questionStats();
 if(settings.priority==='unseen')items.sort((a,b)=>(stats.get(String(a.id))?.n||0)-(stats.get(String(b.id))?.n||0));
 if(settings.priority==='review'){const rank={review:0,unseen:1,learning:2,learned:3};items.sort((a,b)=>rank[statusOf(stats.get(String(a.id)))]-rank[statusOf(stats.get(String(b.id)))])}
 return items.slice(0,settings.count);
}

function eligible(){return bank.filter(x=>settings.cats.includes(x.c))}
function home(){
 clearTimeout(advance);phase='home';renderAccount();
 app.innerHTML='<section><div class="row"><h3 style="margin:0">Categories</h3><small>'+bank.length+' exercises</small></div><div class="foot"><button id="all">Select all</button><button id="none">Clear</button></div>'+CATEGORIES.map((c,i)=>'<label class="category"><input type="checkbox" data-c="'+i+'" '+(settings.cats.includes(i)?'checked':'')+'><span>'+esc(c)+'</span><small>'+bank.filter(x=>x.c===i).length+'</small></label>').join('')+'<div class="settings" style="margin-top:16px"><label>Questions<select id="count">'+[15,16,17,18,19,20].map(n=>'<option '+(n===settings.count?'selected':'')+'>'+n+'</option>').join('')+'</select></label><label>Options<select id="opts">'+[3,4,5].map(n=>'<option '+(n===settings.opts?'selected':'')+'>'+n+'</option>').join('')+'</select></label></div><label class="priority">Practice order<select id="priority"><option value="random">Random mix</option><option value="unseen">Least practiced first</option><option value="review">Needs review first</option></select></label><p class="muted" id="available"></p><button class="primary wide" id="start">Start practice</button></section>'+dashboardHTML()+historyHTML()+'<details><summary class="muted">Tools & backup</summary><div class="foot"><button id="edit">Edit bank</button><button id="export">Export backup</button><button id="import">Import backup</button><input type="file" id="file" hidden accept=".json"></div></details>';
 const update=()=>{const n=eligible().length;$('#available').textContent=n>=settings.count?n+' available · '+settings.count+' per cycle':n+' available — select more categories or fewer questions.';$('#start').disabled=n<settings.count;write('recall-settings',settings)};
 document.querySelectorAll('[data-c]').forEach(e=>e.onchange=()=>{settings.cats=[...document.querySelectorAll('[data-c]:checked')].map(x=>+x.dataset.c);update()});
 $('#all').onclick=()=>{settings.cats=[0,1,2,3,4];home()};$('#none').onclick=()=>{settings.cats=[];home()};$('#count').onchange=e=>{settings.count=+e.target.value;update()};$('#opts').onchange=e=>{settings.opts=+e.target.value;update()};
 $('#priority').value=settings.priority;$('#priority').onchange=e=>{settings.priority=e.target.value;update()};wireDashboard();$('#start').onclick=()=>begin(practiceSelection());$('#edit').onclick=editor;$('#export').onclick=exportBackup;$('#import').onclick=()=>$('#file').click();$('#file').onchange=importBackup;update();
}
function begin(items){if(!items.length)return;round=shuffle(items);idx=0;errors=[];attempts=[];correct=0;elapsed=0;phase='quiz';renderAccount();question()}
function question(){
 locked=false;const q=round[idx];opts=shuffle([q.a,...shuffle(q.d).slice(0,settings.opts-1)]);
 app.innerHTML='<section><div class="row"><small>'+esc(CATEGORIES[q.c])+'</small><strong id="clock">'+fmt(elapsed)+'</strong></div><progress max="'+round.length+'" value="'+idx+'"></progress><div class="row"><small>Question '+(idx+1)+' / '+round.length+'</small><small>'+correct+' correct</small></div><h2>'+esc(q.q)+'</h2><p class="muted">Choose the natural, grammatically correct response.</p>'+opts.map((o,i)=>'<button class="option" data-o="'+i+'"><b>'+(i+1)+'.</b><span>'+esc(o)+'</span></button>').join('')+'<p id="feedback" aria-live="polite"></p><button id="exit">Exit cycle</button></section>';
 document.querySelectorAll('[data-o]').forEach(e=>e.onclick=()=>answer(+e.dataset.o));$('#exit').onclick=home;started=performance.now();
}
function answer(i){
 if(phase!=='quiz'||locked||!opts[i])return;const seconds=Math.min((performance.now()-started)/1000,86399);elapsed+=seconds;locked=true;const q=round[idx],ok=opts[i]===q.a;attempts.push({id:q.id,ok,seconds:Math.round(seconds*1000)/1000});if(ok)correct++;else errors.push(q);
 document.querySelectorAll('[data-o]').forEach(e=>{e.disabled=true;const n=+e.dataset.o;if(opts[n]===q.a)e.classList.add('good');else if(n===i)e.classList.add('bad')});$('#feedback').textContent=ok?'Correct':(q.g||('Correct answer: '+q.a));
 advance=setTimeout(()=>{idx++;idx===round.length?finish():question()},ok?250:1800);
}
function finish(){
 phase='result';const r={id:uuid(),completed_at:new Date().toISOString(),question_count:round.length,correct_count:correct,answer_seconds:Math.min(elapsed,86399),categories:[...new Set(round.map(q=>q.c))],attempts:attempts.slice()};
 if(user)pending.push(r);merge([r]);if(user)sync();renderAccount();const p=Math.round(correct/round.length*100);
 app.innerHTML='<section><h2>'+(p===100?'Perfect cycle!':'Cycle completed')+'</h2><div class="metrics">'+[[p+'%','Accuracy'],[fmt(elapsed),'Answer time'],[(elapsed/round.length).toFixed(1)+'s','Per answer']].map(([v,l])=>'<div><div class="metric">'+v+'</div><small>'+l+'</small></div>').join('')+'</div><p class="muted">'+correct+' / '+round.length+' correct</p><div class="actions"><button class="primary" id="repeat">Repeat same cycle</button><button id="retry" '+(errors.length?'':'disabled')+'>Retry errors ('+errors.length+')</button><button id="new">Back to home</button></div>'+errors.map(q=>'<div class="review"><p class="muted">'+esc(q.q)+'</p><p>'+esc(q.a)+'</p>'+(q.g?'<p class="muted">'+esc(q.g)+'</p>':'')+'</div>').join('')+'</section>'+historyHTML();
 $('#repeat').onclick=()=>begin(round);$('#retry').onclick=()=>begin(errors);$('#new').onclick=home;
}
function editor(){phase='edit';renderAccount();app.innerHTML='<section><h2>Question bank</h2><p class="muted">Edit JSON records: id, c (0–4), q, a, d (four distinct distractors). Local overrides stay on this device; reset to receive published updates.</p><textarea id="data"></textarea><p id="editor-msg" class="muted"></p><div class="foot"><button class="primary" id="save">Save changes</button><button id="reset">Use published bank</button><button id="cancel">Cancel</button></div></section>';$('#data').value=JSON.stringify(bank,null,2);$('#cancel').onclick=home;$('#reset').onclick=()=>{bank=window.TRAINER_BANK;write('recall-bank-custom',null);home()};$('#save').onclick=()=>{try{const b=JSON.parse($('#data').value);if(!validBank(b))throw Error();bank=b;write('recall-bank-custom',b);home()}catch{$('#editor-msg').textContent='Invalid bank. Check IDs and four distinct distractors.'}}}
function exportBackup(){const u=URL.createObjectURL(new Blob([JSON.stringify({bank,history},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='english-recall-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
async function importBackup(e){try{const b=JSON.parse(await e.target.files[0].text());if(!validBank(b.bank)||!Array.isArray(b.history))throw Error();const rows=b.history.map(r=>validRow(r)?r:null);if(rows.some(r=>!r))throw Error();const known=new Set([...history,...pending].map(r=>r.id));if(user)pending.push(...rows.filter(r=>!known.has(r.id)));bank=b.bank;write('recall-bank-custom',bank);merge(rows);home();if(user)sync()}catch{$('#message').textContent='Invalid backup; original data unchanged.'}}
setInterval(()=>{if(phase==='quiz'&&$('#clock'))$('#clock').textContent=fmt(elapsed+(locked?0:(performance.now()-started)/1000))},100);
document.addEventListener('keydown',e=>{if(phase==='quiz'&&/^[1-5]$/.test(e.key)){e.preventDefault();answer(+e.key-1)}});
window.addEventListener('online',()=>sync());document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sync()});setInterval(()=>{if(user&&phase!=='quiz')sync()},60000);
loadHistory();
if(legacy?.history?.length&&!read('recall-legacy-imported',false)){const rows=legacy.history.filter(r=>Number.isInteger(r.n)&&r.n>0&&r.n<=20&&Number.isFinite(r.p)&&r.p>=0&&r.p<=100&&Number.isFinite(r.t)&&r.t>=0&&r.t<86400).map(r=>({id:uuid(),completed_at:new Date().toISOString(),question_count:r.n,correct_count:Math.round(r.p*r.n/100),answer_seconds:r.t,categories:[]}));merge(rows);write('recall-legacy-imported',true)}
home();
if(client){client.auth.onAuthStateChange((_event,session)=>setTimeout(()=>setUser(session?.user||null),0));client.auth.getSession().then(({data})=>setUser(data.session?.user||null)).catch(()=>setSync('Cloud unavailable. Local practice is ready.'))}else setSync('Cloud unavailable. Local practice is ready.');
