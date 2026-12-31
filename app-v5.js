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
if(![0,2,3,5].includes(settings.distractorsV5))settings.distractorsV5=0;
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
  if(user?.id!==id)return;merge(all);setSync(pending.length?'New result waiting to sync.':'All saved cycles synced.');refreshHistory();
 }catch(err){if(user?.id===id)setSync('Sync pending — results saved on this device. Retry when online.')}
 finally{syncing=false;if(syncAgain){syncAgain=false;sync()}}
}
function plannedCount(r){const n=r.attempts?.[0]?.planned_count;return Number.isInteger(n)&&n>=r.question_count&&n<=20?n:r.question_count}
function historyHTML(){return '<div id="history">'+(history.length?'<section><h3>History · '+history.length+' saved cycles</h3><table><thead><tr><th>Date</th><th>Mode</th><th>Answered</th><th>Score</th><th>Time</th><th>Avg.</th></tr></thead><tbody>'+history.slice(0,30).map(r=>'<tr><td>'+esc(new Date(r.completed_at).toLocaleDateString(undefined,{month:'short',day:'numeric'}))+'</td><td>'+(r.attempts?.some(a=>a.mode==='compose')?'Build':'Choice')+'</td><td>'+r.question_count+'/'+plannedCount(r)+'</td><td>'+Math.round(100*r.correct_count/r.question_count)+'%</td><td>'+fmt(r.answer_seconds)+'</td><td>'+(r.answer_seconds/r.question_count).toFixed(1)+'s</td></tr>').join('')+'</tbody></table></section>':'')+'</div>'}
function refreshHistory(){const h=$('#history');if(h)h.outerHTML=historyHTML();const d=$('#dashboard');if(d){const open=$('#question-details')?.open;d.outerHTML=dashboardHTML();wireDashboard(open)}}
let dashboardFilter='all',dashboardCategory='all',dashboardSort='needs';
function questionStats(rows=history,mode='all'){
 const stats=new Map(),revisions=new Map(bank.map(q=>[String(q.id),q.revision||1]));
 for(const r of [...rows].sort((a,b)=>a.completed_at.localeCompare(b.completed_at)||a.id.localeCompare(b.id))){
  for(const a of r.attempts||[]){
   if(mode==='compose'&&(a.mode!=='compose'||(a.revision||1)!==(revisions.get(String(a.id))||1)))continue;
   const key=String(a.id);let s=stats.get(key);if(!s){s={n:0,correct:0,streak:0,seconds:0,last:false,retries:0,repaired:0,errorTypes:{}};stats.set(key,s)}
   s.n++;s.correct+=a.ok?1:0;s.streak=a.ok?s.streak+1:0;s.seconds+=a.seconds;s.last=a.ok;s.retries+=Number.isInteger(a.retries)?a.retries:0;s.repaired+=a.repaired?1:0;for(const t of Array.isArray(a.error_types)?a.error_types:[])if(ERROR_LABELS[t])s.errorTypes[t]=(s.errorTypes[t]||0)+1;
  }
 }
 return stats;
}
const statusOf=s=>!s?'unseen':s.streak>=3?'learned':s.last?'learning':'review';
const statusLabel={unseen:'Not composed',learned:'3+ correct in a row',learning:'Practicing',review:'Needs review'};
function dashboardHTML(){
 const stats=questionStats(history,'compose'),items=bank.map(q=>({q,s:stats.get(String(q.id))}));
 const previous=history.filter(r=>!r.attempts?.some(a=>a.mode==='compose')).length;
 const seen=items.filter(x=>x.s).length, learned=items.filter(x=>statusOf(x.s)==='learned').length, review=items.filter(x=>statusOf(x.s)==='review').length;
 const composed=history.flatMap(r=>(r.attempts||[]).filter(a=>a.mode==='compose')),total=composed.length,correctTotal=composed.filter(a=>a.ok).length,secs=composed.reduce((n,a)=>n+a.seconds,0),totalAll=history.reduce((n,r)=>n+r.question_count,0),err=Object.entries(errorProfile()).sort((a,b)=>b[1]-a[1]);
 
 return '<div id="dashboard"><section><div class="row"><h2 style="margin:0">Practice dashboard</h2><small>'+history.length+' saved cycles</small></div><div class="dash-metrics">'+
 [[seen+'/'+bank.length,'Current phrases composed'],[bank.length-seen,'Not composed'],[learned,'3+ in a row'],[review,'Needs review'],[total,'Composition attempts'],[total?Math.round(correctTotal/total*100)+'%':'—','First-attempt accuracy'],[total?(secs/total).toFixed(1)+'s':'—','Avg. build time'],[totalAll,'All answers']].map(([v,l])=>'<div><div class="metric">'+v+'</div><small>'+l+'</small></div>').join('')+
 '</div><div class="coverage"><div class="row"><strong>Current phrase coverage</strong><small>'+Math.round(seen/bank.length*100)+'%</small></div><progress max="'+bank.length+'" value="'+seen+'"></progress>'+
 CATEGORIES.map((c,i)=>{const all=items.filter(x=>x.q.c===i),n=all.filter(x=>x.s).length;return '<div class="row coverage-row"><small>'+esc(c)+'</small><small>'+n+'/'+all.length+'</small></div><progress max="'+Math.max(all.length,1)+'" value="'+n+'"></progress>'}).join('')+
 '</div>'+(bank.some(q=>q.revision>1)&&history.length?'<p class="muted">Simplified phrases start a new mastery streak. Earlier attempts remain in your history and totals.</p>':'')+(err.length?'<div class="error-summary"><strong>Most frequent errors</strong>'+err.map(([k,n])=>'<div class="row coverage-row"><small>'+esc(ERROR_LABELS[k])+'</small><strong>'+n+'</strong></div>').join('')+'</div>':'')+(previous?'<p class="muted">'+previous+' earlier selection cycle'+(previous===1?'':'s')+' preserved in history. Composition mastery and timing are measured separately.</p>':'')+'<details id="question-details"><summary>View all questions and repetitions</summary><div class="settings" style="margin-top:12px"><label>Status<select id="dash-filter"><option value="all">All questions</option><option value="unseen">Not composed</option><option value="review">Needs review</option><option value="learning">Practicing</option><option value="learned">3+ in a row</option></select></label><label>Category<select id="dash-category"><option value="all">All categories</option>'+CATEGORIES.map((c,i)=>'<option value="'+i+'">'+esc(c)+'</option>').join('')+'</select></label></div><label class="dash-sort">Sort by <select id="dash-sort"><option value="needs">Priority</option><option value="most">Most repeated</option><option value="least">Least repeated</option><option value="bank">Bank order</option></select></label><div id="question-list"></div></details></section></div>';
}
function renderQuestionList(){
 const stats=questionStats(history,'compose'),allStats=questionStats();let rows=bank.filter(q=>dashboardCategory==='all'||q.c===+dashboardCategory).map(q=>({q,s:stats.get(String(q.id))})).filter(x=>dashboardFilter==='all'||statusOf(x.s)===dashboardFilter);
 const priority={review:0,unseen:1,learning:2,learned:3};if(dashboardSort==='needs')rows.sort((a,b)=>priority[statusOf(a.s)]-priority[statusOf(b.s)]||(a.s?.n||0)-(b.s?.n||0));else if(dashboardSort==='most')rows.sort((a,b)=>(b.s?.n||0)-(a.s?.n||0));else if(dashboardSort==='least')rows.sort((a,b)=>(a.s?.n||0)-(b.s?.n||0));
 $('#question-list').innerHTML='<p class="muted">'+rows.length+' questions</p>'+rows.map(({q,s})=>'<div class="question-stat"><p class="muted">'+esc(CATEGORIES[q.c])+'</p><strong>'+esc(q.q)+'</strong><p>'+esc(q.a)+'</p><div class="row"><span class="state-tag '+statusOf(s)+'">'+statusLabel[statusOf(s)]+'</span><small>'+(s?s.n+' builds · '+s.correct+'/'+s.n+' first try · '+(s.seconds/s.n).toFixed(1)+'s avg':'0 builds')+' · '+(allStats.get(String(q.id))?.n||0)+' total attempts'+(s?.retries?' · '+s.retries+' rebuilds':'')+'</small></div>'+(s&&Object.keys(s.errorTypes).length?'<p class="muted">Errors: '+Object.entries(s.errorTypes).sort((a,b)=>b[1]-a[1]).map(([k,n])=>esc(ERROR_LABELS[k])+' ('+n+')').join(' · ')+'</p>':'')+'</div>').join('');
}
function wireDashboard(open=false){
 const det=$('#question-details');if(!det)return;det.open=open;
 for(const [id,value,setter] of [['#dash-filter',dashboardFilter,v=>dashboardFilter=v],['#dash-category',dashboardCategory,v=>dashboardCategory=v],['#dash-sort',dashboardSort,v=>dashboardSort=v]]){const el=$(id);el.value=value;el.onchange=e=>{setter(e.target.value);renderQuestionList()}}
 if(open)renderQuestionList();det.ontoggle=()=>{if(det.open)renderQuestionList()};
}
function practiceSelection(){
 const items=shuffle(eligible()),stats=questionStats(history,'compose');
 if(settings.priority==='unseen')items.sort((a,b)=>(stats.get(String(a.id))?.n||0)-(stats.get(String(b.id))?.n||0));
 if(settings.priority==='review'){const rank={review:0,unseen:1,learning:2,learned:3};items.sort((a,b)=>rank[statusOf(stats.get(String(a.id)))]-rank[statusOf(stats.get(String(b.id)))])}
 return items.slice(0,settings.count);
}

