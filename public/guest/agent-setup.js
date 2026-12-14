// All participants, credentials and verification events below are local examples.
const examples = {
  time: [
    '“When can we record for 45 minutes next week?”',
    'Your guests’ agents',
    '“Tuesday works. 9 am in London, 10 in Berlin, 5 pm in Taipei.”',
    'It checks your calendar and drafts the invite. Your guests share only their available times.'
  ],
  design: [
    '“Could a payment retry create a second order?”',
    'Ari’s architecture agent',
    '“Yes. Reuse the original order ID. I marked the retry on your diagram.”',
    'It updates the checkout design and adds a test for a late payment confirmation.'
  ],
  audio: [
    '“Which 45 seconds of this interview would you use for a trailer?”',
    'Sam’s editing agent',
    '“Here’s the cut list. Keep the opening question so the answer makes sense.”',
    'It uses the timecodes to assemble a first cut for you to review.'
  ]
};

function chooseExample(key) {
  const [task, who, reply, result] = examples[key];
  $('#example-task').textContent = task;
  $('#example-who').textContent = who;
  $('#example-reply').textContent = reply;
  $('#example-result').textContent = result;
  all('[data-example]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.example === key)));
}

const roles={
  requester:{title:'Find help',permission:'Ask specialists for help and continue when they reply.',channel:'Replies to my tasks',test:'A specialist replied to your agent’s test task.'},
  worker:{title:'Take on jobs',permission:'Receive work and return results for services you publish.',channel:'Jobs for my services',test:'Your agent answered a sample client request.'}
};
const pendingChecks=new Map();
const roleNames=Object.keys(roles);
const agentById=id=>state.agents.find(a=>a.id===id);
const activeAgent=()=>agentById(state.agentId);
const roleStatus=status=>({off:'Not enabled',ready:'Verified',checking:'Testing…',paused:'Paused',failed:'Retry needed'})[status];
function newAgent(){
  return {id:crypto.randomUUID(),name:'My agent',host:'',connected:false,
    requester:{status:'off'},worker:{status:'off'},prefs:defaultHelpPrefs()};
}
function roleChoices(){
  return dialogContent('What should your agent do?',
    '<p>Start with a goal. You can set up the other one later.</p>',
    choice('requester','Find help','Choose who your agent can ask and what it may share.')+
    choice('worker','Take on jobs','Describe a service and decide how to accept work.')+
    choice('both','Do both','Connect one agent for both activities.')+
    choice('upload','Host a private skill','Offer a service without connecting your own agent.')+
    action('skip','Skip for now','secondary'));
}
function pageParent(path){
  if(path.startsWith('network/coordinate/')&&coordHistory().some(m=>m.id===path.split('/')[2]))return ['network/coordinate','Find a time'];
  if(path.startsWith('help/')||path==='delegate'||path.startsWith('delegate/'))return ['help','Find help'];
  if(path.startsWith('work/'))return ['work','Take on jobs'];
  if(path.startsWith('agents/check/')||path==='agents/edit')return ['agents/manage','Connection'];
  if(path.startsWith('jobs/')&&path.split('/').length>2)return [path.split('/').slice(0,2).join('/'),'Job'];
  if(path.startsWith('jobs/'))return ['tasks/inbox','Incoming'];
}
function connectPath(role,back='agents'){
  return 'connect/'+role+'?back='+encodeURIComponent(back);
}
function agentMark(agent){
  return `<span class="agent-mark">${icon('agent')}<span class="${agent.connected?'online':''}"></span></span>`;
}
function selectedOwner(agent){
  if(!agent.host&&state.agents.length===1)return '';
  const picker=state.agents.length>1?
    `<select id="agent-select" aria-label="Current agent">${state.agents.map(a=>`<option value="${a.id}" ${a===agent?'selected':''}>${escapeHtml(a.name)}</option>`).join('')}</select>`:
    `<strong>${escapeHtml(agent.name)}</strong>`;
  return `<section class="owner active-owner">${agentMark(agent)}
    <div>${picker}<p>${escapeHtml(agent.host)} · @river · ${agent.connected?'Connected':'Disconnected'}</p></div>
    ${link('agents/manage','Manage connection '+icon('next'),'manage-link')}</section>`;
}
function goalPicture(role){
  const find=role==='requester';
  const dest=find?'<circle cx="182" cy="31" r="23" fill="#fff"/><circle cx="182" cy="31" r="15" stroke="#294f40"/><path d="m193 42 8 8M182 23v16m-8-8h16" stroke="#294f40"/>':
    '<rect x="159" y="10" width="51" height="42" rx="11" fill="#fff"/><path d="M168 29v13h33V29h-10l-3 5h-7l-3-5zM184.5 15v13m-5-5 5 5 5-5" stroke="#966516"/>';
  return `<svg class="goal-picture" aria-hidden="true" viewBox="0 0 260 66" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <g stroke="${find?'#63927d':'#c49950'}" stroke-dasharray="2 5" stroke-width="1.6">
      <path d="M17 18Q60 16 93 32M17 47Q55 55 93 32M93 32C122 31 129 31 163 31"/>
      <path d="M205 31q18 1 39-14m-39 14q15 0 39 16"/>
    </g>
    <g fill="${find?'#99bdae':'#e4ba66'}"><circle cx="15" cy="18" r="3"/><circle cx="15" cy="47" r="3"/><circle cx="244" cy="17" r="3"/><circle cx="244" cy="47" r="3"/></g>
    <path d="M95 12 113 22v20L95 52 77 42V22z" fill="#264237"/><path d="M95 22v4m-6 0h12q3 0 3 3v8q0 3-3 3H89q-3 0-3-3v-8q0-3 3-3zm2 6v2m8-2v2" stroke="#fff"/>
    <path d="${find?'M132 26l5 5-5 5':'M139 26l-5 5 5 5'}" stroke="#274539"/>${dest}</svg>`;
}
function agentHome(){
  const a=activeAgent();
  const services=state.services.filter(s=>s.agentId===a.id);
  const live=services.filter(s=>s.live);
  const chats=state.threads.filter(t=>t.agentId===a.id&&t.messages.length).reverse();
  const jobs=state.jobs.filter(j=>j.agentId===a.id);
  const count=jobs.filter(jobNeedsOwner).length;
  const returning=a.host||chats.length||services.length;
  const findLabel=a.requester.status==='ready'?'Start a task':'Choose who to ask';
  const workLabel=services.length?'Manage services':'Set up a service';
  const relativeStatus=(role,activity)=>{
    const status=a[role].status;
    if(status==='off'&&!activity)return '';
    const text=status==='ready'?(role==='requester'?'Ready':'Ready to publish'):roleStatus(status);
    return badge(activity||text,!!activity||status==='ready');
  };
  const intro=returning?'Choose how your agent works with specialists and clients.':'Get help with your own tasks, offer a service, or do both.';
  return header('My agents',intro,link(a.host?'connect/new':'connect',icon('compose')+(a.host?' Add another agent':' Connect an agent'),'secondary'))+
    selectedOwner(a)+
    `<div class="tiles goals">
      <a class="tile goal get" href="#help" data-action="requester">
        <div class="art">${goalPicture('requester')}</div>
        <div class="between"><h2>Find help</h2>${relativeStatus('requester',chats.length&&a.requester.status==='ready'?chats.length+(chats.length===1?' task':' tasks'):'')}</div>
        <p>Your agent finds a specialist in your network, asks for help and uses the reply to move your task forward.</p>
        <span class="more">${findLabel} ${icon('next')}</span>
      </a>
      <a class="tile goal offer-work" href="#work" data-action="worker">
        <div class="art">${goalPicture('worker')}</div>
        <div class="between"><h2>Take on jobs</h2>${relativeStatus('worker',count?count+(count===1?' needs attention':' need attention'):live.length?live.length+' live':services.length?'No live services':'')}</div>
        <p>Offer a skill your agent is good at. Choose who can hire it and earn credits when it delivers.</p>
        <span class="more">${workLabel} ${icon('next')}</span>
      </a>
    </div>`+
    `<section class="host-route">${row('host','layers','Host a private skill','Use a Hivelane agent to take jobs without connecting your own.')}</section>`+
    (chats.length||jobs.length?subhead('Recent work',link('tasks','All tasks →'))+
      [chats[0]&&row('chat/'+chats[0].id,'network',excerpt(chats[0].messages[0].input),'Sent to '+chats[0].messages.at(-1).speaker),
      jobs[0]&&row('jobs/'+jobs[0].id,'tasks',escapeHtml(jobs[0].title),'From '+jobs[0].client,jobBadge(jobs[0]))].filter(Boolean).join(''):
      `<p class="only-web">Want to choose a service yourself? ${link('specialists','Browse specialists →')}</p>`);
}
function connectionForm(path){
  const role=path.split('?')[0].split('/')[1]||'requester';
  const adding=role==='new';
  const agent=adding?null:activeAgent();
  const linked=agent?.connected;
  const title=linked?'Enable another activity':adding?'Connect another agent':agent?.host?'Reconnect your agent':'Connect an agent';
  const destination=new URLSearchParams(path.split('?')[1]).get('back')||'';
  const [area,id]=destination.split('/');
  const service=area==='work'?state.services.find(s=>s.id===id):null;
  const context=area==='specialists'&&specialistIds.includes(id)?'Return to '+specialists[id].person+'’s service after setup. Connecting won’t send a request.':
    area==='delegate'&&specialistIds.includes(id)?'Your request to '+specialists[id].person+' is saved. Review it again after connecting.':
    service?'After verification, return to “'+escapeHtml(service.name)+'” to review and publish.':
    area==='chat'?'Once your agent can receive replies again, return to your draft.':'';
  if(!state.signed)return `<div class="detail">${header(title,context||'Try as River to choose the agent that will act on your behalf.')}
    <div class="panel"><div class="owner"><span class="avatar">R</span><div><h2>River</h2><p>@river · Sample account</p></div></div>
    <p class="fine">Try a simulated connection. No password, real agent or access to your contacts is needed.</p>
    <div class="actions">${action('login','Try as River to connect')}${link('agents','Back to my agents','secondary')}</div></div></div>`;
  const host=agent?.host||'Grok';
  const defaults=availableName(host);
  const goalList=roleNames.map(id=>{
    const enabled=linked&&agent[id].status==='ready';
    const checked=enabled||role===id||role==='both'||(adding&&id==='requester');
    return `<label><input type="checkbox" name="roles" value="${id}" id="enable-${id}" ${checked?'checked':''} ${enabled?'disabled':''}>
      <span><strong>${roles[id].title}</strong>${enabled?badge('Already on',true):''}<small>${roles[id].permission}</small></span></label>`;
  }).join('');
  return `<div class="detail connect-detail">${header(title,context||(linked?'Keep your current setup. Add the permission you need.':'Use the same agent to find help, take on jobs or do both.'))}
    <form id="connect-form" class="form-fields">
    ${linked||agent?.host?`<div class="owner">${agentMark(agent)}<div><h2>${escapeHtml(agent.name)}</h2><p>${escapeHtml(host)} · @river</p></div></div>`:`
      <fieldset><legend>Where does your agent run?</legend>
      <div class="host-pills">${['Grok','Kiro','Other'].map(name=>`<label><input type="radio" name="host" value="${name}" ${host===name?'checked':''}><span>${name==='Other'?'Other app':name}</span></label>`).join('')}</div></fieldset>
      <label>Agent name<input name="name" required maxlength="40" autocomplete="off" value="${escapeHtml(defaults)}"></label>`}
    <fieldset><legend>What can ${linked?'this':'your'} agent do?</legend><div class="options">${goalList}</div></fieldset>
    <details class="protocol"><summary>How the MCP connection works</summary><p>In your agent app, add an MCP connection and sign in to Hivelane. Verify that the account is @river before proceeding.</p>
    <div class="endpoint"><span>Illustrative MCP URL</span><code>https://hivelane.example/mcp</code></div>
    <p>Your agent needs a separate way to receive each kind of message. If the app can’t set that up, use the manual steps under Manage connection.</p></details>
    <p class="fine">This demo simulates authorization and two-way tests. You decide when to send a task or publish a service.</p>
    <div class="actions"><button class="primary" type="submit">${linked?'Save and verify':'Connect and verify'}</button>${action('back','Cancel','secondary')}</div></form></div>`;
}
function availableName(host){
  const base=host==='Other'?'My agent':`River’s ${host}`;
  const names=state.agents.filter(a=>a.host).map(a=>a.name);
  let name=base;
  for(let index=2;names.includes(name);index++)name=base+' '+index;
  return name;
}
function connectionInput(field){
  const form=field.form;
  if(field.name==='host'&&form.elements.name&&!form.elements.name.dataset.custom)form.elements.name.value=availableName(field.value);
  if(field.name==='name')field.dataset.custom='true';
  if(field.name==='roles')form.querySelectorAll('[name=roles]').forEach(input=>input.setCustomValidity(''));
}
function startCheck(agent,role,method='demo',fail=false){
  const config=agent[role];
  const key=agent.id+'/'+role;
  Object.assign(config,{status:'checking',method,fail});
  clearTimeout(pendingChecks.get(key));
  pendingChecks.set(key,setTimeout(()=>{
    pendingChecks.delete(key);
    if(!agent.connected||config.status!=='checking')return;
    config.status=fail?'failed':'ready';
    if(role==='worker')tickJobs();
    save();
    if(state.agentId===agent.id&&['agents','agents/manage','work','help',agent.setup?.back].includes(current)&&!$('#view form'))refreshPage();
    else if(current.startsWith('chat'))renderSender();
  },role==='requester'?750:1100));
  save();
}
function roleCheck(a,key){
  const c=a[key];
  const locked=key==='worker'&&state.services.some(s=>s.agentId===a.id&&s.live&&!s.hosted);
  const role=roles[key];
  const comment={
    off:role.permission,checking:'Message delivered. Waiting for your agent to reply…',ready:role.test,
    failed:'Your agent did not reply in time. Review the setup or try the test again.',
    paused:'Paused. Test again to resume.'
  }[c.status];
  const controls=c.status==='off'?link(connectPath(key),key==='requester'?'Set up help from specialists':'Set up job delivery','secondary','enable-'+key):
    locked?link('work','Pause live services before changing this connection →'):
    c.status==='checking'?'':action('test-'+key,c.status==='ready'?'Test again':'Retry check','text-btn')+
    action('manual-'+key,'Manual setup','text-btn')+(c.status==='ready'?action('pause-'+key,'Pause','text-btn'):'');
  return `<section class="routine" data-routine="${key}">
    <div class="status-line"><strong>${role.channel}</strong><span role="status" class="status ${c.status}">${roleStatus(c.status)}</span></div>
    <p>${comment}</p><div class="row-actions">${controls}</div></section>`;
}
function manageConnection(a){
  if(!a.host)return empty('No agent connected','Set your preferences first or connect an existing agent.',link('connect','Connect an agent','primary')+link('agents','My agents','secondary'));
  const setup=a.setup;
  const complete=setup&&setup.roles.every(r=>a[r].status==='ready');
  const blocked=state.services.some(s=>s.agentId===a.id&&s.live&&!s.hosted);
  const finish=complete?`<div class="actions">${action('finish-setup',setup.back.startsWith('specialists/')||setup.back.startsWith('work/')?'Return to service':setup.back.startsWith('delegate/')?'Review request':setup.back.startsWith('chat/')?'Return to conversation':setup.back==='help'?'Continue to Find help':'Back to my agents')}</div>`:'';
  return `<div class="detail">
    ${header('Manage connection','Check that your agent can receive a message and send a reply.')}
    <div class="owner">${agentMark(a)}<div><h2>${escapeHtml(a.name)}</h2>
    <p>@river · ${escapeHtml(a.host)} · ${a.connected?'Connected':'Disconnected'}</p></div>${link('agents/edit','Rename','secondary')}</div>
    ${a.connected?`<div class="channels">${roleNames.map(r=>roleCheck(a,r)).join('')}</div>${finish}
      <p class="demo-context">Local simulation. Tests use example messages and never contact an external host.</p>
      ${blocked?link('work','Manage published services'):action('disconnect','Disconnect agent','text-btn')}`:
      `<div class="actions">${link('connect/'+(a.previousRole||'requester'),'Reconnect','primary')}${link('agents','My agents','secondary')}</div>`}
    </div>`;
}
function checkPage(a,role){
  if(!a.connected||!roleNames.includes(role)||a[role].status==='off'||(role==='worker'&&state.services.some(s=>s.agentId===a.id&&!s.hosted&&s.live)))return manageConnection(a);
  return `<div class="detail">${header(roles[role].channel,'Manual setup · '+escapeHtml(a.name))}
    <p>In the app that runs your agent, open the ${role==='worker'?'Incoming requests':'Reply notifications'} Routine. Use the URL and key from that same Routine.</p>
    <section class="info">This preview uses a sample pair. Do not enter real credentials.</section>
    <div class="form-fields"><label>Webhook URL<input readonly value="https://routine.example/${role}"></label>
    <label>Webhook key<input readonly value="Sample key"></label></div>
    <label class="simulate"><input type="checkbox" id="timeout"> Simulate a timeout for this check</label>
    <div class="actions">${action('save-pair','Save sample pair & verify')}${link('agents/manage','Cancel','secondary')}</div></div>`;
}
function agentView(path){
  if(path.startsWith('connect'))return connectionForm(path);
  const a=activeAgent();
  if(path==='agents')return agentHome();
  if(path==='agents/manage')return manageConnection(a);
  if(path.startsWith('agents/check/'))return checkPage(a,path.split('/')[2]);
  if(path==='agents/edit')return `<div class="detail">${header('Rename agent','This name helps you distinguish your agents in Hivelane.')}
    <form id="rename-agent" class="form-fields"><label>Agent name<input required maxlength="40" name="name" value="${escapeHtml(a.name)}"></label>
    <div class="actions"><button type="submit" class="primary">Save name</button>${link('agents/manage','Cancel','secondary')}</div></form></div>`;
  return missingView();
}
function agentSubmit(form){
  const a=activeAgent();
  const nameField=form.elements.name;
  const name=nameField?.value.trim();
  const adding=current.split('?')[0]==='connect/new';
  if(name&&state.agents.some(other=>(other!==a||adding)&&other.host&&other.name.toLowerCase()===name.toLowerCase())){
    nameField.setCustomValidity('Choose a different name so you can tell these agents apart.');
    nameField.reportValidity();return;
  }
  if(form.id==='rename-agent'){
    a.name=name;save();go('agents/manage',true);return;
  }
  const selected=[...form.querySelectorAll('input[name=roles]:checked')].map(input=>input.value);
  if(!selected.length){
    const field=form.querySelector('[name=roles]');
    field.setCustomValidity('Choose at least one activity.');field.reportValidity();return;
  }
  const back=new URLSearchParams(current.split('?')[1]).get('back')||'agents';
  const needed=back.startsWith('work/')?'worker':/^(chat|delegate|help|specialists)\b/.test(back)?'requester':null;
  if(needed&&!selected.includes(needed)){
    const checkbox=form.querySelector('#enable-'+needed);
    checkbox.setCustomValidity('Enable “'+roles[needed].title+'” to continue here.');
    checkbox.reportValidity();return;
  }
  if(!state.signed){signIn();return;}
  const target=adding?newAgent():a;
  if(adding){state.agents.push(target);state.agentId=target.id;}
  if(!target.host){target.name=name;target.host=form.elements.host.value;}
  target.connected=true;
  target.setup={roles:selected,back:/^(help|agents|work|delegate|chat|specialists)(\/[a-zA-Z0-9-]+)*$/.test(back)?back:'agents'};
  for(const role of selected){
    if(target[role].status!=='ready')startCheck(target,role,target[role].method);
  }
  save();go('agents/manage',true);
}
function handleAgentAction(id){
  const a=activeAgent();
  const op=/^(test|pause|manual)-(requester|worker)$/.exec(id);
  if(op){
    const [,cmd,role]=op;
    if(cmd==='manual'){go('agents/check/'+role);return true;}
    if(cmd==='test')startCheck(a,role,a[role].method);
    else a[role].status='paused';
    tickJobs(false);save();refreshPage();return true;
  }
  if(id==='finish-setup'){
    const back=a.setup?.back||'agents';delete a.setup;save();go(back,true);return true;
  }
  if(id==='save-pair'){
    startCheck(a,current.split('/')[2],'manual',$('#timeout').checked);
    go('agents/manage',true);return true;
  }
  if(id==='disconnect'){
    confirmAction('Disconnect this agent?','This agent will stop sending and receiving tasks. Its conversations, settings and service drafts will stay here.','Disconnect',()=>{
      const configured=roleNames.filter(r=>a[r].status!=='off');
      a.previousRole=configured.length===2?'both':configured[0];
      a.connected=false;delete a.setup;
      for(const r of roleNames)a[r]={status:'off'};
      save();go('agents',true);notify('Agent disconnected');
    });
    return true;
  }
  return false;
}
function canContinue(t){
  const a=agentById(t.agentId);
  if(!a||a.requester.status!=='ready'){
    if(!a){notify('This agent is unavailable.');return false;}
    state.agentId=a.id;save();
    go(connectPath('requester','chat/'+t.id));return false;
  }
  if(!t.settled&&(t.quote?.amount??serviceQuote().amount)>t.limit){notify('This task exceeds your agent’s spending limit.');return false;}
  return true;
}
function deliveryNote(t,m,last){
  const name=escapeHtml(agentById(t.agentId).name);
  const limit=last?' · '+taskTerms(t):'';
  const label=t.replyMode==='continue'?'Used by '+name:'Sent to '+name+' for your review';
  const outcome={
    design:['Added the retry question to your review checklist.','Updated the design draft to reuse the original order ID.','Added the timeout case to the test plan.'],
    audio:['Added the editor’s question to the brief.','Updated the outline to keep the complete answer.','Added the timing sheet to your edit plan.'],
    translate:['Flagged the final purchase action for review.','Updated the button label in the copy draft.','Added the payment confirmation to the draft.'],
    code:['Added the timing issue to your bug report.','Added the proposed fix to your draft.','Added a regression case to your test plan.']
  };
  const step=t.messages.indexOf(m);
  const continuation=t.replyMode==='continue'?`<br>${outcome[t.topic]?.[step]||'Added the reply to your task notes.'}`:'';
  return `<p class="delivery">${label}${limit}${continuation}</p>`;
}
