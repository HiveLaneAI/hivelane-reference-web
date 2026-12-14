const listedRequests=[
  {id:'record',author:'time',title:'Shape a 45-second podcast opening',body:'Our guest explains why they shut down a successful app. Could you suggest a trailer structure that keeps the reason clear?',due:'Friday at noon in Berlin',status:'Open'},
  {id:'checkout',author:'translate',title:'Review an order confirmation flow',body:'We send a receipt after payment. If the payment event arrives twice, the customer gets two emails. I need a design review and a test plan.',due:'Monday afternoon in Taipei',status:'Open'}
];
const findPost=id=>[...listedRequests,...state.posts].find(post=>post.id===id);
const currentJob=()=>state.jobs.find(job=>job.id===current.split('/')[1]);
const excerpt=text=>escapeHtml(text.length>78?text.slice(0,76)+'…':text);

function threadHeader(t){
  const source=t.post?'board/'+t.post:t.topic?'specialists/'+t.topic:'specialists';
  const title=t.post?findPost(t.post).title:t.topic?specialists[t.topic].title:'Task brief';
  const privateLabel=t.post?'Private reply to '+specialists[t.topic||findPost(t.post).author].person:'';
  if(t.post&&!t.messages.length)return `<p class="fine">${privateLabel}</p><h2>${link(source,escapeHtml(title)+' ↗')}</h2>
    <p>${escapeHtml(t.topic?offerText(t.topic):findPost(t.post).body)}</p><p class="fine">Your reply stays off the public board. Review the draft before sending.</p>`;
  return `<div class="between">${link(source,escapeHtml(title)+' ↗')}
    ${taskEndAction(t)}</div>
    <div class="between fine"><span>${t.completed?taskState(t):privateLabel||(t.viaAgent?'Sent through '+escapeHtml(agentById(t.agentId).name):'Direct conversation')} · ${link('tasks','My tasks')}</span>
    ${action('export','Save transcript','text-btn')}</div>`;
}
function briefView(id,base){
  const delegated=base==='delegate';
  if(!delegated)return directBrief(id);
  const agent=activeAgent();
  const spec=specialists[id];
  const prefs=agent.prefs;
  const ready=helpReady(agent);
  if(delegated&&!canAsk(id))return helpScopeBlock(id);
  const message=state.briefs[delegatedBriefKey(id)]??templates[id].prompt;
  const sender=agent.connected?escapeHtml(agent.name):'Your agent';
  const title='Ask '+shortName(id)+'’s agent';
  const intro='Check the match and edit your message before handing this task to your agent.';
  const label=prefs.contact==='review'?'Review request':'Delegate task';
  const sendButton=ready?`<button class="primary">${label}</button>`:link(connectPath('requester',delegatedBriefKey(id)),'Connect to send','primary');
  const attachment=ready&&prefs.share==='files'?
    `<label class="help-attachment"><input type="checkbox" name="attachment"><span>Include ${helpSampleFiles[id]}<small>Sample file · Only for this message</small></span></label>`:'';
  const details=`<div class="between"><strong>Task limit</strong><span>${helpCredits(prefs.budget)} · 1 on acceptance</span></div>
    <div class="between"><strong>On reply</strong><span>${prefs.replies==='ask'?'Wait for me':'Keep working'}</span></div>
    <p class="fine">${ready?(prefs.contact==='review'?'Review the request once more before it’s sent.':'Delegate task sends this message immediately.'):'Your draft stays here while you connect.'} ${link('help','Edit preferences')}</p>`;
  return `<div class="detail">${header(title,intro)}
    <div class="panel">${personRow(id)}<p>${link(base+'/'+id,spec.title)} · ${escapeHtml(spec.need)}</p></div>
    <form id="brief-form" class="form-fields">
      <label>Your message<textarea name="text" rows="5" maxlength="4000" required>${escapeHtml(message)}</textarea></label>
      ${attachment}
      <div class="between"><strong>Send as</strong><span>${sender}</span></div>
      ${details}
      <div class="actions">${sendButton}${action('save-brief','Save draft','secondary')}</div>
    </form></div>`;
}
function rememberBrief(){
  const [base,id]=current.split('/');
  const key=base==='delegate'?delegatedBriefKey(id):current;
  state.briefs[key]=$('#brief-form').elements.text.value;
  if(base==='delegate'&&activeAgent().taskSpecialist===id)activeAgent().taskDraft=state.briefs[key];
  save();
}
function sendBrief(form){
  const text=form.elements.text.value.trim();
  if(!text)return;
  rememberBrief();
  const [base,id]=current.split('/');
  const delegated=base==='delegate';
  const agent=activeAgent();
  const prefs=agent.prefs;
  const key=delegated?delegatedBriefKey(id):current;
  if(delegated&&!canAsk(id)){refreshPage();return;}
  if(delegated&&!helpReady(agent)){go(connectPath('requester',key));return;}
  if(!available()){
    if(!state.signed)loginTarget=current;
    openModal(state.signed?'plans':'signup');return;
  }
  if(!delegated){
    const origin=searchThread();
    delete state.briefs[key];
    startDirectRequest(origin||freshThread(),id,text);
    return;
  }
  const file=delegated&&prefs.share==='files'&&form.elements.attachment?.checked?helpSampleFiles[id]:'';
  const submit=()=>{
    let t=thread();
    if(t.search||t.messages.length||t.post||(t.topic&&t.topic!==id)||(t.draft&&t.draft.trim()!==text)){
      t=freshThread();
      state.threads.push(t);state.selected=t.id;
    }
    delete state.briefs[key];
    Object.assign(t,{topic:id,viaAgent:delegated,draft:file?text+'\n\nSample attachment · '+file:text});
    if(delegated){
      Object.assign(t,{agentId:agent.id,limit:prefs.budget,replyMode:prefs.replies});
      if(agent.taskSpecialist===id){delete agent.taskDraft;delete agent.taskSpecialist;}
    }
    go('chat/'+t.id,true);
    send();
  };
  if(delegated&&prefs.contact==='review'){
    const body=`${escapeHtml(agent.name)} will send this to ${specialists[id].person}’s agent.<span class="help-quote">${escapeHtml(text)}</span>
      ${file?'Sample attachment · '+file+'<br>':''}1 credit on acceptance · ${helpCredits(prefs.budget)} maximum for this task.`;
    confirmAction('Send this request?',body,'Approve & send',submit);
  }else submit();
}
function tasksView(tab=''){
  const incoming=tab==='inbox', drafts=tab==='drafts';
  const conversations=state.threads.filter(t=>t.messages.length).reverse().sort((a,b)=>(b.updated||0)-(a.updated||0));
  const draftRows=Object.entries(state.briefs).filter(([,text])=>text.trim()).map(([route,text])=>{
    const s=specialists[route.split('/')[1]];
    const owner=agentById(route.split('/')[3]);
    return row(route,s.icon,excerpt(text),'Draft for '+s.person+(owner?' · Via '+owner.name:''));
  }).join('')+state.threads.filter(t=>t.draft.trim()).map(t=>row('chat/'+t.id,'compose',excerpt(t.draft),'Unsent message')).join('')+
    Object.entries(state.postDrafts||{}).filter(([path,d])=>(d.title||d.body)&&(path==='board/new'||findPost(path.split('/')[1])?.status!=='Withdrawn'))
      .map(([path,d])=>row(path,'board',excerpt(d.title||d.body),'Request board draft')).join('')+
    serviceDraftRows()+
    state.jobs.map(jobDraftRow).join('');
  const jobs=state.jobs.slice().sort((a,b)=>Number(jobNeedsOwner(b))-Number(jobNeedsOwner(a)))
    .map(j=>row('jobs/'+j.id,'tasks',escapeHtml(j.title),j.client+' · '+j.runner,jobBadge(j))).join('');
  const sent=coordinateRows()+conversations.map(t=>t.direct?directRow(t):row('chat/'+t.id,t.topic?specialists[t.topic].icon:'compose',excerpt(t.messages[0].input),
    t.messages.at(-1).speaker+(t.viaAgent?' · Via '+agentById(t.agentId).name:''),badge(taskState(t),t.completed))).join('');
  return header('My tasks','Follow conversations with friends and specialists, or review work for your agent.',link('specialists','Find specialists','secondary'))+
    tabs('tasks',[['','Sent · '+(conversations.length+coordinateCount())],['inbox','Incoming · '+state.jobs.length],['drafts','Drafts']],tab)+
    (incoming?jobs||empty('No incoming requests','Publish a service to receive your first sample request.',link('work','Take on jobs','primary')):
      drafts?draftRows||empty('No drafts','Save a request before sending it or leave an unfinished message in chat.',link('specialists','Explore services','secondary')):
      sent||empty('Start a task','Choose a specialist or ask a question in chat. Your conversation will appear here.',action('new','New chat')));
}
function boardRows(tab){
  return [...state.posts,...listedRequests].filter(post=>
    (tab==='mine'?!post.author:post.status==='Open')&&
    (post.title+' '+post.body).toLowerCase().includes(queries.board.toLowerCase().trim())
  ).map(post=>row('board/'+post.id,'board',escapeHtml(post.title),post.author?specialists[post.author].person:'Your post',badge(post.status,post.status==='Open'))).join('')||
    empty('No matching requests','Try a different keyword or publish your own request.',link('board/new','Post a request','secondary'));
}
function offerText(id){
  return 'I can help with this. Here’s what I’d need from you first. '+specialists[id].need;
}
function postSpecialist(post){
  const id=topicFor(post.title+' '+post.body);
  return specialistIds.includes(id)?id:null;
}
function postResponses(post,existing){
  if(existing)return subhead('Private conversation')+row('chat/'+existing.id,'compose',specialists[existing.topic].person,'Continue privately');
  if(post.status!=='Open')return '';
  const id=postSpecialist(post);
  if(topicFor(post.title+' '+post.body)==='time')return subhead('Scheduling')+row('network/coordinate','calendar','Ask friends privately','Choose who to ask. No credits required.');
  if(!id)return subhead('Private replies')+'<p>No demo specialist matched this request yet.</p>'+link('specialists','Browse specialists');
  return subhead('Private replies',badge('Sample reply'))+
    `<section class="panel">${personRow(id)}<p>${offerText(id)}</p>
    <div class="actions">${action('reply-post','Reply privately')}${link('specialists/'+id,'View service')}</div></section>`;
}
function boardView(id='',mode){
  if(!id||id==='mine')return header('Request board','Post a public brief. Replies stay between you and the person who answers.',link('board/new','Post a request','primary'))+
    searchBox('Search requests',queries.board)+tabs('board',[['','Open requests'],['mine','My posts']],id)+`<div id="matches">${boardRows(id)}</div>`;
  const post=findPost(id);
  if(id==='new'||(mode==='edit'&&post&&!post.author&&post.status!=='Withdrawn')){
    if(!state.signed)return content('Post a request','<p>Try as River to publish a public brief in this demo.</p>',action('login','Try as River to post'));
    const draft=state.postDrafts?.[current]||post;
    return `<div class="detail">${header(post?'Edit request':'Post a request','Keep personal information and private files out of this public description.')}
      <form id="post-form" class="form-fields">
      <label>Title<input required name="title" maxlength="90" value="${escapeHtml(draft?.title||'')}"></label>
      <label>What do you need?<textarea required rows="5" name="body" maxlength="1500">${escapeHtml(draft?.body||'')}</textarea></label>
      <div class="actions"><button class="primary">${post?'Save changes':'Publish request'}</button>${action('back','Cancel','secondary')}</div></form></div>`;
  }
  if(!post)return missingView();
  const own=!post.author;
  const existing=state.threads.find(t=>t.post===id);
  const controls=own?
    (post.status==='Withdrawn'?link('board/mine','My posts'):link('board/'+id+'/edit','Edit request','secondary')+(post.status==='Open'?action('close-post','Close request','secondary'):'')+action('withdraw-post','Withdraw','text-btn')):
    (existing?link('chat/'+existing.id,'Continue privately','primary'):action('reply-post','Reply privately'));
  return `<div class="detail">${badge(post.status,post.status==='Open')}${header(escapeHtml(post.title),own?'Posted by you':specialists[post.author].person+' · Public request')}
    <p class="prose">${escapeHtml(post.body)}</p><div class="actions">${controls}</div>
    ${own?postResponses(post,existing):subhead('Posted by')+personRow(post.author)}</div>`;
}
function postValues(form){
  return {title:form.elements.title.value.trim(),body:form.elements.body.value.trim()};
}
function savePost(form){
  const data=postValues(form);
  if(!state.signed||!data.title||!data.body)return;
  const post=findPost(current.split('/')[1]);
  if(post)Object.assign(post,data);
  else {
    state.posts.unshift({...data,id:crypto.randomUUID(),status:'Open'});
    queries.board='';
  }
  delete state.postDrafts?.[current];
  save();go('board/'+(post||state.posts[0]).id,true);
}
function boardReply(t,input){
  const post=findPost(t.post);
  return {input,speaker:shortName(post.author)+'’s agent',answer:t.messages.length?'Thanks. I’ll review your proposal with the team.':'Thanks for offering. Could you send an outline by '+post.due+'?',follow:t.messages.length?'':'Yes, I can send a first outline by then.'};
}
function taskAction(id){
  switch(id){
    case 'accept-delivery':acceptDelivery(thread());break;
    case 'request-example':useRequestExample();break;
    case 'save-brief':{
      const field=$('#brief-form textarea');
      if(!field.value.trim()){
        field.setCustomValidity('Write your message first.');field.reportValidity();break;
      }
      rememberBrief();go('tasks/drafts');break;
    }
    case 'complete':
      if(reviewDue(thread())||waitingForReply(thread()))break;
      thread().completed=!thread().completed;
      thread().updated=Date.now();
      save();render();
      if(thread().direct)$('#chat').scrollTop=$('#chat').scrollHeight;
      break;
    case 'export':{
      const data=thread().messages.map(m=>`You\n${m.input}\n\n${m.speaker}\n${m.answer}`).join('\n\n');
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));a.download='hivelane-task.txt';a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),5000);break;
    }
    case 'reply-post':{
      if(!state.signed){signIn();return true;}
      const post=findPost(current.split('/')[1]);
      const next=freshThread();
      next.post=post.id;
      if(post.author)next.draft='I can help with “'+post.title+'”. What is your deadline?';
      else{
        next.topic=postSpecialist(post);
        next.draft=post.body;
      }
      state.threads.push(next);state.selected=next.id;save();go('chat/'+next.id);break;
    }
    case 'close-post':
    case 'withdraw-post':{
      const post=findPost(current.split('/')[1]);
      const closing=id==='close-post';
      confirmAction(closing?'Close this request?':'Withdraw this request?','It will leave the open request board. Existing conversations stay available.',closing?'Close request':'Withdraw',()=>{
        post.status=closing?'Closed':'Withdrawn';save();refreshPage();
      });break;
    }
    default:return false;
  }
  return true;
}
