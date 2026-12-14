// Matching is private and free. Only a reviewed message starts a specialist task.
const discoveryTopics={
  design:/\b(architect\w*|system design|review (?:a |my |our )?design|design review|duplicate (orders?|charges?)|database|retries|retry\w*|time[ -]?outs?|payments?|orders?|idempoten\w*|ari)\b|架[构構]|系[统統]|重[试試]|重[複复]|支付|扣款|[订訂][单單]|超[时時]|[资資]料[库庫]|数据[库庫]/i,
  code:/\b(noor|front[ -]?end|search|stale|queries|query|regression|browser|javascript|debounc\w*|race condition|bugs?|code|react)\b|前端|搜索|搜[寻尋]|[浏瀏][览覽]器|代[码碼]|程式|[异異]步|回[归歸]/i,
  audio:/\b(sam|audio|trailers?|interviews?|podcasts?|episodes?|editing|edit|sound|recordings?|teaser)\b|[剪编編][辑輯]|播客|[音声聲][频頻音]|[访訪][谈談]|[预預]告|[录錄]音/i,
  translate:/\b(leo|locali[sz]\w*|translations?|translat\w*|microcopy|button|labels?|chinese|taiwan|checkout copy)\b|翻[译譯]|[简簡繁][体體]|文案|本地化|按[钮鈕]|[台臺][湾灣]/i
};
const matchReasons={
  design:'Ari’s agent checks what happens when a payment succeeds but the order confirmation arrives late.',
  code:'Noor’s agent can reproduce a search bug by changing the order in which responses arrive.',
  audio:'Sam’s agent turns an interview into a 45-second trailer plan with quotes and timecodes.',
  translate:'Leo’s agent reviews checkout labels for Taiwan so buyers know when they’ll be charged.'
};
function matchingTopics(input){
  const choices=Object.keys(discoveryTopics).filter(id=>discoveryTopics[id].test(input));
  if(!choices.length&&/checkout|结账|結帳/i.test(input))return ['design'];
  return choices;
}
function topicFor(input){
  return isSchedulingRequest(input)?'time':matchingTopics(input)[0]||null;
}
function searchThread(path=current){
  const from=new URLSearchParams(path.split('?')[1]).get('from');
  return from&&state.threads.find(t=>t.id===from&&t.search&&!t.topic);
}
function withSearch(path,origin=searchThread()){
  return origin?path+'?from='+origin.id:path;
}
function findSpecialists(t,input){
  (t.search??=[]).push(input);
  t.draft='';
  receipt='';
  if(!inPrivate())setRoute('chat/'+t.id,true);
  save();
  render();
  $('#rail [data-action=new]').removeAttribute('aria-current');
  $('#chat').scrollTop=0;
}
function searchHistory(t){
  const earlier=t.topic?t.search:t.search.slice(0,-1);
  if(!earlier.length)return '';
  return `<details class="prior-search"><summary>${icon('private')}${t.topic?'Your original search':'Earlier details'} · Only you</summary>
    ${earlier.map(input=>`<p>${escapeHtml(input)}</p>`).join('')}</details>`;
}
function matchCard(id,t){
  const s=specialists[id];
  const write=inPrivate()?action('private-request-'+id,'Write a request'):
    link(withSearch('specialists/'+id+'/brief',t),'Write a request','primary');
  const profile=inPrivate()?'':link(withSearch('specialists/'+id,t),'View profile '+icon('next'),'match-profile');
  return `<section class="match-card" aria-label="${s.title}">
    <div class="match-heading"><span class="mark ${id}">${icon(s.icon)}</span>
      <div><h2>${s.title}</h2><span>${s.person} · ${relation(id)}</span></div>
      <span class="match-rating"><span aria-hidden="true">★</span> ${s.record.rating}</span>
    </div>
    <p>${matchReasons[id]}</p>
    <div class="match-meta">${s.record.completed} jobs · Typically replies in ${s.record.minutes} min · ${taskPrice()}</div>
    <div class="match-actions">${write}${profile}</div>
  </section>`;
}
function discoveryView(t){
  const input=t.search.at(-1);
  // A follow-up such as “only after 30 seconds” can refine the existing task.
  const ids=t.search.slice().reverse().map(matchingTopics).find(matches=>matches.length)||[];
  const suggestions=ids.length
    ?ids.map(id=>matchCard(id,t)).join('')
    :`<p class="clarify-copy">What would you like a specialist to do? Add a detail below or choose a service to explore.</p>
      <div class="match-options">${specialistIds.map(id=>action('narrow-'+id,icon(specialists[id].icon)+specialists[id].title,'match-option')).join('')}</div>`;
  return `<div class="discovery">${searchHistory(t)}
    <p class="question">${escapeHtml(input)}</p>
    <div class="speaker"><img src="/assets/brand/icons/workspace-mark.svg" alt="">Hivelane</div>
    <div class="match-content">
      ${ids.length?`<p>${ids.length===1?'I found a specialist for your task.':'These specialists cover different parts of your task.'}</p>`:''}
      ${suggestions}
      <div class="match-foot"><span>${icon('private')}Free search · Only you can see it.</span>
        ${inPrivate()?'':link(withSearch('specialists',t),'Browse specialists '+icon('next'))}</div>
    </div></div>`;
}
function privateRequest(id){
  const t=thread();
  if(!inPrivate()||!t.search||t.topic||!specialistIds.includes(id))return;
  if(!available()){openModal(state.signed?'plans':'signup');return;}
  const body=`<p>${specialists[id].title} · ${taskPrice()} on acceptance. Questions are free.</p>
    <label>Your message<textarea required maxlength="4000" id="private-request">${escapeHtml(searchBrief(t))}</textarea></label>
    <p>Only this message goes to ${shortName(id)}’s agent. This chat stays out of history.</p>`;
  openModal('private-request',dialogContent('Write a request',body,action('private-send-'+id,'Send request')+action('close','Cancel','secondary')));
}
function discoveryAction(id){
  const target=id.split('-').at(-1);
  if(!specialistIds.includes(target))return false;
  const t=thread();
  if(id.startsWith('narrow-')){
    findSpecialists(t,specialists[target].title);
  }else if(id.startsWith('private-request-')){
    privateRequest(target);
  }else if(id.startsWith('private-send-')&&inPrivate()&&!t.topic){
    const field=$('#private-request');
    const value=field.value.trim();
    if(!value){field.focus();return true;}
    closeModal();
    startDirectRequest(t,target,value);
  }else return false;
  return true;
}
function searchBrief(t){
  return t.search.join('\n\n').slice(0,4000);
}
