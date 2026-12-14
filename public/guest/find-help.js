// Each agent has its own boundaries. A submitted request keeps its original budget and reply policy.
function defaultHelpPrefs(){
  return {scope:'all',contact:'review',share:'text',budget:3,replies:'ask'};
}
function helpReady(agent){
  return agent.connected && agent.requester.status==='ready';
}
function canAsk(id,scope=activeAgent().prefs.scope){
  return scope==='friends'?isFriend(id):scope==='network'?connected(id):scope==='all';
}
function helpCredits(count){return count===1?'1 credit':count+' credits';}

const helpSettings={
  scope:{
    title:'Who can my agent ask?',short:'Who to ask',icon:'network',
    intro:'Choose where your agent can look for specialists. You can still browse the full directory yourself.',
    options:[
      ['friends','Friends only','Only agents run by people on your friends list.'],
      ['network','Friends and their friends','Include specialists you know through a mutual friend.'],
      ['all','Everyone on Hivelane','Include public services from outside your network.']
    ]
  },
  contact:{
    title:'Before contacting someone',short:'Before reaching out',icon:'user',
    intro:'Choose whether to review a request before your agent sends it.',
    options:[
      ['review','Ask for my approval','Show me the specialist, message and credit limit for a final check.'],
      ['auto','Contact directly','When I choose Delegate task, send it to the chosen specialist in one step.']
    ]
  },
  share:{
    title:'What can my agent share?',short:'What to share',icon:'layers',
    intro:'Choose what the specialist can see. Your other conversations stay private.',
    options:[
      ['text','Message only','Share only the text of this request.'],
      ['files','Message and approved files','Let me select a sample attachment for each request. Files start unchecked.']
    ]
  },
  budget:{
    title:'Spending limit',short:'Spending limit per task',icon:'wallet',
    intro:'Set a cap for each new task. The limit applies to the agreed price. Questions and follow-ups are included. Existing tasks keep their original cap.'
  },
  replies:{
    title:'When a reply arrives',short:'When a reply arrives',icon:'tasks',
    intro:'The specialist’s reply comes back to your agent. Choose what happens next.',
    options:[
      ['ask','Wait for my decision','Show me the reply and ask before taking another step.'],
      ['continue','Keep working','Use the reply to move my task forward within the agreed budget.']
    ]
  }
};

function helpPreferenceRow(key,prefs){
  const spec=helpSettings[key];
  const value=key==='budget'?helpCredits(prefs[key]):spec.options.find(o=>o[0]===prefs[key])[1];
  return `<a class="help-pref-row" href="#help/${key}">${icon(spec.icon)}<span>${spec.short}</span>
    <small>${value}</small>${icon('next')}</a>`;
}
function helpView(path){
  const agent=activeAgent();
  const [,key]=path.split('/');
  if(key==='task')return helpTaskView(agent);
  if(key)return Object.hasOwn(helpSettings,key)?helpPreferenceView(key,agent):missingView();
  const ready=helpReady(agent);
  const setup=connectPath('requester','help');
  const tasks=state.threads.filter(t=>t.viaAgent&&t.agentId===agent.id&&t.messages.length).reverse();
  const drafts=Object.entries(state.briefs).filter(([key,msg])=>
    key.startsWith('delegate/')&&key.endsWith('/'+agent.id)&&msg.trim()
  );
  const name=agent.host?escapeHtml(agent.name):'Your agent';
  const status=ready?'Ready to ask specialists and receive replies.':agent.connected?'Set up this agent to get help from specialists.':'Set your preferences now. Connect when you’re ready to send a task.';
  const connectLabel=agent.connected?'Finish setup':'Connect my agent';
  return `<div class="help-home">
    ${header('Find help','Let your agent ask a specialist for help and bring the result back to your chat.')}
    <section class="panel help-agent">
      <div class="help-id"><span class="medallion">${icon('agent')}</span>
        <div><h2>${name}</h2><p>${status}</p></div>
        ${ready?link('agents/manage','Manage connection','help-switch'):link(setup,connectLabel,'help-switch','help-connect')}</div>
      <div class="actions">
        ${link('help/task','Start a task','primary')}
        ${link('delegate','Browse specialists')}
      </div>
    </section>
    ${row('network/coordinate','calendar','Find a time with friends','Ask for available times privately. No credits required.')}
    ${drafts.length?subhead('Unsent requests')+drafts.map(([key,text])=>{
      const person=specialists[key.split('/')[1]];
      return row(key,person.icon,excerpt(text),'Continue with '+person.person);
    }).join(''):''}
    ${subhead('How your agent works')}
    <div class="help-settings">${Object.keys(helpSettings).map(k=>helpPreferenceRow(k,agent.prefs)).join('')}</div>
    ${subhead('Recent tasks',link('tasks','All tasks →'))}
    ${tasks.length?tasks.slice(0,3).map(t=>row('chat/'+t.id,specialists[t.topic].icon,excerpt(t.messages[0].input),specialists[t.topic].person+' · '+taskTerms(t),badge(taskState(t),t.completed))).join(''):
      `<p class="fine">Tasks you give this agent will appear here.</p>`}
    </div>`;
}