function eligible(){return bank.filter(x=>settings.cats.includes(x.c))}
function home(){
 clearTimeout(advance);phase='home';renderAccount();
 app.innerHTML='<section><div class="row"><h3 style="margin:0">Categories</h3><small>'+bank.length+' exercises</small></div><div class="foot"><button id="all">Select all</button><button id="none">Clear</button></div>'+CATEGORIES.map((c,i)=>'<label class="category"><input type="checkbox" data-c="'+i+'" '+(settings.cats.includes(i)?'checked':'')+'><span>'+esc(c)+'</span><small>'+bank.filter(x=>x.c===i).length+'</small></label>').join('')+'<div class="settings" style="margin-top:16px"><label>Questions<select id="count">'+[15,16,17,18,19,20].map(n=>'<option '+(n===settings.count?'selected':'')+'>'+n+'</option>').join('')+'</select></label><label>Distractors<select id="opts">'+[0,2,3,5].map(n=>'<option value="'+n+'" '+(n===settings.distractorsV5?'selected':'')+'>'+(n===0?'Off':n)+'</option>').join('')+'</select></label></div><label class="priority">Practice order<select id="priority"><option value="random">Random mix</option><option value="unseen">Least practiced first</option><option value="review">Needs review first</option></select></label><p class="muted" id="available"></p><button class="primary wide" id="start">Start composition</button></section>'+dashboardHTML()+historyHTML()+'<details><summary class="muted">Tools & backup</summary><div class="foot"><button id="edit">Edit bank</button><button id="export">Export backup</button><button id="import">Import backup</button><input type="file" id="file" hidden accept=".json"></div></details>';
 const update=()=>{const n=eligible().length;$('#available').textContent=n>=settings.count?n+' available · '+settings.count+' per cycle':n+' available — select more categories or fewer questions.';$('#start').disabled=n<settings.count;write('recall-settings',settings)};
 document.querySelectorAll('[data-c]').forEach(e=>e.onchange=()=>{settings.cats=[...document.querySelectorAll('[data-c]:checked')].map(x=>+x.dataset.c);update()});
 $('#all').onclick=()=>{settings.cats=[0,1,2,3,4];home()};$('#none').onclick=()=>{settings.cats=[];home()};$('#count').onchange=e=>{settings.count=+e.target.value;update()};$('#opts').onchange=e=>{settings.distractorsV5=+e.target.value;update()};
 $('#priority').value=settings.priority;$('#priority').onchange=e=>{settings.priority=e.target.value;update()};wireDashboard();$('#start').onclick=()=>begin(practiceSelection());$('#edit').onclick=editor;$('#export').onclick=exportBackup;$('#import').onclick=()=>$('#file').click();$('#file').onchange=importBackup;update();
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
 const counts={};for(const r of rows)for(const a of r.attempts||[]){if(a.mode!=='compose'||(questionId!==null&&String(a.id)!==String(questionId)))continue;for(const t of Array.isArray(a.error_types)?a.error_types:[])if(ERROR_LABELS[t])counts[t]=(counts[t]||0)+1}return counts;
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
let tiles=[],picked=[],focusId=null,buildMode='first',lastCheck=null,variantIndex=0,activePrompt='',targetWords=[],compositionStart=0;
const pickedTokens=()=>picked.map(id=>tiles.find(t=>t.id===id)).filter(Boolean);
function begin(items){if(!items.length)return;round=shuffle(items);idx=0;errors=[];attempts=[];correct=0;elapsed=0;phase='quiz';renderAccount();question()}
function question(){
 locked=false;buildMode='first';lastCheck=null;picked=[];focusId=null;
 const q=round[idx];targetWords=wordTokens(q.a);const prompts=[q.q,...(Array.isArray(q.variants)?q.variants.filter(x=>typeof x==='string'&&x.trim()):[])];
 variantIndex=(questionStats(history,'compose').get(String(q.id))?.n||0)%prompts.length;activePrompt=prompts[variantIndex];
 tiles=makePool(q,settings.distractorsV5,errorProfile(),errorProfile(history,q.id));renderQuestion();compositionStart=performance.now();started=compositionStart;
}
function renderQuestion(){
 const q=round[idx];
 app.innerHTML='<section class="quiz-shell"><div class="row"><small>'+esc(CATEGORIES[q.c])+'</small><strong id="clock">'+fmt(elapsed)+'</strong></div><progress max="'+round.length+'" value="'+attempts.length+'"></progress><div class="row"><small>Question '+(idx+1)+' / '+round.length+'</small><small>'+correct+' correct</small></div><h2>'+esc(activePrompt)+'</h2><div class="builder"><div class="row"><strong>Build your answer</strong><small id="word-count"></small></div><div id="sentence" class="sentence" aria-label="Your sentence"></div><div id="edit-controls" class="edit-controls"></div><div class="row bank-heading"><strong>Available words</strong><small>'+(settings.distractorsV5?settings.distractorsV5+' distractors':'No distractors')+'</small></div><div id="word-bank" class="word-bank" aria-label="Available words"></div><div id="feedback" aria-live="polite"></div><div id="quiz-actions" class="actions"></div></div><div class="foot"><button id="exit">Save &amp; exit</button></div></section>';
 $('#exit').onclick=()=>{if(attempts.length)finish();else home()};renderBuilder();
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
  f.innerHTML=buildMode==='retry'?'<p class="muted">Rebuild the answer. This retry won’t change your first-attempt score or time.</p>':'';
  actions.innerHTML='<button class="primary wide" id="check-answer" '+(!picked.length?'disabled':'')+'>Check answer</button>';$('#check-answer').onclick=checkAnswer;
 }else{
  const {ok,types}=lastCheck;
  f.innerHTML='<div class="answer-feedback '+(ok?'pass':'revise')+'"><strong>'+(ok?'Correct!':'Different from the target')+'</strong><p class="target-answer">'+esc(q.a)+'</p>'+(types.length?'<div class="error-tags">'+types.map(t=>'<span class="state-tag review">'+esc(ERROR_LABELS[t])+'</span>').join('')+'</div>':'')+(q.g?'<p class="muted">'+esc(q.g)+'</p>':'')+(buildMode==='retry'&&ok?'<small>Reconstructed correctly. First-attempt result unchanged.</small>':'')+(!ok&&types.includes('order')?'<small>Other natural word orders can be valid; this exercise measures recall of the target phrase.</small>':'')+'</div>';
  actions.innerHTML=(!ok?'<button id="rebuild">Rebuild this sentence</button>':'')+'<button class="primary wide" id="next-question">'+(idx===round.length-1?'Finish cycle':'Next')+'</button>';
  if($('#rebuild'))$('#rebuild').onclick=rebuild;
  $('#next-question').onclick=()=>{if(!locked)return;idx++;if(idx===round.length)finish();else question()};
 }
}
function moveWord(delta){const i=picked.indexOf(focusId),j=i+delta;if(i<0||j<0||j>=picked.length)return;[picked[i],picked[j]]=[picked[j],picked[i]];renderBuilder()}
function checkAnswer(){
 if(phase!=='quiz'||locked||!picked.length)return;
 const q=round[idx],result=classifySelection(targetWords,pickedTokens());locked=true;lastCheck=result;focusId=null;
 if(buildMode==='first'){
  const seconds=Math.min((performance.now()-compositionStart)/1000,86399);elapsed+=seconds;
  attempts.push({id:q.id,ok:result.ok,seconds:Math.round(seconds*1000)/1000,mode:'compose',error_types:result.types,variant:variantIndex,revision:q.revision||1,planned_count:round.length,distractors:settings.distractorsV5,retries:0,repaired:false});
  if(result.ok)correct++;else errors.push(q);
 }else{const a=attempts[idx];a.retries++;if(result.ok)a.repaired=true}
 renderBuilder();const progress=$('.quiz-shell progress');if(progress)progress.value=attempts.length;const clock=$('#clock');if(clock)clock.textContent=fmt(elapsed);
}
function rebuild(){if(!locked||lastCheck?.ok)return;locked=false;buildMode='retry';lastCheck=null;picked=[];focusId=null;tiles=shuffle(tiles);renderBuilder()}

