// Friends agree to share specific openings. Access in one direction never implies access in the other.
const coordPath='network/coordinate';
const coordDate='Tuesday, Jan 12, 2027';
const coordGuests=['time','translate'];
const coordDurations=[30,45,60];
const canCoordinate=id=>coordGuests.includes(id)&&isFriend(id);
const coordHistory=()=>state.network.meetings||[];
const coordinateCount=()=>coordHistory().length;
const coordNames=guests=>guests.map(shortName).join(' and ');
const coordTitle=guests=>'Find a time with '+coordNames(guests);
const coordDraftKey=()=>current.split('/')[2]||'all';
const coordCurrent=()=>coordHistory().find(m=>m.id===coordDraftKey());
const coordSenderName=agentId=>agentId?agentById(agentId)?.name:'Hivelane’s agent';

function revokeCoordination(id){
  const net=state.network;
  net.shareSlots=(net.shareSlots||[]).filter(k=>k!==id);
  for(const [key,d] of Object.entries(net.meetingDrafts||{})){
    if(key===id)delete net.meetingDrafts[key];
    else d.guests=d.guests.filter(k=>k!==id);
  }
  for(const meeting of coordHistory()){
    if(meeting.guests.includes(id))meeting.closed=true;
  }
}
function coordinateRows(){
  return coordHistory().map(m=>row(coordPath+'/'+m.id,'calendar',coordTitle(m.guests),
    `${m.sender} · Jan 12 · ${m.duration} min · Free`,
    badge(m.closed?'Closed':m.saved?'Draft saved':m.slot!=null?'Draft invitation':'Choose a time',!!m.saved&&!m.closed))).join('');
}
// A scheduling intent opens a private draft. A technical term like “high availability” alone is insufficient.
function isSchedulingRequest(text){
  if(/\b(find (?:a time|a slot|\d+ minutes)|meet(?:ing)? (?:with|time)|schedule (?:a |our |the )?(?:call|meeting|time|recording|podcast))\b/i.test(text))return true;
  if(/\b(when can we (?:meet|record|talk)|when (?:is|are) .+ free|check (?:their|our|everyone’s) (?:availability|calendars?))\b/i.test(text))return true;
  if(/约个?时间|約個?時間|安排会议|安排會議|有空吗|有空嗎/.test(text))return true;
  const friend=coordGuests.some(id=>text.toLowerCase().includes(shortName(id).toLowerCase()));
  return friend&&/有空|空档|空檔|约一下|約一下|一起录|一起錄|have (?:30|45|60) minutes|free to (?:talk|record|meet)|(?:’s|'s|their) (?:availability|calendar)/i.test(text);
}
function coordinateStart(text,friendId=''){
  if(inPrivate()){leavePrivate(()=>coordinateStart('',friendId));return;}
  const words=text?.toLowerCase().match(/[a-z]+/g)||[];
  const named=memberIds.filter(id=>words.includes(shortName(id).toLowerCase()));
  const person=friendId||(named.length===1?named[0]:'');
  const draft=coordDefault(person);
  if(!person&&named.length){
    // Require a fresh choice if even one of the named participants is unavailable.
    draft.guests=named.every(canCoordinate)?named:[];
  }
  if(text?.trim()){
    draft.topic=text.trim();
    const match=text.match(/(30|45|60)\s*(min|分钟|分鐘)/i);
    if(match)draft.duration=Number(match[1]);
  }
  (state.network.meetingDrafts??={})[person||'all']=draft;
  save();go(coordPath+(person?'/'+person:''));
}
function coordDefault(person){
  return {
    topic:'Could we record a podcast together?',
    guests:(person?[person]:coordGuests).filter(canCoordinate),
    duration:45,sender:helpReady(activeAgent())?activeAgent().id:''
  };
}
function coordFromForm(form){
  const fields=new FormData(form);
  return {topic:String(fields.get('topic')||'').trim(),guests:fields.getAll('friend'),
    duration:Number(fields.get('duration')),sender:fields.get('sender')||''};
}
function coordAskLabel(d){
  if(!state.signed)return 'Try as River to continue';
  return d.guests.length===1?'Ask '+shortName(d.guests[0])+'’s agent':'Ask their agents';
}
function coordSummary(d){
  if(!d.guests.length)return 'Select who should receive this message. Only friends who allow scheduling requests are listed.';
  return `${escapeHtml(coordSenderName(d.sender))} will send your message, the date and the duration to ${coordNames(d.guests)} separately. Their agents share only available times.`;
}
function coordPerson(id){
  return `${avatar(id)}<span><strong>${escapeHtml(specialists[id].person)}</strong><small>${escapeHtml(specialists[id].city)}</small></span>`;
}
function coordRequest(person){
  const allowed=coordGuests.filter(canCoordinate);
  if(!allowed.length||person&&!canCoordinate(person)){
    return `<div class="detail">${header('Find a time with friends','Only friends who allow availability requests can participate.')}
      ${empty('Scheduling unavailable',allowed.length?'You can still ask another friend.':'No friends currently allow scheduling requests.',
        allowed.length?link(coordPath,'Choose a friend','primary'):link('network','My network','secondary'))}</div>`;
  }
  const d=state.network.meetingDrafts?.[person||'all']||coordDefault(person);
  d.guests=d.guests.filter(canCoordinate);
  const agent=activeAgent(),ready=helpReady(agent);
  if(d.sender&&(!ready||d.sender!==agent.id))d.sender='';
  return `<div class="detail coord">
    ${header('Find a time with friends','Ask friends’ agents for open times and prepare an invitation.',badge('Free',true))}
    <form id="coord-request">
      <fieldset><legend>Who should we ask?</legend>
        <div class="coord-people">${allowed.map(id=>`<label class="coord-person">
          ${coordPerson(id)}<input type="checkbox" name="friend" value="${id}" ${d.guests.includes(id)?'checked':''}></label>`).join('')}</div>
      </fieldset>
      <div class="coord-when"><div><h3>Sample date</h3><span>${icon('calendar')}${coordDate}</span></div>
        <fieldset><legend>Duration</legend><div class="coord-length">${coordDurations.map(time=>`
          <label><input type="radio" name="duration" value="${time}" ${time===d.duration?'checked':''}><span>${time} min</span></label>`).join('')}</div></fieldset></div>
      <label class="coord-message">Message to each agent<textarea rows="2" name="topic" required maxlength="4000">${escapeHtml(d.topic)}</textarea></label>
      ${ready?`<fieldset><legend>Send through</legend><div class="coord-senders">
        ${[agent.id,''].map(id=>`<label><input type="radio" name="sender" value="${id}" ${id===d.sender?'checked':''}>${escapeHtml(coordSenderName(id))}</label>`).join('')}
        </div></fieldset>`:''}
      <div class="coord-summary">${icon('agent')}<span id="coord-audience" aria-live="polite">${coordSummary(d)}</span></div>
      <div class="actions"><button class="primary" type="submit" ${d.guests.length?'':'disabled'}>${coordAskLabel(d)}</button>
        <small>Simulation only · No credits used</small></div>
    </form>
    <div class="coord-footer">${link('network/availability','Who can ask for my time? '+icon('next'))}</div>
  </div>`;
}

// These sample windows are expressed in London minutes on the fixed January date.
const coordLocations={
  host:{city:'London',offset:0,end:615},
  time:{city:'Berlin',offset:60,end:630},
  translate:{city:'Taipei',offset:480,end:600}
};
const coordTime=(start,id)=>{
  const local=start+coordLocations[id].offset;
  return String(Math.floor(local/60)).padStart(2,'0')+':'+String(local%60).padStart(2,'0');
};
const coordRange=(start,id,duration)=>coordTime(start,id)+'–'+coordTime(start+duration,id);
function coordOpenings(id,duration){
  return [540,555,570].filter(t=>t+duration<=coordLocations[id].end);
}
function coordOptions(m){
  return coordOpenings('host',m.duration).filter(t=>m.guests.every(id=>coordOpenings(id,m.duration).includes(t)));
}
function coordExchange(m){
  const message=(name,body,symbol)=>`<article>${symbol}<div><h3>${escapeHtml(name)}</h3><p class="prose">${escapeHtml(body)}</p></div></article>`;
  const sender=`<span class="avatar">${icon('agent')}</span>`;
  return `<section id="coord-exchange" aria-label="Scheduling conversation">
    ${message(m.sender,m.topic+'\n'+coordDate+' · '+m.duration+' min · Asked '+coordNames(m.guests),sender)}
    ${m.guests.map(id=>{
      const times=coordOpenings(id,m.duration).map(t=>coordTime(t,id));
      return message(shortName(id)+'’s agent',`${shortName(id)} can start at ${new Intl.ListFormat('en',{type:'disjunction'}).format(times)} in ${coordLocations[id].city}.`,avatar(id));
    }).join('')}
    ${message(m.sender,m.slot!=null?'I drafted the invitation for '+coordTime(m.slot,'host')+' in London. Nothing has been sent.':
      `I found ${coordOptions(m).length===1?'one shared time':coordOptions(m).length+' shared times'}. The earliest start is ${coordTime(coordOptions(m)[0],'host')} in London.`,sender)}
  </section>`;
}
function coordInvitation(m){
  const locations=['host',...m.guests];
  return `Hi ${coordNames(m.guests)},\n\n${m.topic}\n${coordDate} · ${m.duration} min\n\n`+
    locations.map(id=>`${coordLocations[id].city} · ${coordRange(m.slot,id,m.duration)}`).join('\n');
}
function coordInviteView(m,closed=false){
  if(m.slot==null)return '';
  const text=escapeHtml(m.drafts[m.slot]??coordInvitation(m));
  if(m.saved||closed)return `<section class="panel" id="coord-saved" tabindex="-1">
    <div class="between"><h2>Invitation draft</h2>${badge(closed?'Read only':'Saved',!closed)}</div>
    <p class="prose">${text}</p><small>Saved in My tasks. No invitation was sent.</small>
    <div class="actions">${closed?'':action('coord-edit','Edit draft','secondary')}</div></section>`;
  return `<form id="coord-invite" class="form-fields">
    <label>Invitation draft<textarea name="invitation" rows="8" maxlength="5000" required>${text}</textarea></label>
    <div class="actions"><button type="submit" class="primary">Save draft</button><small>Only you can see this draft.</small></div>
  </form>`;
}
function coordDetail(m){
  if(!m||!state.signed)return missingView();
  const locations=['host',...m.guests];
  const closed=m.closed||!m.guests.every(canCoordinate);
  const choose=`<section class="coord-options"><h2>Choose a start time</h2>
    ${coordOptions(m).map((t,index)=>`<button type="button" data-action="coord-slot-${index}" aria-pressed="${t===m.slot}">
      ${locations.map(id=>`<span><small>${coordLocations[id].city}</small><b>${coordTime(t,id)}</b></span>`).join('')}
      ${icon('next')}</button>`).join('')}</section>`;
  return `<div class="detail coord">${header(coordTitle(m.guests),`${coordDate} · ${m.duration} minutes · Sample conversation`,badge('Free',true))}
    ${coordExchange(m)}
    ${closed?'<p class="info">This conversation has closed because a participant left your network.</p>':choose}
    ${coordInviteView(m,closed)}
    <div class="coord-footer">${link(coordPath,'Find another time '+icon('next'))} ${link('tasks','My tasks')}</div>
  </div>`;
}
function coordPermissionPage(){
  const heading=header('Who can ask for my time?','Allow individual friends to ask for open times. Asking them for a time leaves these choices unchanged.');
  if(!state.signed)return `<div class="detail coord">${heading}${action('coord-login','Try as River to manage sharing')}</div>`;
  const friends=state.network.friends.filter(id=>Object.hasOwn(specialists,id));
  if(!friends.length)return `<div class="detail">${heading}${empty('No friends yet','Sharing is off.',link('network','My network','secondary'))}</div>`;
  return `<div class="detail coord">${heading}
    <form id="coord-permissions">
      <fieldset><legend>Friends allowed to ask</legend>
        ${friends.map(id=>`<div class="coord-grant">
          <label class="coord-person">${coordPerson(id)}
            <input type="checkbox" name="allow" value="${id}" ${(state.network.shareSlots||[]).includes(id)?'checked':''}></label>
          ${action('coord-preview-'+id,'Preview as '+shortName(id),'text-btn')}
        </div>`).join('')}
      </fieldset>
      <div class="coord-summary">${icon('calendar')}<span>Approved friends receive available times for a specific day and duration. Calendar entries stay private. Contact sync is independent.</span></div>
      <div class="actions"><button type="submit" class="primary">Save permissions</button>${link('network','Back to network')}</div>
      <aside id="coord-preview" class="panel" aria-live="polite" hidden></aside>
    </form></div>`;
}
function coordPreview(id){
  const panel=$('#coord-preview');
  if(!state.signed||!panel||!isFriend(id))return;
  const allowed=(state.network.shareSlots||[]).includes(id);
  panel.hidden=false;
  panel.innerHTML=`<div class="between"><h2>What ${shortName(id)} sees</h2>${badge(allowed?'Allowed':'Private',allowed)}</div>
    <p>${allowed?`${coordDate} · 45 minutes<br>${coordOpenings('host',45).map(t=>coordTime(t,'host')).join(' · ')} London time`:'Your agent shares no availability with this friend.'}</p>
    <small>Sample reply using saved permissions.</small>`;
  panel.scrollIntoView({block:'nearest'});
}
function coordinateView(path){
  const [,section,person,tail]=path.split('/');
  if(tail||section==='availability'&&person)return missingView();
  if(section==='availability')return coordPermissionPage();
  if(!person||Object.hasOwn(specialists,person))return coordRequest(person);
  return coordDetail(coordHistory().find(m=>m.id===person));
}
function coordinateInput(field){
  if(field.form.id==='coord-request'){
    const d=coordFromForm(field.form);
    (state.network.meetingDrafts??={})[coordDraftKey()]=d;
    const button=field.form.querySelector('[type=submit]');
    button.disabled=!d.guests.length;
    button.textContent=coordAskLabel(d);
    $('#coord-audience').innerHTML=coordSummary(d);
    save();
  }else if(field.form.id==='coord-invite'){
    const m=coordCurrent();
    if(m&&!m.closed&&!m.saved&&m.slot!=null){m.drafts[m.slot]=field.value;save();}
  }
}
function coordinateSubmit(form){
  if(!state.signed){signIn();return;}
  if(form.id==='coord-permissions'){
    const grants=new FormData(form).getAll('allow');
    state.network.shareSlots=state.network.friends.filter(id=>grants.includes(id));
    save();refreshPage();notify('Sharing preferences saved.');
    return;
  }
  if(form.id==='coord-request'){
    const d=coordFromForm(form);
    if(!d.topic||!coordDurations.includes(d.duration)||!d.guests.length||!d.guests.every(canCoordinate)){
      notify('Choose a friend who allows scheduling requests.');return;
    }
    if(d.sender&&(d.sender!==activeAgent().id||!helpReady(activeAgent()))){
      notify('Choose an available agent.');return;
    }
    const m={...d,sender:coordSenderName(d.sender),agentId:d.sender,id:crypto.randomUUID(),slot:null,drafts:{}};
    (state.network.meetings??=[]).unshift(m);
    if(activeAgent().taskDraft===d.topic)delete activeAgent().taskDraft;
    if(state.network.meetingDrafts)delete state.network.meetingDrafts[coordDraftKey()];
    save();go(coordPath+'/'+m.id);
    return;
  }
  const m=coordCurrent();
  if(form.id==='coord-invite'&&m&&!m.closed&&m.guests.every(canCoordinate)&&m.slot!=null){
    m.drafts[m.slot]=form.elements.invitation.value.trim();
    m.saved=true;save();refreshPage();$('#coord-saved').focus();
  }
}
function coordinateAction(id){
  if(!id.startsWith('coord-'))return false;
  if(id==='coord-login'){signIn();return true;}
  if(id.startsWith('coord-preview-')){
    coordPreview(id.slice('coord-preview-'.length));return true;
  }
  const m=coordCurrent();
  if(!state.signed||!m||m.closed||!m.guests.every(canCoordinate))return true;
  if(id.startsWith('coord-slot-')){
    const t=coordOptions(m)[Number(id.slice('coord-slot-'.length))];
    if(t==null)return true;
    if(m.slot!==t){m.slot=t;m.saved=false;}
  }else if(id==='coord-edit'&&m.slot!=null)m.saved=false;
  else return false;
  save();refreshPage();
  const panel=$('#coord-invite')||$('#coord-saved');
  panel?.scrollIntoView({block:'nearest'});
  return true;
}
