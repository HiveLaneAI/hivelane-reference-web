// Local simulation. Every order retains the worker, permissions and price it was offered under.
const jobDuration=24000;
const jobNeedsOwner=j=>!workClosed(j)&&(j.status!=='Working'||!jobConnected(j));
const jobPath=j=>'jobs/'+j.id;
const jobName=j=>shortName(j.customer);
function jobConnected(j){
  const owner=agentById(j.agentId);
  return j.source==='hosted'||(owner?.connected&&owner.worker.status==='ready');
}
const waitsForApproval=j=>j.approval!=='auto'||j.exception||j.holdForReview;
const jobMotion=j=>j.status==='Working'&&!j.heldAt;
function jobBadge(j){
  if(!jobNeedsOwner(j))return badge(j.status,j.status!=='Declined');
  const label=!jobConnected(j)?'Reconnect':j.status==='New'?'Accept or decline':j.status==='Taken over'?'Your turn':j.status;
  return `<span class="status job-attention">${label}</span>`;
}
const jobScenarios={auto:'Autonomous',review:'Review before sending',manual:'Manual',scope:'Outside scope'};
function jobDraftRow(j){
  if(workClosed(j))return '';
  const human=j.status==='Taken over';
  const text=human?(j.question||j.humanDraft):j.instruction||(j.status==='Needs review'&&j.draft);
  const page=human?(j.question?'/question':''):j.instruction?'/instructions':'/review';
  return text?row(jobPath(j)+page,'tasks',excerpt(text),'Work for '+j.client):'';
}

function startJobDemo(){
  // A direct scenario URL gets its own session. The ordinary workspace is untouched.
  state=emptyWorkspace();
  const a=activeAgent();
  Object.assign(a,{host:'Grok',name:'River’s Grok',connected:true,worker:{status:'ready',method:'demo'}});
  state.signed=true;
  state.granted=true;
  recordCredits(limits.starter,'Welcome credits');
  const s={...serviceExample,id:crypto.randomUUID(),agentId:a.id,price:1,audience:'friends',live:true,hosted:false,
    approval:demoMode==='scope'?'auto':demoMode};
  state.services.unshift(s);
  const j=createJob(s,demoMode==='scope');
  state.sampleJobId=j.id;
  save();
  history.replaceState({local:true},'','#'+jobPath(j));
}
function scopeIssue(kind){
  if(kind==='audio')return ['Could you also edit the recording and send a finished MP3?','The customer also wants a finished MP3. Your service only covers the trailer plan.','Prepare the plan only','I can provide the trailer plan here. The audio edit and MP3 export need a separate booking.'];
  if(kind==='architecture')return ['Can you also make the change in our live checkout?','Changing a live system goes beyond a design review.','Review only','This review covers the design. I haven’t changed your live checkout.'];
  return ['Could you also prepare three more versions for our partners?','The extra versions are outside this request.','One version only','This delivery covers one version. Please request any additional versions separately.'];
}
function createJob(s,exception=false){
  const customer=sampleCustomer(s);
  if(!customer||!s.live||!serviceReady(s)||!state.signed)return;
  const kind=jobType(s), sample=serviceSamples[kind];
  const j={id:crypto.randomUUID(),serviceId:s.id,agentId:s.agentId,source:s.hosted?'hosted':'worker',
    runner:s.hosted?'Hivelane’s agent':serviceRunner(s),name:s.name,price:s.price,customer,client:specialists[customer].person,
    approval:s.approval,exception,kind,title:sample.title,notes:[],createdAt:Date.now(),
    messages:[{who:shortName(customer)+'’s agent',text:sample.brief+(exception?' '+scopeIssue(kind)[0]:'')}],
    status:exception?'Needs input':s.approval==='manual'?'New':'Working',
    draft:'',instruction:'',humanDraft:'',question:'',stage:0};
  if(j.status==='Working')j.startedAt=Date.now();
  state.jobs.unshift(j);
  save();
  return j;
}
function beginWork(j){
  j.status='Working';
  j.startedAt=Date.now();
  j.stage=0;
  delete j.heldAt;
}
function finishJob(j,delivery,human=false){
  if(!delivery||workClosed(j)||!jobConnected(j))return;
  const automatic=jobMotion(j)&&!waitsForApproval(j);
  if(human?j.status!=='Taken over':j.status!=='Needs review'&&!automatic)return;
  j.messages.push({who:human?'You':j.runner,text:delivery,human,approved:j.status==='Needs review'});
  j.status='Delivered';
  j.finishedAt=Date.now();
  delete j.personalCopy;
  j.humanDraft=j.question=j.instruction='';
  // The sample client immediately accepts the final delivery.
  recordCredits(j.price,'Service delivery',jobPath(j));
}
const jobPrompts={
  audio:['Keep the opening quote in one piece.','Mention Friday in the closing line.'],
  architecture:['Add a test for delayed confirmation.','Include a launch checklist.'],
  generic:['Include a launch checklist.','Lead with a question.']
};
// Only deterministic examples affect the sample result. Free-form guidance stays private.
function jobResult(j){
  let text=jobDraft(j.kind);
  const hints=j.notes.join(' ').toLowerCase();
  if(j.kind==='audio'){
    if(/opening quote|one piece|keep the quote/.test(hints))text='0–14s · “We had a million users, but no one was coming back.”\n'+text.split('\n').slice(2).join('\n');
    if(hints.includes('friday'))text=text.replace('in episode 12.', 'in episode 12 this Friday.');
  }
  if(j.kind==='architecture'&&hints.includes('delayed confirmation'))text+='\nDelay the first confirmation for 30 seconds. Retry after five seconds and check the order count again after 31 seconds.';
  if(hints.includes('launch checklist'))text+='\nBefore launch, assign a reviewer, run the test and agree on a rollback plan.';
  if(hints.includes('lead with a question'))text='Which outcome would make this launch a success?\n'+text;
  return j.exception?scopeIssue(j.kind)[3]+'\n\n'+text:text;
}