function finish(){
 if(phase!=='quiz')return;
 const n=attempts.length;if(!n){home();return}
 phase='result';const planned=round.length,partial=n<planned;
 const r={id:uuid(),completed_at:new Date().toISOString(),question_count:n,correct_count:correct,answer_seconds:Math.min(elapsed,86399),categories:[...new Set(round.slice(0,n).map(q=>q.c))],attempts:attempts.slice()};
 if(user)pending.push(r);merge([r]);if(user)sync();renderAccount();const p=Math.round(correct/n*100);
 app.innerHTML='<section><h2>'+(partial?'Progress saved':p===100?'Perfect cycle!':'Cycle completed')+'</h2><p><strong>'+n+' / '+planned+' answered</strong>'+(partial?' · '+(planned-n)+' unanswered':'')+'</p><div class="metrics">'+[[p+'%','First try'],[fmt(elapsed),'Build time'],[(elapsed/n).toFixed(1)+'s','Per answer']].map(([v,l])=>'<div><div class="metric">'+v+'</div><small>'+l+'</small></div>').join('')+'</div><p class="muted">'+correct+' / '+n+' correct on first attempt'+(partial?' · Unanswered questions are not counted.':'')+'</p>'+(attempts.some(a=>a.retries)?'<p class="muted">'+attempts.filter(a=>a.repaired).length+' sentences reconstructed correctly · '+attempts.reduce((n,a)=>n+a.retries,0)+' rebuild attempts</p>':'')+'<div class="actions"><button class="primary" id="new">Back to home</button><button id="repeat">Repeat same cycle</button><button id="retry" '+(errors.length?'':'disabled')+'>Retry errors ('+errors.length+')</button></div>'+errors.map(q=>'<div class="review"><p class="muted">'+esc(q.q)+'</p><p>'+esc(q.a)+'</p>'+(q.g?'<p class="muted">'+esc(q.g)+'</p>':'')+'</div>').join('')+'</section>'+historyHTML();
 $('#repeat').onclick=()=>begin(round);$('#retry').onclick=()=>begin(errors);$('#new').onclick=home;
}
function editor(){phase='edit';renderAccount();app.innerHTML='<section><h2>Question bank</h2><p class="muted">Edit JSON records: id, c (0–4), q, a, d (four distinct distractors). Optional: variants (alternate prompts) and wordDistractors (word, type). Local overrides stay on this device; reset to receive published updates.</p><textarea id="data"></textarea><p id="editor-msg" class="muted"></p><div class="foot"><button class="primary" id="save">Save changes</button><button id="reset">Use published bank</button><button id="cancel">Cancel</button></div></section>';$('#data').value=JSON.stringify(bank,null,2);$('#cancel').onclick=home;$('#reset').onclick=()=>{bank=window.TRAINER_BANK;write('recall-bank-custom',null);home()};$('#save').onclick=()=>{try{const b=JSON.parse($('#data').value);if(!validBank(b))throw Error();bank=b;write('recall-bank-custom',b);home()}catch{$('#editor-msg').textContent='Invalid bank. Check IDs and four distinct distractors.'}}}
function exportBackup(){const u=URL.createObjectURL(new Blob([JSON.stringify({bank,history},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='english-recall-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
async function importBackup(e){try{const b=JSON.parse(await e.target.files[0].text());if(!validBank(b.bank)||!Array.isArray(b.history))throw Error();const rows=b.history.map(r=>validRow(r)?r:null);if(rows.some(r=>!r))throw Error();const known=new Set([...history,...pending].map(r=>r.id));if(user)pending.push(...rows.filter(r=>!known.has(r.id)));bank=b.bank;write('recall-bank-custom',bank);merge(rows);home();if(user)sync()}catch{$('#message').textContent='Invalid backup; original data unchanged.'}}
setInterval(()=>{if(phase==='quiz'&&$('#clock'))$('#clock').textContent=fmt(elapsed+(!locked&&buildMode==='first'?(performance.now()-compositionStart)/1000:0))},100);

window.addEventListener('online',()=>sync());document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sync()});setInterval(()=>{if(user&&phase!=='quiz')sync()},60000);
loadHistory();
if(legacy?.history?.length&&!read('recall-legacy-imported',false)){const rows=legacy.history.filter(r=>Number.isInteger(r.n)&&r.n>0&&r.n<=20&&Number.isFinite(r.p)&&r.p>=0&&r.p<=100&&Number.isFinite(r.t)&&r.t>=0&&r.t<86400).map(r=>({id:uuid(),completed_at:new Date().toISOString(),question_count:r.n,correct_count:Math.round(r.p*r.n/100),answer_seconds:r.t,categories:[]}));merge(rows);write('recall-legacy-imported',true)}
home();
if(client){client.auth.onAuthStateChange((_event,session)=>setTimeout(()=>setUser(session?.user||null),0));client.auth.getSession().then(({data})=>setUser(data.session?.user||null)).catch(()=>setSync('Cloud unavailable. Local practice is ready.'))}else setSync('Cloud unavailable. Local practice is ready.');
