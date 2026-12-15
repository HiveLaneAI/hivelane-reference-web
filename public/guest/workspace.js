const templates = {
  code:{label:'Noor · Frontend engineer',prompt:'My search results sometimes show an older query. Help me fix it and test it.',steps:[
    ['When I type two queries quickly, I can see the first result overwrite the second. Are you already debouncing the input?','Yes, but two requests can still overlap.'],
    ['Assign each query a sequence number and render the response only if its number still matches the latest query. Cancel the previous request when possible.','Give me the regression test.'],
    ['Start searches for “tea” and “teapot”. Resolve “teapot” first, then “tea”. Only “teapot” results should be visible. Repeat with the input cleared before the first response arrives.','Summarize the change.','delivery'],
    ['The change ignores stale responses and keeps the last query on screen. Add reversed arrival order to the test suite.','Start another task.']
  ]},
  translate:{label:'Leo · Localization editor',prompt:'Our checkout says “Continue” on the last step. What should the button say in Traditional Chinese?',steps:[
    ['Does the tap place the order and charge the card, or take the buyer to another screen?','It charges the card immediately.'],
    ['Use「確認付款」and show the total next to the button. The buyer can see what happens on tap.','Write a short confirmation.'],
    ['「付款成功。你可以在訂單紀錄查看明細。」Use this once payment is confirmed.','What about a pending card charge?','delivery'],
    ['「付款處理中，請稍候。」Keep the button disabled while confirmation is pending.','Start another task.']
  ]},
  time:{prompt:'Find 45 minutes for a podcast with Maya and Leo.'},
  design:{label:'Ari · Systems architect',prompt:'Review my checkout design. We store the order before the payment confirmation arrives. What happens if we retry?',steps:[
    ['The risky handoff is the moment an order is saved but the confirmation times out. Does your retry reuse the original order ID?','The retry creates a new order ID.'],
    ['That can create two orders for one purchase. Give the first attempt a stable order ID and reuse it for each retry. Would a test case help?','Write the acceptance test.'],
    ['Given a saved order, when its first confirmation times out and the retry succeeds, assert one order, one successful payment and one customer receipt.','Summarize this for the design review.','delivery'],
    ['Design review note: retry against the same order and reconcile the outcome before sending the receipt. The team can verify it with the timeout test above.','Start another task.']
  ]},
  audio:{label:'Sam · Podcast editor',prompt:'Help me brief an editor to cut an eight-minute interview into a 45-second trailer.',steps:[
    ['What do you want listeners to remember: the guest’s surprising finding or their advice? Pick one and we can shape the trailer around it.','Lead with the surprising finding.'],
    ['Keep the question and the first complete answer together. Build the cut around that exchange, then use the last few seconds to point to the full episode. Want a timing sheet?','Give me the 45-second timing sheet.'],
    ['0:00–0:05 opening question · 0:05–0:28 guest’s finding · 0:28–0:39 one supporting example · 0:39–0:45 episode invitation. The editor can now select the source audio.','Add a note about preserving context.','delivery'],
    ['Editor’s note: retain any qualification that changes the guest’s meaning. Check the excerpt against the surrounding answer before approval.','Start another task.']
  ]}
};
function freshThread(){return {id:crypto.randomUUID(),messages:[],draft:'',topic:null};}
function initial(){
  try{
    const current=JSON.parse(sessionStorage.getItem(key));
    if(current?.version===2 && current.threads?.length)return current;
    // Carry over anonymous work only. Never restore a simulated member or its balance.
    const old=JSON.parse(sessionStorage.getItem(previousKey));
    if(old?.version===1 && !old.signed && old.threads?.length){
      const guest=emptyWorkspace();
      for(const field of ['threads','selected','saved','briefs','guestUsed','network','agents','agentId']){
        if(Object.hasOwn(old,field))guest[field]=old[field];
      }
      return guest;
    }
  }catch{}
  return emptyWorkspace();
}
function emptyWorkspace(){
  const first=freshThread(),draft=newAgent();
  return {version:2,saved:[],jobs:[],ledger:[],posts:[],briefs:{},guestUsed:0,credits:0,agentId:draft.id,agents:[draft],services:[],network:{sync:false,imported:false,discoverable:false,mutual:false,friends:["time","translate"],outgoing:[],incoming:["code"]},threads:[first],selected:first.id};
}
let state;
let privateThread=null;