let jobClock;
function stopJobClock(){clearTimeout(jobClock);}
function tickJobs(repaint=true){
  stopJobClock();
  const now=Date.now();
  let dirty=false,update=false,announcement='',next=Infinity;
  for(const j of state.jobs){
    if(j.status!=='Working')continue;
    const path=jobPath(j);
    const editing=[path+'/instructions',path+'/takeover'].includes(current);
    if(editing||!jobConnected(j)){
      if(!j.heldAt){j.heldAt=now;dirty=true;}
      continue;
    }
    if(j.heldAt){j.startedAt+=now-j.heldAt;delete j.heldAt;dirty=true;}
    const elapsed=now-j.startedAt;
    const stage=elapsed<4500?0:elapsed<15500?1:2;
    if(elapsed>=jobDuration){
      j.draft=jobResult(j);
      if(waitsForApproval(j))j.status='Needs review';
      else finishJob(j,j.draft);
      dirty=update=true;
      if(current!==path&&!current.startsWith(path+'/'))announcement=j.status==='Delivered'?`${j.runner} delivered the result to ${jobName(j)}.`:`${j.runner} needs your approval in My tasks.`;
    }else{
      if(stage!==j.stage){j.stage=stage;dirty=true;if(current===path)update=true;}
      next=Math.min(next,[4500,15500,jobDuration][stage]-elapsed);
    }
  }
  if(Number.isFinite(next))jobClock=setTimeout(tickJobs,Math.max(25,next));
  if(dirty)save();
  if(repaint&&update){
    if(/^(jobs|tasks|work|agents|credits)(\/|$)/.test(current)&&!$('#view form')&&!$('#view input, #view textarea')){
      const focus=document.activeElement?.getAttribute('href');
      refreshPage();
      if(focus)all('#view a').find(a=>a.getAttribute('href')===focus)?.focus({preventScroll:true});
    }else render();
    if(announcement&&!inPrivate()&&!$('#modal').open)notify(announcement);
  }
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tickJobs();});
function runnerSymbol(j){
  const owner=j.status==='Taken over'||(j.status==='Delivered'&&j.messages.at(-1).human);
  return `<span class="job-symbol" aria-hidden="true">${icon(owner?'user':'agent')}</span>`;
}
function jobSummary(j){
  const path=jobPath(j), who=escapeHtml(j.runner), name=escapeHtml(jobName(j));
  const accept=action('job-accept','Accept and start'), decline=action('job-decline','Decline','text-btn');
  const takeover=link(path+'/takeover','Take over','job-alt');
  const guide=link(path+'/instructions','Give instructions','secondary');
  const check=link(path+'/review','Review reply','primary');
  if(!workClosed(j)&&!jobConnected(j))return ['Paused until you reconnect',`${who} can’t deliver while the connection is offline.`,link('agents/manage','Manage connection','primary')];
  switch(j.status){
    case 'New':return ['Do you want to accept this job?',`${who} will prepare a draft for you to review.`,accept+decline];
    case 'Needs input':return ['This request goes beyond your offer',scopeIssue(j.kind)[1]+' You’ll review the reply before it goes out.',action('job-scope',scopeIssue(j.kind)[2])+decline];
    case 'Working':return [`${who} is working`,waitsForApproval(j)?'You’ll review the draft before anything is sent.':`Your agent will send the result to ${name} automatically.`,guide+takeover];
    case 'Needs review':return [`${who} needs your approval`,`Review the draft, make changes or ask for a revision. ${name} is waiting for your reply.`,check+guide+takeover];
    case 'Taken over':return ['You’re replying directly',`${who} is paused. Only you can send a message to ${name}.`,action('job-resume','Hand back to agent','secondary')];
    case 'Delivered':{
      const last=j.messages.at(-1);
      const sender=last.human?'You':who;
      return [`${sender} delivered to ${name}`,`${last.approved?'You approved the reply. ':''}The sample client accepted the result. ${servicePrice(j.price)} earned for this job.`,link(path+'/conversation','View conversation','secondary')+link('credits','Credit activity','job-alt')];
    }
    case 'Declined':return ['You declined this job','Work stopped. No credits changed hands.',''];
  }
}
function jobActivity(j){
  const allDone=j.status==='Delivered', stopped=j.status==='Declined', working=j.status==='Working';
  const draft=j.status==='Needs review';
  const human=j.status==='Taken over'||allDone&&j.messages.at(-1).human;
  const waiting=['New','Needs input'].includes(j.status);
  const steps=[`Request from ${jobName(j)}`,j.exception?'Scope confirmed':j.approval==='manual'?'You accepted the job':'Accepted automatically'];
  const labels={
    audio:[['Reading the brief','Brief reviewed'],['Planning the 45-second trailer','Trailer plan drafted'],['Checking the timing','Timing checked']],
    architecture:[['Reading the checkout flow','Checkout flow reviewed'],['Tracing the retry','Retry traced'],['Checking the test case','Test case checked']],
    generic:[['Reading the request','Request reviewed'],['Preparing a first pass','First pass ready'],['Checking the result','Result checked']]
  };
  if(stopped)steps.splice(1,1,'You declined the request');
  else if(human)steps.push('You took over',allDone?'You sent the result':'Waiting for your reply');
  else{
    if(waiting)steps[1]=j.exception?'Waiting for a decision':'Waiting for you to accept';
    if(j.notes.length)steps.push('Private guidance received');
    labels[j.kind].forEach(([doing,done],index)=>steps.push(allDone||draft||working&&index<j.stage?done:doing));
    if(waitsForApproval(j))steps.push(allDone?'You approved the reply':draft?'Waiting for your approval':'Your approval');
    steps.push(allDone?'Result delivered':`Send to ${jobName(j)}`);
  }
  const cursor=stopped||allDone?steps.length:waiting?1:human?steps.length-1:draft?steps.length-2:2+Number(Boolean(j.notes.length))+j.stage;
  return `<section class="job-activity"><h2>Activity</h2><ol>${steps.map((step,i)=>`
    <li class="${i<cursor?'past':i===cursor?'present':'next'}" ${i===cursor?'aria-current="step"':''}>
      <span aria-hidden="true">${i<cursor?'<svg viewBox="0 0 14 14"><path d="m3 7 2.5 2.6L11 4"/></svg>':''}</span>
      ${escapeHtml(step)}</li>`).join('')}</ol></section>`;
}
function jobBrief(j){
  return `<section class="job-brief"><h2>Original request</h2>
    <div class="job-person"><span class="avatar time">${escapeHtml(j.client[0])}</span>
    <span><strong>${escapeHtml(j.client)}</strong><small>via ${escapeHtml(j.messages[0].who)}</small></span></div>
    <p>${escapeHtml(j.messages[0].text)}</p>
    ${j.status==='Delivered'?'':link(jobPath(j)+'/conversation','View conversation '+icon('next'),'job-link')}</section>`;
}
function jobNotes(j){
  if(!j.notes.length)return '';
  return `<section class="job-notes"><h3>${icon('private')} Private instructions</h3>${j.notes.map(n=>`<p>${escapeHtml(n)}</p>`).join('')}</section>`;
}
function jobHeader(j){
  const service='work/'+j.serviceId;
  const currentService=state.services.find(s=>s.id===j.serviceId);
  return `<div class="job-meta">${link(service,escapeHtml(j.name)+icon('next'))}<span>${servicePrice(j.price)}</span></div>
    <h1>${escapeHtml(j.title)}</h1>
    <div class="job-mode">${link(service+'/approval',jobScenarios[j.approval])}<span>·</span>
    <span>${escapeHtml(j.runner)}</span>${currentService?.approval!==j.approval?'<small>Mode for this job</small>':''}</div>`;
}
function jobScenarioLinks(j){
  if(state.sampleJobId!==j.id)return '';
  const entries=Object.entries(jobScenarios).map(([mode,label])=>
    `<a href="?demo=${mode}" ${mode===demoMode?'aria-current="page"':''}>${label}</a>`).join('');
  return `<nav class="job-scenarios" aria-label="Sample jobs"><span>Try this job</span>
    ${entries}<a class="job-replay" href="?demo=${demoMode}">↻ Replay</a></nav>`;
}
function jobOverview(j){
  const [headline,copy,buttons]=jobSummary(j);
  const running=jobMotion(j)&&jobConnected(j);
  const done=j.status==='Delivered';
  const tone=running?'running':done?'finished':j.status==='Declined'?'closed':'waiting';
  const human=j.status==='Taken over'&&jobConnected(j);
  const last=j.messages.at(-1);
  return `<article class="job-board ${tone} ${['New','Needs input'].includes(j.status)?'deciding':''}">
    ${jobHeader(j)}
    <section class="job-lead">
      <div class="job-message" role="status">${runnerSymbol(j)}
        <div><h2>${headline}</h2><p>${copy}</p></div>
        ${running?`<div class="job-wave" aria-hidden="true">${Array.from({length:17}).map(()=>'<span></span>').join('')}</div>`:''}
      </div>
      <div class="job-buttons">${buttons}</div>
    </section>
    ${human&&j.messages.length>1?`<section class="job-result">
      <h2>Latest reply from ${escapeHtml(last.who)}</h2>
      <p class="prose">${escapeHtml(last.text)}</p>
      ${link(jobPath(j)+'/conversation','Read the exchange '+icon('next'),'job-link')}
    </section>`:''}
    ${human?jobEditor(j,'humanDraft'):''}
    ${done?`<section class="job-result"><h2>Delivered reply</h2><p class="prose">${escapeHtml(last.text)}</p></section>`:''}
    <div class="job-columns">${jobActivity(j)}${jobBrief(j)}</div>
    ${jobNotes(j)}
    <div class="job-foot"><span>Sample job · ${escapeHtml(j.client)}</span>
      ${running?action('job-skip','Skip to result →','text-btn'):link('work/'+j.serviceId,'View service '+icon('next'),'job-link')}</div>
    ${jobScenarioLinks(j)}
  </article>`;
}
function jobEditor(j,field){
  const human=field==='humanDraft', ask=field==='question', instruction=field==='instruction';
  const path=jobPath(j);
  const name=escapeHtml(jobName(j));
  const label=human?'Your reply to '+name:ask?'Your question for '+name:instruction?'Private instructions for '+escapeHtml(j.runner):'Reply to '+name;
  const submit=human?'Send as me & finish job':ask?'Send question as me':instruction?'Send to my agent':'Approve & send';
  const help=instruction?'Only your agent sees these notes. Try a suggestion to see a change in the sample reply.':
    ask?'You’ll send this question under your own name. The job stays open.':
    human?'This delivers the final result under your name.':'Your agent will deliver this version as soon as you approve it.';
  return `<form class="form-fields job-editor" id="service-job">
    <label>${label}<textarea name="${field}" required rows="${instruction||ask?4:7}" maxlength="${instruction?600:4000}">${escapeHtml(j[field]||'')}</textarea></label>
    ${instruction?`<div class="job-hints">${jobPrompts[j.kind].map((hint,i)=>action('job-hint-'+i,hint,'secondary')).join('')}</div>
      ${waitsForApproval(j)?'<small>Approval is required before delivery.</small>':`<label class="job-check"><input type="checkbox" name="hold" ${j.pendingReview?'checked':''}>Review this reply before sending</label>`}`:''}
    <small>${help}</small><div class="actions"><button type="submit" class="primary">${submit}</button>
    ${human?link(path+'/question','Ask a question','secondary'):link(path,'Cancel','secondary')}</div></form>`;
}
function jobConversation(j){
  return `<div class="detail job-thread">${header('Conversation',escapeHtml(j.title),link(jobPath(j),'Back to job','secondary'))}
    ${j.messages.map(m=>`<article class="job-post">
      ${m.human?icon('user'):icon('agent')}<div><strong>${escapeHtml(m.who)}</strong>
      ${m.approved?'<small>Approved by you</small>':''}<p class="prose">${escapeHtml(m.text)}</p></div></article>`).join('')}
    ${workClosed(j)?'':`<p class="fine">${jobSummary(j)[0]} · ${link(jobPath(j),'View progress','job-link')}</p>`}</div>`;
}
function jobView(id,mode){
  const j=state.jobs.find(job=>job.id===id);
  if(!j)return missingView();
  if(j.agentId!==activeAgent().id)return empty('Switch agents','Open this job with its original agent.',link('agents','My agents','primary'));
  const path=jobPath(j);
  if(mode==='conversation')return jobConversation(j);
  if(!jobConnected(j)||workClosed(j))return jobOverview(j);
  if(mode==='question'&&j.status==='Taken over')return `<div class="detail">${header('Ask a question',escapeHtml(j.title))}${jobEditor(j,'question')}</div>`;
  const ready=['Working','Needs review'].includes(j.status);
  if(mode==='review'&&j.status==='Needs review')return `<div class="detail">${header('Review reply',escapeHtml(j.runner)+' drafted this for '+escapeHtml(j.client)+'.')}
    ${jobNotes(j)}${jobEditor(j,'draft')}${jobBrief(j)}</div>`;
  if(mode==='instructions'&&ready)return `<div class="detail">${header('Give instructions',escapeHtml(j.title))}
    <p class="info">Delivery is paused while you write. Your instructions stay out of the customer conversation.</p>
    ${jobEditor(j,'instruction')}${jobNotes(j)}${jobBrief(j)}</div>`;
  if(mode==='takeover'&&ready)return `<div class="detail">${header('Take over this job?',escapeHtml(j.title))}
    <div class="info">Your agent is on hold. Take over to reply as yourself, or go back to let your agent continue.</div>
    <div class="actions">${action('job-takeover','Take over')}${link(path,'Go back','secondary')}</div>${jobBrief(j)}</div>`;
  return jobOverview(j);
}
function jobInput(field){
  const j=currentJob();
  if(!j||workClosed(j))return;
  if(field.name==='hold'){j.pendingReview=field.checked;save();return;}
  if(!['instruction','humanDraft','draft','question'].includes(field.name))return;
  j[field.name]=field.value;
  save();
}
function sendJob(form){
  const j=currentJob(), field=form.querySelector('textarea');
  if(!j||!jobConnected(j)||!field?.value.trim()||workClosed(j)||j.agentId!==activeAgent().id)return;
  const value=field.value.trim();
  if(field.name==='instruction'&&['Working','Needs review'].includes(j.status)){
    j.notes.push(value);
    j.instruction='';delete j.pendingReview;
    j.holdForReview=waitsForApproval(j)||form.elements.hold?.checked;
    beginWork(j);
  }else if(field.name==='question'&&j.status==='Taken over'){
    j.messages.push({who:'You',text:value,human:true},{who:j.messages[0].who,text:serviceSamples[j.kind].answer});
    j.question='';
  }else if(field.name==='draft'&&j.status==='Needs review'){
    finishJob(j,value);
  }else if(field.name==='humanDraft'&&j.status==='Taken over'){
    finishJob(j,value,true);
  }else return;
  save();
  go(jobPath(j),true);
}
function workJobAction(id){
  const j=currentJob();
  if(!j||j.agentId!==activeAgent().id||!jobConnected(j)||workClosed(j))return true;
  const path=jobPath(j);
  if(id==='job-decline'&&['New','Needs input'].includes(j.status)){
    confirmAction('Decline this request?','The request will close without a delivery or credit.','Decline',()=>{
      if(!['New','Needs input'].includes(j.status))return;
      j.status='Declined';
      save();refreshPage();
    });
  }else if((id==='job-accept'&&j.status==='New')||(id==='job-scope'&&j.status==='Needs input')){
    beginWork(j);save();go(path);
  }else if(id==='job-skip'&&jobMotion(j)){
    j.startedAt=Date.now()-jobDuration;
    tickJobs();
  }else if(id==='job-takeover'&&['Working','Needs review'].includes(j.status)){
    j.returnStatus=j.status;
    j.status='Taken over';
    j.humanDraft=j.personalCopy??(j.returnStatus==='Needs review'?j.draft:'');
    delete j.heldAt;
    save();go(path,true);
  }else if(id==='job-resume'&&j.status==='Taken over'){
    if(j.returnStatus==='Needs review')j.status='Needs review';
    else beginWork(j);
    j.personalCopy=j.humanDraft;
    j.humanDraft=j.question='';
    save();go(path,true);
  }else if(id.startsWith('job-hint-')){
    const field=$('#service-job textarea');
    const hint=jobPrompts[j.kind][Number(id.slice(-1))];
    if(field&&hint&&!field.value.includes(hint)){
      field.value=(field.value.trim()+' '+hint).trim();
      field.dispatchEvent(new Event('input',{bubbles:true}));field.focus();
    }
  }
  return true;
}
