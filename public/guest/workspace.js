const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const icons = {
  copy:'<rect x="8" y="8" height="13" width="13" rx="3"/><path d="M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2"/>',
  open:'<path d="M6 18 18 6M7 6h11v11"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
  tasks:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
  board:'<path d="m4 10 15-6v13L4 13zM6 14l2 6 4-1-2-4"/>',
  code:'<path d="m7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18"/>',
  language:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  bookmark:'<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z"/>',
  back:'<path d="M20 12H4m7-7-7 7 7 7"/>',
  search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  next:'<path d="m9 5 7 7-7 7"/>',
  compose:'<path d="M4 12h16M12 4v16"/>',
  network:'<circle cx="12" cy="5" r="2.8"/><circle cx="5" cy="18" r="2.8"/><circle cx="19" cy="18" r="2.8"/><path d="m10.6 7.6-4 7.6m6.8-7.6 4 7.6M8 18h8"/>',
  people:'<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 6 0 0 1 14 0v1M16 5a3 3 0 0 1 0 6m2 3q4 1 4 6"/>',
  agent:'<rect x="4" y="6" width="16" height="13" rx="4"/><path d="M12 3v3m-4 6h1m6 0h1m-7 4h6"/>',
  wallet:'<path d="M20 9V6H5a2 2 0 0 1 0-4h13v4M4 6v12a2 2 0 0 0 2 2h14V9H8"/><path d="M20 12h-4v4h4"/>',
  user:'<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  private:'<path d="m4 11 2-6 6 2 6-2 2 6M2 12h20m-11 5h2"/><circle cx="7" cy="17" r="3"/><circle cx="17" cy="17" r="3"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v5m10-5v5M3 11h18m-13 5 2 2 4-4"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  wave:'<path d="M3 10v4m4-8v12m5-16v20m5-17v14m4-9v4"/>',
  arrow:'<path d="M12 20V4m-7 7 7-7 7 7"/>'
};
all('[data-icon]').forEach(i => {i.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24">'+icons[i.dataset.icon]+'</svg>';});
const limits = {guest:8,starter:3,pack:10,price:'$5'};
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
const demoMode=new URLSearchParams(location.search).get('demo');
const jobDemo=['auto','review','manual','scope'].includes(demoMode);
const key='hivelane-guest-workspace-v12'+(jobDemo||demoMode==='portfolio'?'-sample-'+demoMode:'');
function initial(){
  try{const value=JSON.parse(sessionStorage.getItem(key));if(value?.version===1 && value.threads?.length) return value;}catch{}
  return emptyWorkspace();
}
function emptyWorkspace(){
  const first=freshThread(),draft=newAgent();
  return {version:1,profile:{name:"River",bio:"I host a podcast about how small teams build software."},saved:[],jobs:[],ledger:[],posts:[],briefs:{},signed:false,guestUsed:0,credits:0,granted:false,agentId:draft.id,agents:[draft],services:[],network:{sync:false,imported:false,discoverable:false,mutual:false,friends:["time","translate"],outgoing:[],incoming:["code"]},offerDismissed:false,threads:[first],selected:first.id};
}
let state;
let privateThread=null;
let modalPage='';

let returnFocus=null;
let receipt='';
const inPrivate=()=>privateThread!==null;
const thread=()=>privateThread??state.threads.find(t=>t.id===state.selected);
function save(){try{sessionStorage.setItem(key,JSON.stringify(state));}catch{/* Private browser storage may be unavailable. */}}
function escapeHtml(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function available(){return state.signed?state.credits:limits.guest-state.guestUsed;}
function showMenu(open){
  const wasOpen=document.body.classList.contains('menu');
  if(open===wasOpen)return;
  document.body.classList.toggle('menu',open);
  $('.veil').hidden=!open;
  $('main').inert=open;
  $('.top [data-action=menu]').setAttribute('aria-expanded',String(open));
  if(open)$('#rail [aria-label="Close menu"]').focus();
  else $('.top [data-action=menu]').focus();
}
const mobileLayout=matchMedia('(max-width:700px)');
mobileLayout.addEventListener('change',()=>showMenu(false));
document.addEventListener('keydown',e=>{
  if(!document.body.classList.contains('menu'))return;
  if(e.key==='Escape'){showMenu(false);return;}
  if(e.key!=='Tab')return;
  const buttons=[...$('#rail').querySelectorAll('a, button')];
  if(e.shiftKey && document.activeElement===buttons[0]){e.preventDefault();buttons.at(-1).focus();}
  if(!e.shiftKey && document.activeElement===buttons.at(-1)){e.preventDefault();buttons[0].focus();}
});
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
  const onPage=!$('#page').hidden;
  $('#how').hidden=used||onPage;
  $('#private').hidden=onPage;
  $('#thread-title').hidden=!used || inPrivate() || Boolean(searching);
  $('#thread-title').innerHTML=$('#thread-title').hidden?'':t.direct?directHeader(t):threadHeader(t);
  const unread=state.jobs.filter(jobNeedsOwner).length;
  $('#job-count').hidden=!unread;
  $('#job-count').textContent=unread;
  $('#account span').textContent=state.signed?'River · Demo':'Sample account';
  $('#meter').textContent=(state.signed?helpCredits(state.credits):available()+' of '+limits.guest+' guest tasks left')+(inPrivate()?' · Excluded from history':'');
  $('#meter-action').hidden=available()>0||Boolean(t.messages.length);
  $('#meter-action').textContent=state.signed?'View credit packs':'Try the sample account';
  $('#meter-action').dataset.action=state.signed?'plans':'signup';
  $('#credit-receipt').textContent=receipt;
  $('#credit-receipt').hidden=!receipt;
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
  $('#offer').hidden=onPage || t.messages.length>0 || state.signed || available()>1 || state.offerDismissed || $('#modal').open;
  $('#offer-copy').textContent=available()>0?'One guest task left. Try 3 demo credits as River.':'Guest tasks used. Try 3 demo credits as River.';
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
  if(t.topic&&!t.messages.length&&!available()){openModal(state.signed?'plans':'signup');return;}
  receipt='';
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
const choice=(id,title,description)=>`<button type="button" class="choice" data-action="${id}"><strong>${title}</strong><span>${description}</span></button>`;
const content=(title,body,controls='')=>`<div class="detail"><h1>${title}</h1>${body}<div class="actions">${controls}</div></div>`;
const dialogContent=(title,body,controls='')=>`<h2 id="modal-title">${title}</h2>${body}<div class="actions">${controls}</div>`;

let onAccept=null;
let loginTarget='';
function confirmAction(title,body,label,callback){
  onAccept=callback;
  openModal('confirm',dialogContent(title,`<p>${body}</p>`,action('confirm',label)+action('close','Cancel','secondary')));
}
function signIn(target=current){
  loginTarget=target;
  openModal('login');
}
function loginControls(){
  return action('authenticate','Try as River')+'<a class="secondary" href="/sign-in#workspace">Sign in to your own workspace</a>';
}
function openModal(page,html){
  if(!$('#modal').open) returnFocus=document.activeElement;
  modalPage=page;
  if(page==='signup'||page==='login'){
    html=dialogContent('Try the sample account',
      '<p>'+(available()===0?'You’ve used your guest tasks. ':'')+
      (loginTarget?'Explore as River without signing in.':'Get three demo credits and keep exploring.')+
      '</p><p class="fine">This demo stays in this tab. No messages or credits transfer to your account.</p>',loginControls());
  }
  if(page==='onboard')html=roleChoices(true);
  if(page==='plans')html=dialogContent('Credits &amp; pricing','<p>Accept a specialist’s delivery for one demo credit. Questions and follow-ups are included.</p><p class="amount">10 credits · $5</p><p class="fine">Simulated purchase only.</p>',action('checkout','Review credit pack')+action('plans','View activity','secondary'));
  if(page==='checkout')html=dialogContent('Review credit pack',`<p class="amount">10 credits · $5 total</p><p>Balance after purchase: ${state.credits+10} credits.</p><p class="fine">No payment details or real charges in this demo.</p>`,action('purchase','Confirm demo purchase')+action('close','Cancel','secondary'));
  if(page==='purchased')html=dialogContent('10 demo credits added',`<p>Your balance is ${state.credits} credits.</p>`,action('close',current.startsWith('chat')?'Return to chat':'Done')+action('receipt','View receipt','secondary'));
  $('#modal-body').innerHTML=html;
  if(!$('#modal').open)$('#modal').showModal();
  $('#offer').hidden=true;
  $('#modal').scrollTop=0;
  $('#modal-body button:not(:disabled)')?.focus({preventScroll:true});
}
function closeModal(){
  $('#modal').close();
  onAccept=null;
  loginTarget='';
  modalPage='';
  render();
  if(returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
}
function authenticate(){
  const destination=loginTarget;
  state.signed=true;
  if(!state.granted){
    state.granted=true;
    recordCredits(limits.starter,'Welcome credits');
    receipt='3 starter credits added. '+(thread().draft?'Your draft is ready to send.':'Ready for your next message.');
  }
  save();
  if($('#modal').open)closeModal();
  if(destination)go(destination);
  else {
    if(current==='account')go('chat',true);
    render();
    openModal('onboard');
  }
}
function newChat(){
  if(inPrivate()){leavePrivate(()=>newChat());return;}
  receipt='';
  const last=thread();
  if(last.messages.length||last.draft||last.topic||last.post||last.search){
    const next=freshThread();
    state.threads.push(next);
    state.selected=next.id;
  }
  save();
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
  if(id==='close'||id==='skip'){closeModal();return;}
  if(id==='confirm'&&onAccept){const done=onAccept; closeModal();done();return;}
  if(id==='authenticate'){authenticate();return;}
  if(id==='signup'||id==='checkout'){openModal(id);return;}
  if(id==='login'){signIn();return;}
  if(id==='demo'){
    openModal('demo',dialogContent('Explore this demo',
      '<p>Try asking a specialist, running a service or hosting a private skill as River. This tab remembers your progress when you refresh.</p><p class="fine">All agents, replies and credits are simulated. No account, file or payment details leave this demo.</p>',
      action('close','Continue exploring')+action('reset','Reset this demo','secondary')));
    return;
  }
  if(id==='purchase'&&modalPage==='checkout'&&state.signed){
    recordCredits(10,'Demo credit pack');
    save();refreshPage();openModal('purchased');return;
  }
  if(id==='receipt'){closeModal();go('credits/'+state.ledger[0].id);return;}
  if(id==='new'){newChat();return;}
  if(id==='follow'){
    const last=thread().messages.at(-1);
    if(last.follow==='Start another task.')newChat();else fill(last.follow);
    return;
  }
  if(id==='dismiss'){state.offerDismissed=true;save();render();$('#message').focus();return;}
  if(id==='incognito'){
    if(inPrivate()){leavePrivate(()=>{render();$('#message').focus();});return;}
    receipt='';privateThread=freshThread();render();$('#chat').scrollTop=0;$('#message').focus({preventScroll:true});return;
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
    go(a.hash.slice(1));
    return;
  }
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.action)handle(b.dataset.action);
  if(b.dataset.idea==='time'){go('network/coordinate');return;}
  if(b.dataset.idea){fill(templates[b.dataset.idea].prompt);}
  if(b.dataset.example)chooseExample(b.dataset.example);
  if(b.dataset.thread){showMenu(false);go('chat/'+b.dataset.thread);}
});
const howButton=$('#how');
const intro=$('.about');
const workspace=$('#chat');
function viewingIntro(){
  return workspace.scrollTop > 0 && $('#composer').getBoundingClientRect().bottom <= workspace.getBoundingClientRect().top;
}
function updateHowButton(){
  if(howButton.hidden)return;
  const label=viewingIntro()?'Back to chat':'How it works';
  if(howButton.textContent!==label)howButton.textContent=label;
}
workspace.addEventListener('scroll',updateHowButton);
window.addEventListener('resize',updateHowButton);
howButton.addEventListener('click',()=>{
  const back=viewingIntro();
  $(back?'#message':'#about-title').focus({preventScroll:true});
  const target=back?$('.welcome'):intro;
  target.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
});
$('#modal').addEventListener('cancel',e=>{e.preventDefault();closeModal();});
$('#message').addEventListener('input',e=>{thread().draft=e.target.value;$('#send').disabled=waitingForReply(thread())||!thread().draft.trim();save();});
$('#message').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send();}});
$('#composer').addEventListener('submit',e=>{e.preventDefault();send();});