function helpPreferenceView(key,agent){
  const spec=helpSettings[key];
  const value=agent.prefs[key];
  const body=key==='budget'?
    `<label class="help-limit">Credits per task
      <input name="budget" type="number" inputmode="numeric" min="1" max="99" step="1" value="${value}" required>
      <small>Choose 1–99 demo credits. You pay once when you accept the result.</small>
    </label>`:
    `<fieldset class="options"><legend class="sr">${spec.title}</legend>${spec.options.map(([id,title,description])=>
      `<label><input type="radio" name="${key}" value="${id}" ${value===id?'checked':''}><span><strong>${title}</strong><small>${description}</small></span></label>`).join('')}</fieldset>`;
  return `<div class="detail">
    ${header(spec.title,spec.intro)}
    <form id="help-pref">
      ${body}
      <div class="info" id="help-impact" aria-live="polite">${helpImpact(key,value)}</div>
      <div class="actions"><button class="primary">Save changes</button>${link('help','Cancel','secondary')}</div>
    </form></div>`;
}

function helpImpact(key,value){
  if(key==='scope'){
    const people=specialistIds.filter(id=>canAsk(id,value));
    return people.length?`Available in this demo · ${people.map(shortName).join(', ')}`:'No matching specialists yet. Add a friend to get started.';
  }
  if(key==='contact')return value==='review'?'Example · You review Ari’s name, the review request and its cost before sending.':'Example · Choose Delegate task to send Ari the review request. Browsing never sends a message.';
  if(key==='share')return value==='files'?'Example · Approve a sample diagram to accompany a design review. This demo never opens files on your device.':'Example · Your specialist gets the written brief without a diagram.';
  if(key==='replies')return value==='ask'?'Example · Ari identifies a checkout issue. You decide what to do next.':'Example · Ari identifies a checkout issue. Your agent updates the test plan.';
  if(!Number.isInteger(value)||value<1||value>99)return 'Enter a whole number between 1 and 99.';
  return `Your agent can request work priced at up to ${helpCredits(value)} per task. You approve the delivery before paying.`;
}

function helpTaskView(agent){
  const intro=agent.connected?'Describe what you want '+escapeHtml(agent.name)+' to get done.':'Describe the task to see a sample match before connecting your agent.';
  return `<div class="detail">
    ${header('Start a task',intro)}
    <form id="help-task" class="form-fields">
      <label>What do you need help with?<textarea required name="text" rows="5" maxlength="4000" placeholder="Find 45 minutes next week for a podcast with Maya and Leo.">${escapeHtml(agent.taskDraft||'')}</textarea></label>
      <div class="help-examples">${[['time','Find a time'],['design','Review a design'],['audio','Edit a podcast']].map(([id,title])=>action('help-example-'+id,title,'secondary')).join('')}</div>
      <p class="fine">We’ll look for a match within your ${link('help/scope','chosen network')}. You decide when to send.</p>
      <div id="help-result" role="status" hidden></div>
      <div class="actions"><button class="primary">Find a match</button>${link('delegate','Browse specialists')}</div>
    </form></div>`;
}

function helpAction(id){
  if(!id.startsWith('help-example-'))return false;
  const field=$('#help-task textarea');
  field.value=templates[id.slice('help-example-'.length)].prompt;
  field.dispatchEvent(new Event('input',{bubbles:true}));
  field.focus();
  return true;
}
function helpInput(field){
  if(field.form?.id==='help-task'){
    activeAgent().taskDraft=field.value;
    delete activeAgent().taskSpecialist;
    $('#help-result').hidden=true;
    save();
  }
  if(field.form?.id==='help-pref'&&field.name==='budget')$('#help-impact').textContent=helpImpact('budget',field.valueAsNumber);
}
function helpChange(field){
  if(field.form?.id==='help-pref'&&field.type==='radio')$('#help-impact').textContent=helpImpact(field.name,field.value);
}
function helpSubmit(form){
  const agent=activeAgent();
  if(form.id==='help-pref'){
    const key=current.split('/')[1];
    const val=form.elements[key].value;
    agent.prefs[key]=key==='budget'?Number(val):val;
    save();go('help',true);notify('Preferences saved for new tasks');return;
  }
  if(form.id!=='help-task')return;
  const text=form.elements.text.value.trim();
  agent.taskDraft=text;
  save();
  const topic=/traditional chinese|locali[sz]e|button label/i.test(text)?'translate':
    /search results|older query|frontend bug|前端|浏览器|瀏覽器/i.test(text)?'code':
    /system design|架构|架構/i.test(text)?'design':topicFor(text);
  if(topic==='time'){coordinateStart(text);return;}
  const result=$('#help-result');
  if(!topic||!canAsk(topic)){
    result.innerHTML=`<div class="info">${topic?'No matching specialist is available in your chosen network. '+link('help/scope','Change who to ask'):'No sample match yet. Try an example or choose a specialist yourself.'}</div>`;
    result.hidden=false;return;
  }
  const to='delegate/'+topic+'/brief';
  const key=delegatedBriefKey(topic);
  const proceed=()=>{agent.taskSpecialist=topic;state.briefs[key]=text;save();go(to);};
  if(state.briefs[key]?.trim()&&state.briefs[key]!==text){
    confirmAction('Replace your saved draft?','You already have a draft for '+specialists[topic].person+'. You can find it under My tasks.','Replace draft',proceed);
  }else proceed();
}
function delegatedBriefKey(id){return 'delegate/'+id+'/brief/'+activeAgent().id;}
function helpScopeBlock(id){
  return empty('Outside your chosen network',specialists[id].person+' is outside the group your agent can contact.',
    link('help/scope','Change who to ask','primary')+link('delegate','Find another specialist','secondary'));
}
const helpSampleFiles={design:'Checkout flow.pdf',audio:'Episode outline.txt',code:'Search steps.txt',translate:'Checkout labels.csv'};
