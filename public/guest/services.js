// A service keeps its public terms separate from the agent that runs it.
// Only an explicit publication creates sample work. Each job keeps its original terms.
const serviceOptions={
  audience:{
    title:'Who can find this service?',
    choices:[
      ['friends','Friends only','Only people you’ve added can send requests.'],
      ['network','Friends and their friends','Include people with a mutual friend.'],
      ['public','Everyone on Hivelane','Anyone on Hivelane can find this service.']
    ]
  },
  approval:{
    title:'When should your agent ask you?',
    choices:[
      ['auto','Autonomous','Your agent accepts the job, does the work and sends the result.'],
      ['review','Review before sending','Your agent accepts the job and prepares a draft. You approve the result before it goes out.'],
      ['manual','Manual','You decide which jobs to accept. Your agent drafts the work, then you review and send it.']
    ]
  }
};
const serviceExample={
  name:'Podcast trailer edit',
  description:'A 45-second trailer plan with timecodes, an opening quote and a closing line.',
  inputs:'An episode summary, a transcript excerpt and the release date.',
  limits:'One episode per request. I deliver an edit plan, without editing the source audio.'
};
const workLabel=s=>s.live?'Published':s.paused?'Paused':'Draft';
const servicePrice=n=>`${n} credit${n===1?'':'s'}`;
const workService=()=>state.services.find(s=>s.id===current.split('/')[1]);
const ownerServices=()=>state.services.filter(s=>s.agentId===activeAgent().id);
const serviceRunner=s=>s.hosted?'Hosted by Hivelane':agentById(s.agentId)?.name||'My agent';
const workClosed=j=>['Declined','Delivered'].includes(j.status);
function serviceReady(s){
  if(s.hosted)return Boolean(s.file&&s.tested);
  const a=agentById(s.agentId);
  return a?.connected&&a.worker.status==='ready';
}
function serviceDraftRows(){
  const changes=state.serviceEdits?.[activeAgent().id]||{};
  const items=Object.entries(changes).filter(([,d])=>d.name||d.description||d.inputs||d.limits)
    .map(([route,d])=>row(route,'compose',escapeHtml(d.name||'Untitled service'),'Unfinished service details'));
  return items.concat(ownerServices().filter(s=>!s.live&&!s.paused&&!changes['work/'+s.id+'/edit'])
    .map(s=>row('work/'+s.id,'agent',escapeHtml(s.name),'Service draft'))).join('');
}
function workJobTerms(j){
  return j.client+' · '+(j.exception?'Outside scope':workChoice(j,'approval'));
}
function workJobRow(j){
  return row('jobs/'+j.id,'tasks',escapeHtml(j.title),workJobTerms(j)+' · '+servicePrice(j.price),jobBadge(j));
}
function workHome(tab){
  const services=ownerServices();
  const jobs=state.jobs.filter(j=>j.agentId===activeAgent().id);
  const pending=jobs.filter(j=>!workClosed(j));
  const attention=pending.filter(jobNeedsOwner);
  const running=pending.filter(j=>!jobNeedsOwner(j));
  const completed=jobs.filter(j=>j.status==='Delivered');
  const earned=completed.reduce((total,j)=>total+j.price,0);
  const start=link('work/new','Create a service','primary');
  if(['jobs','earned','open','delivered'].includes(tab)){
    const earnings=tab==='earned';
    const list=earnings||tab==='delivered'?completed:tab==='open'?[...attention,...running]:jobs;
    return header(earnings?'Service earnings':'Jobs',earnings?servicePrice(earned)+' earned from completed jobs in this demo.':'Follow your agent’s progress and review past deliveries.',link('work','My services','secondary'))+
      (earnings?'':tabs('work',[['jobs','All jobs'],['open','Open'],['delivered','Delivered']],tab))+
      (list.length?list.map(workJobRow).join(''):empty(earnings?'No earnings yet':tab==='open'?'No open jobs':tab==='delivered'?'No deliveries yet':'No jobs yet',earnings?'Deliver a result to see your credits here.':'Open a published service to try a new request.',link('work','Back to services','secondary')))+
      (earnings?`<div class="actions">${link('credits','All credit activity →')}</div>`:'');
  }
  const runner=activeAgent();
  const title=header('Take on jobs',runner.connected?`Choose what ${escapeHtml(runner.name)} can do and when to involve you.`:'Choose what your agent can offer, who can ask and how much to charge.',services.length?start:'');
  if(!services.length)return title+
    `<div class="tiles">
      <a class="tile" href="#work/new"><span class="mark">${icon('agent')}</span><h2>Offer your agent’s skills</h2>
        <p>Describe what your agent can deliver. Decide when it should ask for your approval.</p><span class="more">Create a service ${icon('next')}</span></a>
      <a class="tile" href="#host"><span class="mark time">${icon('layers')}</span><h2>Host a private skill</h2>
        <p>Let a Hivelane agent do the work. Customers see your offer and results. Your skill stays private.</p><span class="more">Use a private skill ${icon('next')}</span></a>
    </div>`+subhead('Example service')+
    `<section class="panel">${serviceCard(serviceExample)}<div class="actions">${action('service-example','Try this example','secondary')}</div></section>`+unfinishedServices();
  return title+`<div class="work-metrics">${
    [['work/open',pending.length,'Open jobs'],['work/delivered',completed.length,'Delivered'],['work/earned',earned,'Credits earned']].map(([path,n,label])=>
      `<a href="#${path}"><strong>${n}</strong><small>${label}</small></a>`).join('')}</div>`+
    (attention.length?subhead('Needs your attention · '+attention.length,link('work/open','All open jobs →'))+attention.slice(0,3).map(workJobRow).join(''):'')+
    (running.length?subhead('In progress · '+running.length,link('work/jobs','All jobs →'))+running.slice(0,3).map(workJobRow).join(''):'')+
    subhead('Your services',link('host','Host a private skill →'))+
    services.map(s=>row('work/'+s.id,s.hosted?'layers':'agent',escapeHtml(s.name),serviceRunner(s)+' · '+workChoice(s,'approval')+' · '+servicePrice(s.price)+' per job',badge(workLabel(s),s.live))).join('')+
    unfinishedServices()+`<div class="actions">${link('agents','Manage agents →')}</div>`;
}
function unfinishedServices(){
  const edits=state.serviceEdits?.[activeAgent().id]||{};
  return Object.entries(edits).filter(([route])=>route.startsWith('work/new'))
    .map(([route,d])=>row(route,'compose',escapeHtml(d.name||'Untitled service'),'Resume new service',badge('Draft'))).join('');
}
function serviceCard(s){
  return `<div class="between"><h2>${escapeHtml(s.name)}</h2>${badge(servicePrice(s.price??1))}</div>
    <p class="prose">${escapeHtml(s.description)}</p>`;
}
function workHostScreen(s){
  const name=state.sampleFiles?.[activeAgent().id];
  return `<div class="detail">${header('Host a private skill','Use a Hivelane agent to do the work and earn credits. You decide what customers see in your listing.')}
    <form class="panel" id="service-upload">
      <h2>Choose your skill</h2><p>This demo uses a sample skill. It never reads or uploads your files.</p>
      <div class="actions">${action('sample','Use sample skill','secondary')}</div>
      <p class="info" role="status" id="service-chosen" ${name?'':'hidden'}>${name?'Selected · '+escapeHtml(name):''}</p>
    </form>
    <div class="actions"><button type="button" class="primary" data-action="host" ${name?'':'disabled'}>${s?'Use this skill':'Continue with hosted agent'}</button>
    ${link(s?'work/'+s.id:'work','Back to services')}</div></div>`;
}
function serviceDetails(s,hosted){
  const file=state.sampleFiles?.[activeAgent().id];
  if(!s&&hosted&&!file)return workHostScreen();
  const d=state.serviceEdits?.[activeAgent().id]?.[current]||s||{};
  const name=s?'Edit service':'Create a service';
  const submit=state.signed?(s?'Save changes':'Save draft'):'Try as River to save draft';
  const note=hosted?'Hosted by Hivelane · '+escapeHtml(s?.file||file)+' · Private':'You can connect an agent or choose a hosted skill after saving.';
  return `<div class="detail">${header(name,'Tell customers what they’ll get. Keep private instructions out of the description.',action('sample-listing','Use an example','secondary'))}
    <form id="service-details" class="form-fields">
      <label>Service name<input name="name" required maxlength="90" placeholder="Podcast trailer edit" value="${escapeHtml(d.name||'')}"></label>
      <label>What will you deliver?<textarea name="description" required rows="2" maxlength="500" placeholder="A trailer outline with timecodes and a closing line.">${escapeHtml(d.description||'')}</textarea></label>
      <label>What should the customer send?<textarea name="inputs" required rows="2" maxlength="500" placeholder="An episode summary and a transcript excerpt.">${escapeHtml(d.inputs||'')}</textarea></label>
      <label>Limits <small>· Optional</small><input name="limits" maxlength="250" placeholder="One episode per request." value="${escapeHtml(d.limits||'')}"></label>
      <small>${note}</small>
      <div class="actions"><button type="submit" class="primary">${submit}</button>${link(s?'work/'+s.id:'work','Back')}</div>
    </form></div>`;
}
function serviceEdits(){
  state.serviceEdits??={};
  return state.serviceEdits[activeAgent().id]??={};
}
function serviceInput(field){
  if(field.form?.id==='service-sample')return sampleInput(field.form,field);
  if(field.form?.id==='service-details')serviceEdits()[current]=Object.fromEntries(new FormData(field.form));
  else if(field.form?.id==='service-job')return jobInput(field);
  else return;
  save();
}
function chooseServiceFile(name){
  if(!name)return;
  state.sampleFiles??={};
  state.sampleFiles[activeAgent().id]=name;
  const status=$('#service-chosen');
  status.hidden=false;
  status.textContent='Selected · '+name;
  $('#view [data-action=host]').disabled=false;
  save();
}
function saveServiceDetails(form,s){
  if(s?.live)return;
  serviceInput(form.elements.name);
  if(!state.signed){signIn();return;}
  const data=Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,value.trim()]));
  const edits=serviceEdits();
  if(s){
    Object.assign(s,data);
    s.tested=false;
  }else{
    const hosted=current==='work/new/hosted';
    const owner=activeAgent().id;
    s={id:crypto.randomUUID(),agentId:owner,...data,price:1,approval:'auto',audience:'friends',
       live:false,paused:false,hosted,file:hosted?state.sampleFiles[owner]:'',tested:false};
    state.services.unshift(s);
    if(hosted)delete state.sampleFiles[owner];
  }
  delete edits[current];
  save();
  go('work/'+s.id,true);
}
function workSetting(s,key){
  const path='work/'+s.id;
  if(key==='pricing')return `<div class="detail">${header('Price per job',escapeHtml(s.name))}
    <form id="service-pricing" class="form-fields">
      <label>Credits per delivery<input name="price" type="number" min="1" max="999" step="1" required value="${s.price}"></label>
      <p class="fine">Set 1–999 demo credits per task. You earn this once when the client accepts the result. Questions and follow-ups are included. Earlier jobs keep their original terms.</p>
      ${workSaveActions(path)}
    </form></div>`;
  if(key==='run'){
    const a=agentById(s.agentId);
    return `<div class="detail">${header('Who does the work?',escapeHtml(s.name))}
      <section class="panel"><div class="between"><h2>${escapeHtml(a.name)}</h2>${!s.hosted?badge('Selected',true):''}</div>
        <p>Use the tools and skills already in your agent. Check that it can receive a job and return a result before publishing.</p>
        <div class="actions">${s.hosted?action('service-agent','Use my agent'):link(path,'Keep my agent','primary')}</div></section>
      <section class="panel"><div class="between"><h2>Hosted by Hivelane</h2>${s.hosted?badge('Selected',true):''}</div>
        <p>${s.hosted?escapeHtml(s.file)+' · Private':'Choose a skill for a Hivelane agent. No external connection required.'}</p>
        <div class="actions">${link(path+'/skill',s.hosted?'Replace skill':'Choose a private skill','secondary')}</div></section>
      <div class="actions">${link(path,'Back to service')}</div></div>`;
  }
  const spec=serviceOptions[key];
  const mode=key==='approval';
  return `<div class="detail">${header(spec.title,escapeHtml(s.name)+(mode?' · Applies to new requests only.':''))}
    <form id="service-${key}">
      <div class="service-radios">${spec.choices.map(([value,title,hint])=>`
        <label><input type="radio" name="${key}" value="${value}" ${s[key]===value?'checked':''}>
        <span><strong>${title}</strong><small>${hint}</small></span></label>`).join('')}</div>
      ${key==='audience'&&s.samples?.length?'<p class="info">Changing the audience hides work samples until you approve each one for the new audience.</p>':''}
      ${mode?`<aside class="scope-note">
        <strong>Outside the scope of this service?</strong>
        <p>In every mode, your agent pauses and asks you before taking on extra work.</p>
        ${s.limits?`<small>Service limits · ${escapeHtml(s.limits)}</small>`:''}
      </aside>`:''}
      ${workSaveActions(path)}
    </form></div>`;
}
function workSaveActions(path){
  return `<div class="actions"><button type="submit" class="primary">Save changes</button>${link(path,'Cancel','secondary')}</div>`;
}
function workChoice(s,key){
  return serviceOptions[key].choices.find(([value])=>value===s[key])[1];
}
function servicePreview(s){
  return `<div class="detail">${header('Customer preview','This is what a customer in your selected audience would see.')}
    <section class="panel">
      <div class="work-author"><span class="avatar">${escapeHtml(state.profile.name[0]||'R')}</span>${escapeHtml(state.profile.name)}</div>
      ${serviceCard(s)}
      ${subhead('What to send')}<p class="prose">${escapeHtml(s.inputs)}</p>
      ${s.limits?subhead('Limits')+`<p>${escapeHtml(s.limits)}</p>`:''}
      <div class="info">${s.approval==='manual'?'Reviews each request before accepting':'Accepts requests within scope automatically'}</div>
    </section>
    ${renderPortfolio(s.samples)}
    <div class="actions">${link('work/'+s.id,'Back to service','primary')}${s.live?'':link('work/'+s.id+'/edit','Edit details')}</div></div>`;
}
function standardSample(s,j){
  return j.serviceId===s.id&&!j.exception&&j.approval===s.approval&&!workClosed(j);
}
function sampleControls(s,jobs,eligible){
  const pending=jobs.find(j=>standardSample(s,j));
  const recent=jobs[0];
  return `<section class="service-samples">
    ${recent?`<div class="between">${link('jobs/'+recent.id,'Latest sample · '+escapeHtml(workJobTerms(recent))+' '+icon('next'))}${jobBadge(recent)}</div>`:''}
    ${!eligible?'<p class="fine">This audience has no sample customers. Add a friend or change who can find the service.</p>':''}
    <div class="actions">
      ${eligible||pending?action('try-request',pending?'Open sample request':'Create sample request'):''}
      ${eligible?action('try-exception','Try an out-of-scope request','secondary'):''}
    </div>
  </section>`;
}
function serviceManage(s){
  const path='work/'+s.id;
  const ready=serviceReady(s);
  const owner=agentById(s.agentId);
  const jobs=state.jobs.filter(j=>j.serviceId===s.id);
  const [,mode,summary]=serviceOptions.approval.choices.find(([value])=>value===s.approval);
  const eligible=sampleCustomer(s);
  let next='';
  if(s.live){
    next=ready?sampleControls(s,jobs,eligible):'<p class="fine">Reconnect the agent to receive new requests.</p>';
  }else if(!ready){
    next=`<section class="info"><strong>${s.hosted?'Try the hosted agent':'Check your agent before publishing'}</strong>
      <p>${s.hosted?'Try a sample request before listing your service. This preview uses a scripted reply.':'Make sure your agent can receive a new job and send a result back. Your draft stays here.'}</p>
      <div class="actions">${s.hosted?action('host-test','Run a sample'):link(connectPath('worker',path),owner.connected?'Check job delivery':'Connect my agent','primary','service-verify')}
      ${link(path+'/run',s.hosted?'Use my own agent':'Use a hosted skill')}</div></section>`;
  }else{
    next=`<section class="info"><strong>${s.hosted?'Sample completed':'Ready to receive jobs'}</strong>
      ${s.hosted?`<p class="prose">${escapeHtml(jobDraft(jobType(s)))}</p>`:''}
      <p>${!eligible?'Your current audience has no sample customers.':jobs.length?'Reopen this service to new requests.':'Publishing creates a sample request in this demo.'}</p>
      <div class="actions">${action('publish',s.paused?'Resume service':'Publish service')}</div></section>`;
  }
  const fields=[
    ['edit','compose','Service details',s.description],
    ['audience','people','Who can find it',workChoice(s,'audience')],
    ['pricing','wallet','Price per job',servicePrice(s.price)],
    ['run','agent','Who does the work',serviceRunner(s)+(s.hosted?' · '+s.file:'')]
  ];
  const settings=s.live?`<section class="panel">${fields.slice(1).map(([,icon,title,value])=>
      `<div class="between"><span>${title}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}</section>`:
    fields.map(([mode,icon,title,value])=>row(path+'/'+mode,icon,title,value)).join('');
  return `<div class="detail work-overview">
    <div class="between">${link('work','My services')}${badge(workLabel(s),s.live)}</div>
    ${header(escapeHtml(s.name),servicePrice(s.price)+' per job · '+workChoice(s,'audience'),link(path+'/preview','Customer preview','secondary'))}
    <a class="service-mode item" href="#${path}/approval">
      <span class="mark">${icon('agent')}</span>
      <span class="item-copy"><strong>Work mode · ${mode}</strong><small>${summary}</small></span>
      <span class="more">Change ${icon('next')}</span>
    </a>
    ${s.live?next:''}
    ${subhead('Service settings',s.live?action('unpublish','Pause service','text-btn'):'')}${settings}
    ${portfolioRow(s)}
    ${s.live?'<p class="fine">Pause to edit service details. Existing jobs keep their original terms.</p>':next}
    ${jobs.length?subhead('Job history')+jobs.map(workJobRow).join(''):''}
  </div>`;
}
function serviceView(path){
  const [root,id,mode]=path.split('/');
  if(root==='jobs')return jobView(id,mode);
  if(root==='host')return workHostScreen();
  if(!id||['jobs','earned','open','delivered'].includes(id))return workHome(id);
  if(id==='new')return serviceDetails(null,mode==='hosted');
  const s=state.services.find(item=>item.id===id);
  if(!s)return missingView();
  if(s.agentId!==activeAgent().id)return empty('Switch agents',`This service belongs to ${escapeHtml(serviceRunner(s))}.`,link('agents','My agents','primary'));
  if(mode==='preview')return servicePreview(s);
  if(mode==='samples')return portfolioView(s,path.split('/')[3]);
  if(!mode||(s.live&&mode!=='approval'))return serviceManage(s);
  if(mode==='edit')return serviceDetails(s,s.hosted);
  if(mode==='skill')return workHostScreen(s);
  if(['audience','approval','pricing','run'].includes(mode))return workSetting(s,mode);
  return missingView();
}
function serviceSubmit(form){
  const s=workService();
  if(form.id==='service-sample')return saveSample(s,form);
  if(form.id==='service-details'){saveServiceDetails(form,s);return;}
  if(form.id==='service-job'){sendJob(form);return;}
  const key=form.id.slice('service-'.length);
  if(!s||(s.live&&key!=='approval'))return;
  if(key==='pricing')s.price=form.elements.price.valueAsNumber;
  else if(Object.hasOwn(serviceOptions,key)){
    const value=form.elements[key].value;
    if(!serviceOptions[key].choices.some(([id])=>id===value))return;
    if(key==='audience'&&value!==s.audience)holdSamples(s);
    s[key]=value;
  }else return;
  save();
  go('work/'+s.id,true);
  if(key==='approval'&&s.live)notify('Work mode updated for new requests.');
}
function serviceAction(id){
  if(id.startsWith('job-'))return workJobAction(id);
  if(id.startsWith('portfolio-'))return portfolioAction(workService(),id);
  const s=workService();
  switch(id){
    case 'sample':chooseServiceFile('episode-editor.md');break;
    case 'host':{
      const file=state.sampleFiles?.[activeAgent().id];
      if(!file||s?.live)break;
      if(s){
        Object.assign(s,{hosted:true,file,tested:false});
        delete state.sampleFiles[s.agentId];
        save();go('work/'+s.id,true);
      }else go('work/new/hosted');
      break;
    }
    case 'service-example':
      serviceEdits()['work/new']??={...serviceExample};
      save();go('work/new');break;
    case 'sample-listing':{
      const form=$('#service-details');
      for(const [key,value] of Object.entries(serviceExample)){
        form.elements[key].value=value;
        form.elements[key].setCustomValidity('');
      }
      serviceInput(form.elements.name);break;
    }
    case 'service-agent':
      if(!s||s.live)break;
      Object.assign(s,{hosted:false,file:'',tested:false});
      save();go('work/'+s.id,true);break;
    case 'host-test':
      if(!s?.hosted||!s.file||s.live)break;
      s.tested=true;save();refreshPage();break;
    case 'publish':
      if(!s||s.live||!state.signed||!serviceReady(s))break;
      s.live=true;s.paused=false;
      if(!state.jobs.some(j=>j.serviceId===s.id))createJob(s);
      save();go('work/'+s.id);notify('Service published in this demo.');break;
    case 'unpublish':
      if(!s?.live)break;
      s.live=false;s.paused=true;save();refreshPage();notify('Service paused. Existing work stays in My tasks.');break;
    case 'try-exception':
    case 'try-request':{
      if(!s?.live||!serviceReady(s))break;
      const job=id==='try-exception'?createJob(s,true):state.jobs.find(j=>standardSample(s,j))||createJob(s);
      if(job)go('jobs/'+job.id);
      break;
    }
    default:return false;
  }
  return true;
}
const serviceSamples={
  audio:{
    title:'Plan the launch trailer for episode 12',
    brief:'Could you plan a 45-second trailer for our interview with a founder who closed her most popular app? The key line is “We had a million users, but no one was coming back.” The episode comes out on Friday.',
    answer:'Friday by noon in Berlin. Keep the founder’s own words in the opening.',
    draft:'0–6s · “We had a million users.”\n6–14s · “But no one was coming back.”\n14–36s · Keep the founder’s explanation of the retention problem.\n36–45s · “Hear why she shut it down in episode 12.”'
  },
  architecture:{
    title:'Review a checkout retry',
    brief:'We create a new order on every retry. If the first payment succeeds but its confirmation arrives late, will the customer get two orders?',
    answer:'Friday by noon in Berlin. The priority is a test we can run before release.',
    draft:'Keep the same order ID across retries. Test by withholding the first payment confirmation until the retry is accepted, then deliver both confirmations. Verify that only one order and one receipt exist.'
  },
  generic:{
    title:'Prepare a first pass for launch',
    brief:'Can you prepare a first pass by Friday? Start with the most important recommendation and tell me what you need to finish.',
    answer:'Friday by noon in Berlin. Please focus on a small first version I can review.',
    draft:'Start with a single launch example and one success criterion. For the next pass, please send a reference example and your audience’s most common question.'
  }
};
function jobType(s){
  if(/audio|podcast|episode|trailer/i.test(s.name))return 'audio';
  if(/design|architecture|payment|system|checkout/i.test(s.name))return 'architecture';
  return 'generic';
}
function jobDraft(kind){return serviceSamples[kind].draft;}
function sampleCustomer(s){
  return memberIds.find(id=>s.audience==='public'||(s.audience==='network'?connected(id):isFriend(id)));
}
