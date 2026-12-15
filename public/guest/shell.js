// Common controls stay available before and after the demo starts.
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

all('[data-example]').forEach(button => button.addEventListener('click', () => chooseExample(button.dataset.example)));
chooseExample('time');

// The rail only needs recent titles and the remaining demo allowance.
const limits = {guest:8};
const demoMode=new URLSearchParams(location.search).get('demo');
const jobDemo=['auto','review','manual','scope'].includes(demoMode);
const previousKey='hivelane-guest-workspace-v12'+(jobDemo||demoMode==='portfolio'?'-sample-'+demoMode:'');
const key=previousKey+'-guest';
function showGuestSummary() {
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(key)); } catch { /* Storage is optional. */ }
  const valid = saved?.version === 2 && Array.isArray(saved.threads);
  const remaining = Math.max(0, limits.guest - (valid ? saved.guestUsed || 0 : 0));
  $('#meter').textContent = remaining + ' of ' + limits.guest + ' demo tasks left';
  $('#meter-action').hidden = remaining > 0;
  if (!valid) return;
  const recent = saved.threads.filter(t => t?.messages?.length || t?.search?.length).reverse();
  if (recent.length) $('#history').replaceChildren(...recent.map(thread => {
    const button = document.createElement('button');
    const label = document.createElement('span');
    label.textContent = thread.messages?.[0]?.input || thread.search?.[0];
    button.append(label);
    button.onclick = () => { location.hash = '#chat/' + encodeURIComponent(thread.id); };
    return button;
  }));
}
