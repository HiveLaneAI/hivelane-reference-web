// All routes use fragments so the preview also works directly from index.html.
const menuRoutes={
  new:'chat',specialists:'specialists',tasks:'tasks',board:'board',network:'network',
  agent:'agents',requester:'help',worker:'work',both:'connect/both',
  upload:'host',sources:'settings/sources',account:'account',plans:'credits'
};
const sections={
  specialists:['specialists','Find specialists'],delegate:['agent','My agents'],
  agents:['agent','My agents'],help:['agent','My agents'],work:['agent','My agents'],
  connect:['agent','My agents'],host:['agent','My agents'],jobs:['tasks','My tasks'],
  tasks:['tasks','My tasks'],board:['board','Request board'],network:['network','My network'],
  credits:['plans','Credits & pricing'],account:['account','Account'],chat:['new','Chat']
};
let current='';
let toast;
function notify(text){
  const box=$('#notice');
  box.textContent=text;clearTimeout(toast);toast=setTimeout(()=>box.textContent='',2600);
}
function icon(name){return `<i aria-hidden="true"><svg viewBox="0 0 24 24">${icons[name]}</svg></i>`;}
function link(path,label,style='',id=''){
  return `<a class="${style}" href="#${escapeHtml(path)}"${id?' data-action="'+id+'"':''}>${label}</a>`;
}
function badge(text,good=false){return `<span class="status ${good?'ready':'neutral'}">${text}</span>`;}
function header(title,introText,button=''){
  return `<header class="page-head"><div><h1>${title}</h1><p>${introText}</p></div>${button}</header>`;
}
function subhead(title,more=''){return `<div class="subhead"><h2>${title}</h2>${more}</div>`;}
function empty(title,text,controls){
  return `<div class="empty"><h2>${title}</h2><p>${text}</p><div class="actions">${controls}</div></div>`;
}
function missingView(){return empty('Page unavailable','This item may belong to another demo session.',link('chat','Back to chat','secondary'));}
function row(path,symbol,title,text,aside=''){
  return `<a class="item" href="#${escapeHtml(path)}"><span class="mark">${icon(symbol)}</span>
    <span class="item-copy"><strong>${title}</strong><small>${escapeHtml(text)}</small></span>${aside}${icon('next')}</a>`;
}
function tabs(base,options,active){
  return `<nav class="tabs" aria-label="Views">${options.map(([slug,name])=>
    `<a href="#${base}${slug?'/'+slug:''}${base==='specialists'?withSearch(''):''}" ${slug===active?'aria-current="page"':''}>${name}</a>`).join('')}</nav>`;
}
function recordCredits(amount,label,route=''){
  state.credits+=amount;
  state.ledger.unshift({id:crypto.randomUUID(),amount,label,route,balance:state.credits,time:new Date().toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'})});
}
function creditsView(id){
  if(id){
    const entry=state.ledger.find(r=>r.id===id);
    if(!entry)return missingView();
    return `<div class="detail">${header(entry.label,'Demo transaction · '+entry.time)}
      <section class="panel"><div class="between"><span>Change</span><b>${signedAmount(entry.amount)} ${Math.abs(entry.amount)===1?'credit':'credits'}</b></div>
      ${entry.label==='Demo credit pack'?'<div class="between"><span>Illustrative price</span><span>$5 · No charge</span></div>':''}
      <div class="between"><span>Balance after</span><b>${helpCredits(entry.balance)}</b></div></section>
      <div class="actions">${entry.route?link(entry.route,'Open task','primary'):''}${link('credits','Credit activity','secondary')}</div></div>`;
  }
  const earned=state.ledger.filter(t=>t.label==='Service delivery').reduce((sum,t)=>sum+t.amount,0);
  return header('Credits & pricing','You pay once per task when you accept the result. Questions, follow-ups and scheduling with friends are free.')+
    `<div class="panel balance-panel"><div><span>${state.signed?'Available credits':'Guest tasks left'}</span><strong>${available()}</strong>
      <small>${state.signed?`${earned} earned from service deliveries`:'Try 3 credits as River'}</small></div>
      ${state.signed?action('checkout','Review 10 credits · $5'):action('login','Get starter credits')}</div>
      <p class="fine">Illustrative prices. No actual payments or payouts.</p>`+
    subhead('Activity')+
    (state.ledger.length?state.ledger.map(entry=>row('credits/'+entry.id,'wallet',entry.label,entry.time,badge(signedAmount(entry.amount),entry.amount>0))).join(''):'<p>No credit activity yet.</p>');
}
function signedAmount(amount){return (amount>0?'+':'')+amount;}
function accountView(tab){
  if(!state.signed)return content('Try the sample account',
    '<p>Try the workspace as River. The demo stays in this tab and uses no password or Google permissions.</p>',
    loginControls()+action('new','Continue as guest','text-btn')+action('reset','Reset this demo','text-btn'));
  const profile=state.profile;
  if(tab==='profile')return `<div class="detail">${header('Edit profile','Preview the introduction that other members see.')}
    <form id="profile-form" class="form-fields">
    <label>Display name<input name="name" maxlength="50" required value="${escapeHtml(profile.name)}"></label>
    <label>About<textarea name="bio" rows="5" maxlength="400">${escapeHtml(profile.bio)}</textarea></label>
    <div class="actions"><button class="primary">Save profile</button>${link('account','Cancel','secondary')}</div></form></div>`;
  if(tab==='preview')return `<div class="detail">${header(escapeHtml(profile.name),'@river · Member preview')}<p class="prose">${escapeHtml(profile.bio||'No introduction yet.')}</p>
    ${subhead('Published workers')}${state.services.filter(s=>s?.live).map(s=>`<article class="panel"><h2>${escapeHtml(s.name)}</h2><p>${escapeHtml(s.description)}</p>${link('work/'+s.id+'/preview','Customer preview →')}</article>`).join('')||'<p>No services published yet.</p>'}
    <div class="actions">${link('account/profile','Edit profile','secondary')}${link('work','Manage services')}</div></div>`;
  return header('Your account','This preview uses one sample account in the current tab.')+
    `<section class="panel owner"><span class="avatar">${escapeHtml(profile.name[0].toUpperCase())}</span><div><h2>${escapeHtml(profile.name)}</h2><p>@river</p></div>${link('account/preview','View profile','secondary')}</section>`+
    subhead('Settings')+
    row('account/profile','user','Edit profile','Display name and introduction')+
    row('network/availability','calendar','Availability','Choose whose agents can ask for your free time')+
    row('settings/sources','people','Data sources','Sample Google Contacts and discoverability')+
    row('agents','agent','My agents','Connections, services and hosting')+
    row('credits','wallet','Credits &amp; pricing',state.credits+' demo credits available')+
    subhead('Interactive demo')+`<p class="fine">Reset to repeat the guest journey. This clears only this tab’s demo.</p>${action('reset','Reset this demo','text-btn')}`;
}
function accountAction(id){
  if(id!=='reset')return false;
  confirmAction('Start over?','Clear the demo chats, profile, services, contacts and credits for this tab?','Reset this demo',()=>{
    pendingChecks.forEach(timer=>clearTimeout(timer));
    stopJobClock();
    sessionStorage.removeItem(key);history.replaceState(null,'','#chat');location.reload();
  });
  return true;
}
function viewFor(path){
  const [root,tab='',mode]=path.split('?')[0].split('/');
  switch(root){
    case 'service':return missingView();
    case 'specialists':
    case 'delegate':
      if(!tab||['saved','network'].includes(tab))return directoryView(root,tab);
      if(!specialistIds.includes(tab))return missingView();
      if(root==='delegate'&&mode==='brief'&&path.split('/')[3]&&!agentById(path.split('/')[3]))return missingView();
      return mode==='brief'?briefView(tab,root):specialistView(tab,root);
    case 'network':return ['coordinate','availability'].includes(tab)?coordinateView(path):networkView(tab,mode);
    case 'tasks':return tasksView(tab);
    case 'host':case 'jobs':case 'work':return serviceView(path);
    case 'help':return helpView(path);
    case 'connect':case 'agents':return agentView(path);
    case 'board':return boardView(tab,mode);
    case 'settings':return tab==='sources'?sourceView():missingView();
    case 'account':return accountView(tab);
    case 'credits':return creditsView(tab);
    default:return missingView();
  }
}

function sectionFor(path){
  if(path==='settings/sources')return sections.account;
  return Object.hasOwn(sections,path.split(/[/?]/)[0])?sections[path.split(/[/?]/)[0]]:sections.chat;
}
function setRoute(path,replace=false){
  const entry={local:true,previous:replace?history.state?.previous:current,offset:0};
  if(current&&!replace){
    const offset=$(current.startsWith('chat')?'#chat':'#page').scrollTop;
    history.replaceState({...history.state,offset},'');
  }
  history[replace?'replaceState':'pushState'](entry,'','#'+path);
  current=path;
}
function go(path,replace=false){
  if(inPrivate()){leavePrivate(()=>go(path,replace));return;}
  if(path!==current)setRoute(path,replace);
  showView();
}
function goBack(){
  if(history.state?.previous)history.back();
  else {
    const section=menuRoutes[sectionFor(current)[0]];
    go(pageParent(current)?.[0] || (current===section?'chat':section),true);
  }
}
function refreshPage(){
  if(!$('#page').hidden){
    const y=$('#page').scrollTop;
    const focused=document.activeElement;
    $('#view').innerHTML=viewFor(current);
    const target=all('#view [data-action]').find(b=>b.dataset.action===focused.dataset.action);
    if(target)target.focus({preventScroll:true});
    $('#page').scrollTop=y;
  }
  render();
}
function showView(offset){
  showMenu(false);
  if(current.startsWith('service/')){
    const selected=resolveReference(current);
    if(selected)setRoute('specialists/'+selected,true);
  }
  // Legacy scheduling links should never resolve to a billable service.
  if(/^(specialists|delegate)\/time(?:\/|$)/.test(current))setRoute('network/coordinate',true);
  clearTimeout(toast);
  $('#notice').textContent='';
  const [root,id,mode,ownerId]=current.split('?')[0].split('/');
  const boundAgent=root==='work'?state.services.find(s=>s.id===id)?.agentId:
    root==='jobs'?state.jobs.find(j=>j.id===id)?.agentId:
    root==='delegate'&&mode==='brief'?ownerId:null;
  if(boundAgent&&agentById(boundAgent))state.agentId=boundAgent;
  tickJobs(false);
  const chat=root==='chat';
  if(chat&&id){
    const selected=state.threads.find(t=>t.id===id);
    if(selected)state.selected=id;
    else setRoute('chat',true);
  }
  if(current==='chat'&&(thread().messages.length||thread().post||thread().search)){
    const emptyChat=state.threads.find(t=>!t.post&&!t.search&&!t.messages.length&&!t.draft)||freshThread();
    if(!state.threads.includes(emptyChat))state.threads.push(emptyChat);
    state.selected=emptyChat.id;
  }
  $('#chat').hidden=!chat;
  $('#page').hidden=chat;
  $('#trail').hidden=chat;
  $('#demo-note').hidden=false;
  const [section,name]=sectionFor(current);
  for(const button of all('#rail [data-action]')){
    if(button.dataset.action===section&&(!chat||(!thread().post&&!thread().search&&!thread().messages.length)))button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  if(chat){
    $('#view').replaceChildren();
    document.title='Hivelane · Interactive demo';
  }else{
    $('#view').innerHTML=viewFor(current);
    const heading=$('#view h1')||$('#view h2');
    const origin=section==='specialists'?withSearch(menuRoutes[section]):menuRoutes[section];
    const parent=pageParent(current);
    const middle=parent?link(parent[0],parent[1],'sub-crumb')+icon('next'):'';
    $('#trail').innerHTML=`<button class="back" data-action="back" aria-label="Back">${icon('back')}</button>`+
      (current===origin?`<span>${name}</span>`:link(origin,name)+icon('next')+middle+`<span>${escapeHtml(heading?.textContent||'Detail')}</span>`);
    document.title=(heading?.textContent||name)+' · Hivelane demo';
    if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
  }
  render();save();
  if(chat){
    if(offset==null&&thread().messages.length)scrollToReply(thread());
    else workspace.scrollTop=offset??0;
    updateHowButton();
  }else{
    $('#page').scrollTop=offset||0;
    $('#view .tabs [aria-current]')?.scrollIntoView({inline:'nearest',block:'nearest'});
    if(!offset)$('#page').scrollTop=0;
  }
}
function loadAddress(){
  if($('#modal').open)closeModal();
  if(inPrivate())privateThread=null;
  current=location.hash.slice(1)||'chat';
  if(!history.state?.local)history.replaceState({local:true},'');
  showView(history.state?.offset);
}
window.addEventListener('popstate',loadAddress);
window.addEventListener('hashchange',()=>{if(current!==(location.hash.slice(1)||'chat'))loadAddress();});

const view=$('#view');
view.addEventListener('input',e=>{
  const field=e.target;
  field.setCustomValidity('');
  if(field.id==='filter'){
    const [root,tab='']=current.split('?')[0].split('/');
    queries[root==='board'?'board':'directory']=field.value;
    $('#matches').innerHTML=root==='board'?boardRows(tab):directoryGrid(tab,root);
  }else if(field.form?.id==='brief-form'){rememberBrief();helpInput(field);}
  else if(field.form?.id.startsWith('help-'))helpInput(field);
  else if(field.form?.id.startsWith('coord-'))coordinateInput(field);
  else if(field.form?.id.startsWith('service-')||['work','host','jobs'].includes(current.split('/')[0]))serviceInput(field);
  else if(field.form?.id==='connect-form')connectionInput(field);
  else if(field.form?.id==='post-form'){
    state.postDrafts??={};state.postDrafts[current]=postValues(field.form);save();
  }
});
view.addEventListener('change',e=>{
  const field=e.target;
  if(field.id==='agent-select'){
    if(!agentById(field.value))return;
    state.agentId=field.value;save();go('agents');
  }else if(field.id==='discoverable'||field.id==='mutual'){
    state.network[field.id]=field.checked;save();
  }else if(field.form?.id==='brief-form'||field.form?.id.startsWith('help-'))helpChange(field);
});
view.addEventListener('submit',e=>{
  e.preventDefault();
  const form=e.target;
  for(const field of form.querySelectorAll('[required]')){
    if(!field.value.trim()){
      field.setCustomValidity('Please enter a value.');field.reportValidity();return;
    }
  }
  if(form.id.startsWith('service-'))return serviceSubmit(form);
  if(form.id.startsWith('help-'))return helpSubmit(form);
  if(form.id.startsWith('coord-'))return coordinateSubmit(form);
  switch(form.id){
    case 'connect-form':case 'rename-agent':agentSubmit(form);break;
    case 'brief-form':sendBrief(form);break;
    case 'post-form':savePost(form);break;
    case 'profile-form':
      state.profile={name:form.elements.name.value.trim(),bio:form.elements.bio.value.trim()};
      save();go('account/preview',true);notify('Profile saved in this demo');break;
  }
});
state=initial();
if(jobDemo&&!location.hash)startJobDemo();
if(demoMode==='portfolio'&&!location.hash)startPortfolioDemo();
for(const agent of state.agents){
  for(const role of Object.keys(roles)){
    const check=agent[role];
    if(check.status==='checking')startCheck(agent,role,check.method,check.fail);
  }
}
chooseExample('time');
loadAddress();
state.threads.forEach(resumeReply);
