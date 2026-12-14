// The same local conversation is used for a recommendation and a directory selection.
const isSearching=t=>t.search&&!t.topic;
const waitingForReply=t=>Boolean(t.messages.at(-1)?.due);
function directBrief(id){
  const s=specialists[id], origin=searchThread();
  const draft=state.briefs[current]??(origin?searchBrief(origin):'');
  const back=origin?link('chat/'+origin.id,icon('back')+' Back to matches','back-match'):'';
  return `<div class="detail direct-brief">
    ${back}${header('Write a request','You’ll chat directly with '+shortName(id)+'’s agent here on Hivelane.')}
    <a class="chosen-service" href="#${withSearch('specialists/'+id)}">
      <span class="mark ${id}">${icon(s.icon)}</span><div><strong>${s.title}</strong>
      <small>${s.person} · Typically replies in ${s.record.minutes} min</small></div>${icon('next')}
    </a>
    <form id="brief-form" class="form-fields">
      <div class="request-text">
        <div class="between"><label for="request-body">Your message</label>
        ${origin?'':action('request-example','Use example','text-btn')}</div>
        <textarea name="text" id="request-body" rows="5" maxlength="4000" required
          placeholder="What would you like ${shortName(id)}’s agent to do?">${escapeHtml(draft)}</textarea>
        <p class="fine">${s.need}</p>
      </div>
      <div class="request-terms">
        <div class="between"><strong>${taskPrice()}</strong><span>${available()} left</span></div>
        <small>Pay once when you accept the result. All follow-ups are included.</small>
        <small>${icon('private')}Only the message above goes to ${shortName(id)}’s agent.</small>
      </div>
      <div class="actions"><button class="primary">Send request ${icon('arrow')}</button>
        ${action('save-brief','Save draft','secondary')}</div>
      <small>${state.signed?'You · @river':'Guest'} · Simulated replies · No real charges</small>
    </form></div>`;
}
function useRequestExample(){
  const field=$('#request-body');
  const replace=()=>{
    field.value=templates[current.split('/')[1]].prompt;
    field.setCustomValidity('');
    rememberBrief();
    field.focus();
  };
  if(field.value.trim())confirmAction('Replace your message?','Use the example in place of your current draft.','Use example',replace);
  else replace();
}
function startDirectRequest(t,id,input){
  if(t.topic||t.messages.length)return;
  t.topic=id;
  t.direct=true;
  t.draft=input;
  if(t!==privateThread){
    if(!state.threads.includes(t))state.threads.push(t);
    state.selected=t.id;
    go('chat/'+t.id,true);
  }
  send();
}
function directStatus(t){
  if(t.completed)return [taskState(t),t.settled?'ready':'neutral'];
  if(waitingForReply(t))return ['Waiting for reply','pending'];
  if(reviewDue(t))return ['Ready to review','needs-input'];
  if(t.messages.at(-1)?.needsInput)return ['Your turn','needs-input'];
  return ['Reply received','ready'];
}
function directBadge(t){
  const [label,kind]=directStatus(t);
  return `<span class="status ${kind}">${label}</span>`;
}
function directHeader(t){
  const s=specialists[t.topic];
  return `<div class="direct-heading">
    <div class="between"><a href="#tasks" class="task-back">${icon('back')} My tasks</a>
      ${directBadge(t)}</div>
    <div class="between"><a href="#specialists/${t.topic}" class="chat-service">${s.title}${icon('open')}</a>
      ${taskEndAction(t)}</div>
    <div class="between fine"><span>${shortName(t.topic)}’s agent · ${taskTerms(t)||'Follow-ups included'}</span>
      ${waitingForReply(t)?'':action('export','Save transcript','text-btn')}</div>
  </div>`;
}
function directTurn(t,m,last){
  const who=shortName(t.topic)+'’s agent';
  const response=m.due?`<p class="reply-wait" role="status">${who} is working<span aria-hidden="true">…</span></p>`:
    `<p class="answer">${escapeHtml(m.answer)}</p>`;
  const suggestion=last&&!t.completed&&m.follow?
    `<button class="follow" type="button" data-action="follow">${icon('back')}${escapeHtml(m.follow)}</button>`:'';
  return `<article class="turn direct-turn">
    <p class="question">${escapeHtml(m.input)}</p>
    <div class="speaker">${avatar(t.topic)}${who}<span>${specialists[t.topic].tag}</span></div>
    ${response}${suggestion}</article>`;
}
function directRow(t){
  const s=specialists[t.topic], last=t.messages.at(-1);
  const summary=last.due?'Waiting for '+shortName(t.topic)+'’s agent…':last.answer;
  return `<a href="#chat/${t.id}" class="item sent-task">
    <span class="mark ${t.topic}">${icon(s.icon)}</span>
    <div class="item-copy"><strong>${excerpt(t.messages[0].input)}</strong>
      <span>${shortName(t.topic)}’s agent · ${s.title} · ${t.messages.length} ${t.messages.length===1?'turn':'turns'}</span>
      <small>${escapeHtml(summary)}</small></div>
    ${directBadge(t)}${icon('next')}</a>`;
}
// Only one reply can be pending per task. Refreshing resumes it without a second charge.
function resumeReply(t){
  const pending=t.messages.at(-1);
  if(!pending?.due)return;
  setTimeout(()=>{
    if(!pending.due||t.messages.at(-1)!==pending)return;
    if(t!==privateThread&&!state.threads.includes(t))return;
    Object.assign(pending,specialistReply({topic:t.topic,messages:t.messages.slice(0,-1)},pending.input));
    delete pending.due;
    t.updated=Date.now();
    save();
    if(current==='tasks')refreshPage();
    else if(current.startsWith('chat')&&thread()===t){
      const keepUp=workspace.scrollHeight-workspace.scrollTop-workspace.clientHeight<90;
      render();
      if(keepUp)scrollToReply(t);
    }
  },Math.max(0,pending.due-Date.now()));
}