let returnFocus=null;
const inPrivate=()=>privateThread!==null;
const thread=()=>privateThread??state.threads.find(t=>t.id===state.selected);
function save(){try{sessionStorage.setItem(key,JSON.stringify(state));}catch{/* Private browser storage may be unavailable. */}}
function escapeHtml(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function available(){return Math.max(0,limits.guest-state.guestUsed);}
function conversationTurn(m, last){
  const follow=last && m.follow ? '<button type="button" class="follow" data-action="follow">'+escapeHtml(m.follow)+'</button>' : '';
  const returned=m.viaAgent ? deliveryNote(thread(),m,last) : '';
  return '<article class="turn"><p class="question">'+escapeHtml(m.input)+'</p>'+
    '<div class="speaker"><img src="/assets/brand/icons/workspace-mark.svg" alt="">'+escapeHtml(m.speaker)+'</div>'+
    '<p class="answer">'+escapeHtml(m.answer)+'</p>'+returned+follow+'</article>';
}
function renderSender(){
  const t=thread();
  const blocked=t.viaAgent && agentById(t.agentId).requester.status!=='ready';
  $('.model span').textContent=t.viaAgent?agentById(t.agentId).name+' → '+templates[t.topic].label.split(' · ')[0]+(blocked?' · Verify replies':''):t.post?'Board · Private conversation':t.topic?templates[t.topic].label:'Hivelane';
  $('#send').setAttribute('aria-label',blocked?'Check reply notifications':'Send message');
}
function render(){
  const t=thread();
  const used=t.messages.length>0||Boolean(t.post||t.search||t.direct);
  const searching=isSearching(t);
  $('#chat').classList.toggle('direct-chat',Boolean(t.direct));
  $('#chat').classList.toggle('finding',Boolean(searching));
  $('#chat').classList.toggle('active-chat',used);
  document.body.classList.toggle('private',inPrivate());
  $('#private').setAttribute('aria-pressed',String(inPrivate()));
  $('#private span').textContent=inPrivate()?'Incognito on':'Incognito';
  $('.welcome h1').textContent=inPrivate()?'An incognito chat.':'Who can help with your task?';
  $('.welcome p').textContent=inPrivate()?'This chat is kept out of history. Leaving it clears its messages.':'Try a task with a sample specialist. Your messages stay in this tab.';
  $('#examples-label').textContent='Demo · No real charges';
  const onPage=!$('#page').hidden;
  $('#how').hidden=used||onPage;
  $('#private').hidden=onPage;
  $('#thread-title').hidden=!used || inPrivate() || Boolean(searching);
  $('#thread-title').innerHTML=$('#thread-title').hidden?'':t.direct?directHeader(t):threadHeader(t);
  const unread=state.jobs.filter(jobNeedsOwner).length;
  $('#job-count').hidden=!unread;
  $('#job-count').textContent=unread;
  $('#meter').textContent=available()+' of '+limits.guest+' guest tasks left'+(inPrivate()?' · Excluded from history':'');
  $('#meter-action').hidden=available()>0||Boolean(t.messages.length);
  $('#message').value=t.draft;
  $('#message').placeholder=searching?'Add details to refine the matches…':t.direct?'Reply to '+shortName(t.topic)+'’s agent…':used?'Write a message…':'What do you need help with?';
  $('#composer').hidden=Boolean(t.quote&&t.completed);
  $('#transcript').innerHTML=searching?discoveryView(t):
    t.direct?((t.search?searchHistory(t):'')+t.messages.map((m,i)=>directTurn(t,m,i===t.messages.length-1)).join('')):
    t.messages.map((m,i)=>conversationTurn(m,i===t.messages.length-1)).join('');
  if(t.messages.length)$('#transcript').insertAdjacentHTML('beforeend',taskSettlement(t));
  renderSender();
  const recent=state.threads.filter(r=>r.messages.length||r.search);
  $('#history').innerHTML=recent.length?recent.slice().reverse().map(r=>'<button data-thread="'+r.id+'" aria-current="'+(!onPage&&!inPrivate()&&r.id===state.selected)+'"><span>'+escapeHtml(r.messages[0]?.input||r.search[0])+'</span></button>').join(''):'<p>Your chats appear here.</p>';
  $('#send').disabled=waitingForReply(t)||t.draft.trim().length===0;
}
// A tall delivery can push the result above a short screen. Start at the result.
function scrollToReply(t){
  workspace.scrollTop=workspace.scrollHeight;
  if(!t.messages.at(-1)?.delivery||!reviewDue(t))return;
  const speaker=$('#transcript article:last-of-type .speaker');
  if(!speaker)return;
  const top=workspace.getBoundingClientRect().top+(t.direct?$('#thread-title').offsetHeight:0);
  workspace.scrollTop+=Math.min(0,speaker.getBoundingClientRect().top-top-8);
}
function fill(input){thread().draft=input;save();render();$('#message').focus();}
function reply(input){
  const t=thread();
  if(t.post&&!t.topic)return boardReply(t,input);
  const topic=t.topic;
  const speaker=templates[topic].label;
  if(t.direct)return {input,topic,speaker,due:Date.now()+1400};
  const [answer,follow,kind]=templates[topic].steps[Math.min(t.messages.length,3)];
  return {input,topic,speaker,answer,follow,delivery:kind==='delivery'};
}
function appendReply(t,m){
  if(t.topic&&!t.messages.length)t.quote=serviceQuote();
  m.viaAgent=Boolean(t.viaAgent);
  t.messages.push(m);
  t.updated=Date.now();
  t.draft='';
  t.completed=false;
}
function send(){
  const t=thread();
  const input=t.draft.trim();
  if(!input||waitingForReply(t)||(t.quote&&t.completed))return;
  if(!t.post&&!t.topic&&!t.messages.length&&topicFor(input)==='time'){
    if(inPrivate()){leavePrivate(()=>go('network/coordinate'));return;}
    t.draft='';
    coordinateStart(input);
    return;
  }
  if(!t.post&&!t.topic){findSpecialists(t,input);return;}
  if(t.viaAgent&&!canContinue(t))return;
  if(t.topic&&!t.messages.length&&!available()){showLimit();return;}
  const m=reply(input);
  appendReply(t,m);
  if(m.due)resumeReply(t);
  if(!inPrivate() && !current.startsWith('chat/')){
    setRoute('chat/'+t.id,true);
    $('#rail [data-action=new]').removeAttribute('aria-current');
  }
  save();
  render();
  scrollToReply(t);
  $('#message').focus({preventScroll:true});
}

const action=(id,label,cls='primary')=>`<button type="button" class="${cls}" data-action="${id}">${label}</button>`;
const dialogContent=(title,body,controls='')=>`<h2 id="modal-title">${title}</h2>${body}<div class="actions">${controls}</div>`;

let onAccept=null;
function confirmAction(title,body,label,callback){
  onAccept=callback;
  openModal(dialogContent(title,`<p>${body}</p>`,action('confirm',label)+action('close','Cancel','secondary')));
}
function accountLinks(){
  return '<a class="primary" href="/sign-in#workspace">Sign in</a>'+
    '<a class="secondary" href="/sign-in?mode=register#workspace">Create account</a>';
}
function showLimit(){
  openModal(dialogContent('No guest tasks left',
    '<p>You can still read your chats and follow up on accepted tasks. Sign in or create an account to start a real task. Your demo stays in this tab.</p>',accountLinks()));
}
function openModal(html){
  if(!$('#modal').open)returnFocus=document.activeElement;
  $('#modal-body').innerHTML=html;
  if(!$('#modal').open)$('#modal').showModal();
  $('#modal').scrollTop=0;
  $('#modal-body a, #modal-body button:not(:disabled)')?.focus({preventScroll:true});
}
function closeModal(){
  $('#modal').close();
  onAccept=null;
  render();
  if(returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
}
function newChat(returnToSearch=false){
  if(inPrivate()){leavePrivate(()=>newChat(returnToSearch));return;}
  const last=thread();
  if(last.messages.length||last.draft||last.topic||last.post||last.search){
    const next=freshThread();
    state.threads.push(next);
    state.selected=next.id;
  }
  save();
  if(returnToSearch){
    setRoute('chat');
    location.reload();
    return;
  }
  go('chat');
  $('#message').focus({preventScroll:true});
}
function leavePrivate(then){
  confirmAction('Leave incognito?','Leaving clears this private chat and its draft. Your regular chats stay here.','Leave and clear chat',()=>{
    privateThread=null;
    then();
  });
}
function handle(id){
  if(id==='menu'){showMenu(!document.body.classList.contains('menu'));return;}
  showMenu(false);
  if(id==='close'){closeModal();return;}
  if(id==='confirm'&&onAccept){const done=onAccept; closeModal();done();return;}
  if(id==='limit'){showLimit();return;}
  if(id==='demo'){
    openModal(dialogContent('Explore this demo',
      '<p>Your demo tasks and settings stay in this tab.</p><p class="fine">All agents, replies and credits are simulated. No account, file or payment details leave this demo.</p>',
      action('close','Continue exploring')+action('reset','Reset this demo','secondary')));
    return;
  }
  if(id==='new'){newChat(true);return;}
  if(id==='follow'){
    const last=thread().messages.at(-1);
    if(last.follow==='Start another task.')newChat();else fill(last.follow);
    return;
  }
  if(id==='incognito'){
    if(inPrivate()){leavePrivate(()=>{render();$('#message').focus();});return;}
    privateThread=freshThread();render();$('#chat').scrollTop=0;$('#message').focus({preventScroll:true});return;
  }
  if(id==='back'){goBack();return;}
  if(id==='tasks'&&state.jobs.some(job=>jobNeedsOwner(job)||job.status==='Working')){go('tasks/inbox');return;}
  if(menuRoutes[id]){
    if($('#modal').open)closeModal();
    go(menuRoutes[id]);return;
  }
  if(id.startsWith('coord-')){coordinateAction(id);return;}
  if(discoveryAction(id)||handleAgentAction(id)||helpAction(id)||serviceAction(id)||directoryAction(id)||taskAction(id)||accountAction(id))return;
  throw Error('Unimplemented preview action '+id);
}
document.addEventListener('click',e=>{
  const a=e.target.closest('a[href^="#"]');
  if(a && !e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){
    if(a.hash==='#main'){$('#main').focus();e.preventDefault();return;}
    e.preventDefault();
    showMenu(false);
    if(a.hash==='#chat'){newChat(true);return;}
    go(a.hash.slice(1));
    return;
  }
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.action)handle(b.dataset.action);
  if(b.dataset.idea==='time'){go('network/coordinate');return;}
  if(b.dataset.idea){fill(templates[b.dataset.idea].prompt);}
  if(b.dataset.thread){showMenu(false);go('chat/'+b.dataset.thread);}
});
$('#modal').addEventListener('cancel',e=>{e.preventDefault();closeModal();});
$('#message').addEventListener('input',e=>{thread().draft=e.target.value;$('#send').disabled=waitingForReply(thread())||!thread().draft.trim();save();});
$('#message').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send();}});
$('#composer').addEventListener('submit',e=>{e.preventDefault();send();});
