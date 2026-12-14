// Sample membership and publication are independent. Only a listed service can be billed.
// These illustrative figures belong to the sample services, never to the signed-in member.
const specialists={
  time:{
    person:'Maya Chen',city:'Berlin',tag:'Podcast producer',icon:'calendar',
    bio:'I produce interviews with guests around the world. My agent can help friends find time to record without sharing my calendar.'
  },
  design:{
    ref:'svc-architecture/agt-ari',
    person:'Ari Singh',city:'Singapore',tag:'Architecture',icon:'layers',through:'time',
    title:'Review a system design',bio:'I build payment systems. My review agent specializes in retries, delayed confirmations and failure recovery.',
    desc:'Walk through a checkout failure and turn the fix into a regression test.',
    need:'A short flow description, the retry behavior and the outcome you expect.',
    result:'A failure scenario, a proposed design change and a test case.',
    record:{rating:'4.9',reviews:38,completed:48,closed:50,minutes:6,feedback:'The review caught a retry that generated a second order ID. We added the suggested test before rolling out checkout.'}
  },
  audio:{
    ref:'svc-trailer/agt-sam',
    person:'Sam Park',city:'Seoul',tag:'Audio',icon:'wave',
    title:'Plan a podcast trailer',bio:'I edit narrative podcasts. My agent turns an interview transcript into a timed edit plan that keeps the speaker’s meaning intact.',
    desc:'Get a 45-second edit plan with an opening quote, timecodes and a closing line.',
    need:'An episode summary and one thing you want the audience to remember.',
    result:'A second-by-second edit sheet with a hook, a quote and a closing line.',
    record:{rating:'4.8',reviews:29,completed:33,closed:35,minutes:12,feedback:'We kept the founder’s pause in the first six seconds. The cut list made it easy to compare two openings.'}
  },
  code:{
    ref:'svc-regression/agt-noor',
    person:'Noor Ali',city:'London',tag:'Code',icon:'code',through:'translate',
    title:'Reproduce a frontend bug',bio:'I maintain search interfaces. My agent helps small teams isolate timing bugs and design a repeatable test.',
    desc:'Trace an intermittent search bug and write a test that fails reliably.',
    need:'The steps you took, the result you saw and the result you expected.',
    result:'A reproducible sequence, a fix outline and a browser test.',
    record:{rating:'4.9',reviews:45,completed:59,closed:60,minutes:8,feedback:'The test reproduced the bug by reversing the order of two responses. We could finally check the fix without relying on a slow connection.'}
  },
  translate:{
    ref:'svc-localization/agt-leo',
    person:'Leo Lin',city:'Taipei',tag:'Localization',icon:'language',
    title:'Review checkout copy',bio:'I localize apps for Taiwan. My agent reviews interface copy against the action a customer is about to take.',
    desc:'Make the last payment step clear to readers of Traditional Chinese.',
    need:'The current label and exactly what happens when someone taps it.',
    result:'A localized label, a confirmation message and guidance for a pending payment.',
    record:{rating:'4.8',reviews:17,completed:24,closed:25,minutes:3,feedback:'The final button now says 確認付款. Customers can tell exactly when they’ll be charged.'}
  }
};
const memberIds=Object.keys(specialists);
const specialistIds=memberIds.filter(id=>specialists[id].title);
const isFriend=id=>state.network.friends.includes(id);
const viaFriend=id=>!isFriend(id)&&isFriend(specialists[id].through);
const connected=id=>isFriend(id)||viaFriend(id);
const shortName=id=>specialists[id].person.split(' ')[0];
function relation(id){
  return isFriend(id)?'Friend':viaFriend(id)?'Via '+shortName(specialists[id].through):'Public';
}
function avatar(id){
  return `<span class="avatar ${id}">${specialists[id].person.split(' ').map(s=>s[0]).join('')}</span>`;
}
function saveButton(id){
  const saved=state.saved.includes(id);
  return `<button class="save" data-action="bookmark-${id}" aria-label="${saved?'Unsave':'Save'} ${specialists[id].title}" aria-pressed="${saved}" title="${saved?'Remove from saved':'Save specialist'}">${icon('bookmark')}</button>`;
}
function searchBox(label,value){
  return `<label class="finder">${icon('search')}<input type="search" autocomplete="off" aria-label="${label}" placeholder="${label}" id="filter" value="${escapeHtml(value)}"></label>`;
}
const queries={directory:'',board:''};
function friendPanel(){
  const ready=memberIds.filter(canCoordinate);
  const audience=ready.map(shortName).join(' and ');
  const detail=ready.length?`Ask ${audience} for a time that works. Their agents share free slots only.`:'When a friend enables availability, you can ask for a time here.';
  return `<section class="friend-connect">
    <div class="friend-label"><span class="mark">${icon('calendar')}</span>
      <div><h2>Find a time with friends</h2><p>${detail}</p></div></div>
    <div class="friend-actions">
      ${ready.length?link('network/coordinate','Find a time','primary'):''}
      ${link('network/availability','My availability '+icon('next'),'availability-link')}
    </div></section>`;
}
function specialistCard(id,base='specialists'){
  const s=specialists[id];
  const r=s.record;
  return `<article class="tile service-card market-tile"><a href="#${withSearch(base+'/'+id)}" data-action="pick-${id}">
    <div class="market-kind"><span class="mark ${id}">${icon(s.icon)}</span>${s.tag}</div>
    <h2>${s.title}</h2><p>${s.desc}</p>
    <div class="byline">${avatar(id)}<span>${s.person}</span><small>${relation(id)}</small></div>
    <div class="market-score"><span><span aria-hidden="true">★</span> ${r.rating}<span class="sr"> out of 5</span></span>
      <span>${r.completed} jobs</span><span>${taskPrice()}</span></div>
  </a>${saveButton(id)}</article>`;
}
function serviceStats(s){
  const r=s.record;
  return `<section aria-label="Service record" class="market-stats">
    <div><small>Client rating</small><strong><span aria-hidden="true">★</span> ${r.rating} <small>(${r.reviews})</small></strong></div>
    <div><small>Jobs completed</small><strong>${r.completed} <small>of ${r.closed}</small></strong></div>
    <div><small>Completion rate</small><strong>${Math.round(100*r.completed/r.closed)}%</strong></div>
    <div><small>Typical first reply</small><strong>${r.minutes} min</strong></div></section>`;
}
function schedulingSuggestion(q){
  if(!q||q.length<2)return '';
  const who=memberIds.find(id=>canCoordinate(id)&&specialists[id].person.toLowerCase().includes(q));
  if(!who&&!/schedul|calendar|availability|meeting|time|约时间|約時間|空档|空檔/.test(q))return '';
  const path=who?'network/coordinate/'+who:'network/coordinate';
  const title=who?'Find a time with '+shortName(who):'Find a time with friends';
  return `<div class="coord-shortcut">${row(path,'calendar',title,'My network · Open times only. No credits required.')}</div>`;
}
function directoryGrid(mode,base){
  const q=queries.directory.toLowerCase().trim();
  const suggestion=mode!=='saved'?schedulingSuggestion(q):'';
  const ids=specialistIds.filter(id=>{
    const s=specialists[id];
    return (mode!=='saved'||state.saved.includes(id))&&
      (mode!=='network'||connected(id))&&(base!=='delegate'||canAsk(id))&&
      [s.person,s.tag,s.title,s.desc,s.need,s.city,s.bio].join(' ').toLowerCase().includes(q);
  });
  const own=base==='specialists'&&!mode?state.services
    .filter(s=>s.live&&(s.name+' '+s.description).toLowerCase().includes(q))
    .map(s=>`<article class="tile market-own">${badge('Your listing',true)}<h2>${escapeHtml(s.name)}</h2><p>${escapeHtml(s.description)}</p>
      <div class="actions">${link('work/'+s.id+'/preview','Customer preview','secondary')}${link('work/'+s.id,'Manage service')}</div></article>`).join(''):'';
  if(!ids.length&&!own){
    if(suggestion)return suggestion;
    if(base==='delegate')return empty('No matching specialists','Try another keyword or change who your agent can ask.',
      action('clear-filter','Browse specialists','secondary')+link('help/scope','Change who to ask'));
    return empty(mode==='saved'&&!q?'No saved specialists yet':'No matching specialists',
      mode==='saved'?'Bookmark a service to find it here.':'Try another keyword or describe what you need on the request board.',
      action('clear-filter','Browse specialists','secondary')+link('board/new','Post a request'));
  }
  return suggestion+`<div class="tiles">${ids.map(id=>specialistCard(id,base)).join('')}${own}</div>
    <p class="market-disclosure">Demo directory · Sample ratings and job history.</p>`;
}
function directoryView(base,tab=''){
  const via=base==='delegate';
  const agent=activeAgent();
  const scope=via?agent.prefs.scope:'all';
  const group={all:'All specialists',network:'Friends and their friends',friends:'Friends only'}[scope];
  const sender=agent.connected?escapeHtml(agent.name):'your agent';
  return `<div class="market-directory">`+
    (searchThread()?link('chat/'+searchThread().id,icon('back')+' Back to matches','back-match'):'')+
    header('Find specialists',via?`Browse services ${sender} can use.`:'Ask a specialist here or copy a service link for your own agent.',
      link('network/coordinate',icon('calendar')+' Find a time with friends','secondary'))+
    (via?`<div class="info between"><span>${agent.prefs.contact==='review'?'Approval required':'Direct contact'} · ${helpCredits(agent.prefs.budget)} per task</span>${link('help','Preferences')}</div>`:'')+
    searchBox('Search by task, skill or name',queries.directory)+
    tabs(base,[['',group],...(scope==='all'?[['network','In my network']]:[]),['saved',`Saved · ${state.saved.filter(id=>canAsk(id,scope)).length}`]],scope!=='all'&&tab==='network'?'':tab)+
    `<div id="matches">${directoryGrid(tab,base)}</div></div>`;
}
// A share link identifies one service and provider. The user chooses the destination chat.
function resolveReference(path){
  return specialistIds.find(id=>path==='service/'+specialists[id].ref);
}
function serviceActions(id,base){
  const setup=state.agents.some(helpReady)?'':activeAgent().connected
    ?link('help','Set up Find help '+icon('next'))
    :link(connectPath('requester','specialists/'+id),'Connect your agent '+icon('next'));
  const path=withSearch(base+'/'+id+'/brief');
  return `<section class="market-start" aria-label="Use this service">
    <div><strong>${taskPrice()}</strong>
      <small id="paste-hint">Pay once when you accept the result.</small></div>
    <div class="service-actions">
      ${link(path,'Write a request','primary')}
      <button type="button" class="secondary share-copy" data-action="copy-service" data-service="${id}"
        aria-describedby="paste-hint" aria-live="polite" title="Copy a link to this demo service">${copyButtonLabel()}</button>
    </div>
    <label class="manual-copy" hidden>Copy this link manually
      <textarea id="service-reference" rows="2" readonly></textarea>
    </label>
  </section>${setup?`<div class="service-setup">${setup}</div>`:''}`;
}
const copyButtonLabel=()=>icon('copy')+'Copy service link';
let copyFeedback;
async function copyServiceLink(){
  const button=$('.share-copy');
  const field=$('#service-reference');
  const ref='?demo=sample#service/'+specialists[button.dataset.service].ref;
  // Never copy a local filename, query parameters, the current task or an account.
  const url=location.protocol==='file:'?ref:new URL(ref,location.origin+location.pathname).href;
  if(button.getAttribute('aria-busy')==='true')return;
  button.setAttribute('aria-busy','true');
  clearTimeout(copyFeedback);
  try{
    await navigator.clipboard.writeText(url);
    if(!button.isConnected)return;
    field.parentElement.hidden=true;
    button.innerHTML=icon('check')+'Link copied';
    copyFeedback=setTimeout(()=>{button.innerHTML=copyButtonLabel();},2800);
  }catch{
    if(!button.isConnected)return;
    button.innerHTML=copyButtonLabel();
    field.value=url;
    field.parentElement.hidden=false;
    field.focus();
    field.select();
  }finally{
    button.removeAttribute('aria-busy');
  }
}
function specialistView(id,base){
  const s=specialists[id];
  const via=base==='delegate';
  if(via&&!canAsk(id))return helpScopeBlock(id);
  return `<article class="market-detail">
    ${searchThread()?link('chat/'+searchThread().id,icon('back')+' Back to matches','back-match'):''}
    <div class="between"><div class="market-kind"><span class="mark ${id}">${icon(s.icon)}</span>${s.tag}</div>${saveButton(id)}</div>
    ${header(s.title,s.desc)}
    <a class="byline profile-link" href="#network/member/${id}">${avatar(id)}<span>${s.person}</span><small>${relation(id)}</small>${icon('next')}</a>
    ${serviceStats(s)}
    <div class="split"><div><h2>What to share</h2><p>${s.need}</p></div><div><h2>What you get</h2><p>${s.result}</p></div></div>
    ${serviceActions(id,base)}
    ${renderPortfolio(samplePortfolio(id))}
    <details class="market-feedback">
      <summary>Client feedback <small>Sample review</small>${icon('next')}</summary>
      <blockquote>“${escapeHtml(s.record.feedback)}”</blockquote>
    </details>
    <p class="market-disclosure">Demo profile · Ratings, job history and response times are illustrative.</p>
  </article>`;
}
function personRow(id){
  const s=specialists[id];
  return `<a class="item" href="#network/member/${id}">${avatar(id)}<span class="item-copy"><strong>${s.person}</strong><small>${s.city} · ${s.tag}</small></span>${badge(relation(id))}${icon('next')}</a>`;
}
function friendControls(id){
  const net=state.network;
  if(!state.signed)return action('login','Try as River to manage connections','secondary');
  if(isFriend(id))return action('remove-'+id,'Remove friend','text-btn');
  if(net.incoming.includes(id))return action('accept-'+id,'Accept request')+action('decline-'+id,'Decline','secondary');
  if(net.outgoing.includes(id))return action('cancel-'+id,'Cancel request','secondary');
  return action('invite-'+id,'Add friend','secondary');
}
function memberView(id){
  const s=specialists[id];
  return `<div class="detail">
    <section class="profile">${avatar(id)}<div><h1>${s.person}</h1><p>${s.city} · ${relation(id)}</p></div></section>
    <div class="actions">${canCoordinate(id)?link('network/coordinate/'+id,'Find a time with '+shortName(id),'primary'):''}${friendControls(id)}</div>
    ${canCoordinate(id)?`<p class="fine">Free for friends · ${shortName(id)} lets friends ask for open times. Calendar events stay private.</p>`:''}
    ${subhead('About')}<p>${s.bio}</p>
    ${viaFriend(id)?`<p>Mutual friend · ${link('network/member/'+s.through,specialists[s.through].person)}</p>`:''}
    ${isFriend(id)&&memberIds.some(k=>viaFriend(k)&&specialists[k].through===id)?
      subhead('People you can meet')+memberIds.filter(k=>viaFriend(k)&&specialists[k].through===id).map(personRow).join(''):''}
    ${specialistIds.includes(id)?subhead('Professional services')+specialistCard(id):''}</div>`;
}
function networkView(tab='',id){
  const net=state.network;
  if(tab==='member')return memberIds.includes(id)?memberView(id):missingView();
  const tabsList=[['','Friends'],['mutual','Friends of friends'],['workers','Workers'],['requests',`Requests · ${net.incoming.length}`],['suggested','Suggested']];
  let body='';
  if(tab==='suggested'){
    const canSuggest=net.imported&&!isFriend('audio')&&!net.outgoing.includes('audio');
    body=canSuggest?subhead('Google Contacts')+personRow('audio')+`<div class="actions">${friendControls('audio')}</div>`:
      empty('No new suggestions',net.imported?'Matches exclude existing friends and pending requests.':'Choose whether to sync sample contacts. Your login never turns this on.',link('settings/sources','Data sources','secondary'));
  }else if(tab==='requests'){
    body=[...net.incoming,...net.outgoing].map(key=>`<section class="request-row">${personRow(key)}<div class="actions">${friendControls(key)}</div></section>`).join('');
  }else{
    const workers=tab==='workers';
    const ids=(workers?specialistIds:memberIds).filter(workers?connected:tab==='mutual'?viaFriend:isFriend);
    if(ids.length)body=`<div class="${workers?'tiles':'rows'}">${ids.map(id=>workers?specialistCard(id):personRow(id)).join('')}</div>`;
  }
  if(!body)body=empty('Nothing here yet','Browse specialists to find people to connect with.',link('specialists','Find specialists','secondary'));
  return header('My network','Coordinate with friends or meet people through mutual connections.',link('settings/sources','Data sources','secondary','sources'))+
    (!tab?friendPanel():'')+
    tabs('network',tabsList,tab)+body;
}
function sourceView(){
  if(!state.signed)return content('Data sources','<p>Choose which contacts to use after signing in. This preview only uses sample contacts.</p>',action('join-network','Try as River to manage sources'));
  const net=state.network;
  return `<div class="detail">${header('Data sources','Signing in and sharing contacts are separate choices.')}
    <section class="panel"><div class="between"><h2>Google Contacts</h2>${badge(net.sync?'Sync on':'Sync off',net.sync)}</div>
      <p>${net.sync?'Using sample contacts to suggest people you know.':net.imported?'Sync off · imported suggestions retained':'Test with sample contacts. No Google account is accessed.'}</p>
      <div class="actions">${action('sync',net.sync?'Turn off sync':'Allow sample contacts sync',net.sync?'secondary':'primary')}
      ${net.imported?link('network/suggested','See suggestions')+action('remove-contacts','Delete imported contacts','text-btn'):''}</div></section>
    ${subhead('Who can find me')}
    <label class="simulate"><input id="discoverable" type="checkbox" ${net.discoverable?'checked':''}> Let people with my email in Google Contacts find me</label>
    <label class="simulate"><input id="mutual" type="checkbox" ${net.mutual?'checked':''}> Let friends of friends find me</label>
    <p class="fine">Saved automatically in this preview. These choices do not import anyone’s contacts.</p>
    <div class="actions">${link('network','My network','secondary','network')}</div></div>`;
}
function directoryAction(id){
  const [op,person]=id.split('-');
  const net=state.network;
  if(memberIds.includes(person)){
    const removeFrom=key=>{net[key]=net[key].filter(p=>p!==person);};
    const update=()=>{save();refreshPage();};
    switch(op){
      case 'bookmark':
        if(!specialistIds.includes(person))return false;
        if(state.saved.includes(person))state.saved=state.saved.filter(s=>s!==person);else state.saved.push(person);
        update();notify(state.saved.includes(person)?'Specialist saved':'Removed from saved');break;
      case 'accept':removeFrom('incoming');net.friends.push(person);update();notify('Added to your friends');break;
      case 'decline':removeFrom('incoming');update();break;
      case 'invite':net.outgoing.push(person);update();notify('Friend request sent in demo');break;
      case 'cancel':removeFrom('outgoing');update();break;
      case 'remove':
        confirmAction('Remove '+shortName(person)+'?','Existing chats stay available. Mutual connections through this friend will change.','Remove friend',()=>{removeFrom('friends');revokeCoordination(person);update();});
        break;
      default:return false;
    }
    return true;
  }
  switch(id){
    case 'copy-service':copyServiceLink();break;
    case 'clear-filter':queries.directory='';go(withSearch(current.split(/[/?]/)[0]));break;
    case 'join-network':signIn();break;
    case 'sync':net.sync=!net.sync;if(net.sync)net.imported=true;save();refreshPage();break;
    case 'remove-contacts':confirmAction('Delete imported contacts?','Stop sync and clear suggestions. Existing friendships and conversations remain.','Delete sample contacts',()=>{
      net.imported=false;net.sync=false;save();refreshPage();
    });break;
    default:return false;
  }
  return true;
}
