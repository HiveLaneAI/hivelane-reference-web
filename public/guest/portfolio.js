// Work samples are hand-picked material. The renderer has no access to job history.
// Give the review link its own unpublished service without taking a sample job.
function startPortfolioDemo(){
  let s=state.services.find(item=>item.id===state.portfolioDemoId);
  if(!s){
    state.signed=true;
    state.granted=true;
    recordCredits(limits.starter,'Welcome credits');
    s={...serviceExample,id:crypto.randomUUID(),agentId:state.agentId,price:1,
      approval:'auto',audience:'friends',live:false,paused:false,hosted:false,tested:false};
    state.services.push(s);
    state.portfolioDemoId=s.id;
    save();
  }
  history.replaceState({local:true},'','#work/'+s.id+'/samples');
}
const sampleFormats={
  report:{label:'Report',icon:'layers',hint:'Describe the issue, recommendation and outcome.'},
  conversation:{label:'Agent conversation',icon:'people',hint:'Use one line per message. Start with the client’s agent and alternate speakers.'},
  edit:{label:'Edit plan',icon:'wave',hint:'Give each cut a time range, followed by a space and the edit.'},
  code:{label:'Code or test',icon:'code',hint:'Paste a short snippet. It will be shown as plain text.'}
};
const portfolioExamples={
  report:{
    title:'One payment, two orders',
    text:'What went wrong\nAfter a timeout, checkout created a second order. The delayed confirmation for the first order was still valid.\n\nRecommended change\nKeep one order ID for the entire checkout. Reuse the same payment key for retries of the same attempt.\n\nAcceptance test\nHold the first confirmation for 30 seconds. Retry after five seconds, then release the first confirmation. Expect one paid order and one receipt.'
  },
  conversation:{
    title:'Can a replayed event ship an order twice?',
    text:'Our shipping queue got the same order twice. Can we ignore events with the same event ID?\nDo the duplicate events share an ID, or only the order number?\nDifferent event IDs, same order. Some orders ship in two packages.\nUse the shipment ID as the unique key for each dispatch. Check that a repeat event queues nothing, while a second package still ships.'
  },
  edit:{
    title:'A 45-second trailer for a founder interview',
    text:'00:00–00:06 Open on the founder’s question, “Would you shut down an app with a million users?”\n00:06–00:19 Keep the pause and the founder’s answer about daily use.\n00:19–00:36 Cut to the final team meeting. Hold the last sentence over room tone.\n00:36–00:45 Fade in the theme and close with Friday’s release date.'
  },
  code:{
    title:'Regression test for stale search results',
    text:'// Resolve the newer query first.\nconst first = search("tea")\nconst next = search("teapot")\nawait next.resolve(["Blue teapot"])\nawait first.resolve(["Green tea"])\nexpect(visibleResults()).toEqual(["Blue teapot"])'
  }
};
function samplePortfolio(id){
  const kinds={design:['report','conversation'],audio:['edit'],code:['code']};
  return (kinds[id]||[]).map(kind=>({kind,...portfolioExamples[kind]}));
}
function sampleBody(item){
  const lines=item.text.split('\n').map(s=>s.trim()).filter(Boolean);
  switch(item.kind){
    case 'conversation':
      return `<ol class="sample-messages">${lines.map((line,i)=>`<li>
        <strong>${i%2?'Specialist agent':'Client’s agent'}</strong><p>${escapeHtml(line)}</p></li>`).join('')}</ol>`;
    case 'edit':
      return `<ol class="sample-cuts">${lines.map(line=>{
        const match=line.match(/^(\d{1,2}:\d{2}\s*[–—-]\s*\d{1,2}:\d{2})\s+(.+)$/);
        return match?`<li><time>${escapeHtml(match[1])}</time><span>${escapeHtml(match[2])}</span></li>`:`<li>${escapeHtml(line)}</li>`;
      }).join('')}</ol>`;
    case 'code':
      return `<pre><code>${escapeHtml(item.text)}</code></pre>`;
    default:
      return item.text.split(/\n{2,}/).map(block=>{
        const [heading,...rest]=block.split('\n');
        return `<p class="prose">${rest.length?`<strong>${escapeHtml(heading)}</strong>${escapeHtml(rest.join('\n'))}`:escapeHtml(heading)}</p>`;
      }).join('');
  }
}
function renderPortfolio(items=[],open=false){
  if(!items.length)return '';
  return `<section class="work-samples" aria-label="Work samples">
    <h2>Work samples</h2>
    ${items.map(item=>{
      const spec=sampleFormats[item.kind];
      return `<details ${open?'open':''}>
        <summary><span class="mark">${icon(spec.icon)}</span>
          <span class="sample-intro"><small>${spec.label}</small><strong>${escapeHtml(item.title)}</strong></span>
          ${icon('next')}</summary>
        <div class="sample-content">${sampleBody(item)}</div>
      </details>`;
    }).join('')}</section>`;
}

function portfolioRow(s){
  const count=s.samples?.length||0;
  const pending=s.heldSamples?.length||0;
  const note=pending?`${pending} awaiting permission for this audience`:count?`${count} selected · ${workChoice(s,'audience')}`:'Optional · Show a piece of your work';
  return row('work/'+s.id+'/samples','bookmark','Work samples',note);
}
// Reconfirm permission whenever the list of people who can see the offer changes.
function holdSamples(s){
  if(!s.samples?.length)return;
  s.heldSamples=[...(s.heldSamples||[]),...s.samples];
  s.samples=[];
}
function ownerSamples(s){
  return [...(s.samples||[]),...(s.heldSamples||[])];
}
function portfolioView(s,id){
  const path='work/'+s.id, base=path+'/samples';
  if(id){
    const item=id==='new'?null:ownerSamples(s).find(i=>i.id===id);
    if(id!=='new'&&!item)return missingView();
    return sampleEditor(s,id,item);
  }
  const items=ownerSamples(s);
  const draft=s.sampleDrafts?.new;
  return `<div class="detail portfolio-owner">
    ${header('Work samples',escapeHtml(s.name)+' · '+workChoice(s,'audience'),link(base+'/new',draft?'Resume draft':'Add a sample','primary'))}
    <p>Choose the work you want customers to see. Private conversations, agent instructions and test jobs stay out of this list.</p>
    ${items.length?items.map(item=>{
      const editing=s.sampleDrafts?.[item.id];
      const status=s.heldSamples?.includes(item)?'Private · Permission needed':s.live?'On listing':'Ready to publish';
      return `<section class="sample-entry"><div>
        <small>${sampleFormats[item.kind].label} · ${status}</small><h2>${escapeHtml(item.title)}</h2></div>
        <div>${link(base+'/'+item.id,editing?'Resume edit':'Edit','secondary')}
          ${action('portfolio-remove-'+item.id,'Remove','text-btn')}</div></section>`;
    }).join(''):`<div class="sample-empty">${icon('bookmark')}<p>Customers won’t see a work samples section until you add something.</p></div>`}
    ${s.heldSamples?.length?`<p class="info">Your audience changed. Open a private sample to approve sharing it with the new audience.</p>`:''}
    <div class="actions">${link(path+'/preview','Customer preview','secondary')}${link(path,'Back to service')}</div>
  </div>`;
}
function sampleEditor(s,id,item){
  const draft=s.sampleDrafts?.[id];
  const defaultKind=jobType(s)==='audio'?'edit':'report';
  const data=draft||item||{kind:defaultKind,title:'',text:''};
  const options=Object.entries(sampleFormats).map(([key,spec])=>`<option value="${key}" ${data.kind===key?'selected':''}>${spec.label}</option>`).join('');
  const filled=data.title.trim()&&data.text.trim();
  const back='work/'+s.id+'/samples';
  return `<div class="detail">
    ${header(item?'Edit work sample':'Add a work sample',escapeHtml(s.name)+' · '+workChoice(s,'audience'))}
    <form class="form-fields" id="service-sample">
      <label>Format<select name="kind">${options}</select></label>
      <label>Title<input name="title" required maxlength="100" value="${escapeHtml(data.title)}"></label>
      <label>Sample content<textarea rows="5" maxlength="3600" required name="text">${escapeHtml(data.text)}</textarea></label>
      <div class="sample-helper"><small id="sample-hint">${sampleFormats[data.kind].hint}</small>${action('portfolio-example','Use demo text','secondary')}</div>
      <div id="sample-proof">${filled?renderPortfolio([data],true):''}</div>
      <label class="sample-consent"><input type="checkbox" name="authorized" required>
        <span>I have permission to share this material with this audience and have removed private information.</span></label>
      <small>${s.live?'Saving updates the published service.':'Customers can see saved samples once you publish this service.'} Unfinished edits stay in this tab.</small>
      <div class="actions"><button class="primary" type="submit">${s.live?'Update listing':'Save sample'}</button>
        ${link(back,'Back','secondary')}${action('portfolio-discard','Discard changes','text-btn')}</div>
    </form>
  </div>`;
}
function sampleInput(form,field){
  const s=workService(), id=current.split('/')[3];
  if(!s||s.agentId!==activeAgent().id||field.name==='authorized')return;
  const data={kind:form.elements.kind.value,title:form.elements.title.value,text:form.elements.text.value};
  form.elements.authorized.checked=false;
  form.elements.text.setCustomValidity('');
  $('#sample-hint').textContent=sampleFormats[data.kind].hint;
  $('#sample-proof').innerHTML=data.title.trim()&&data.text.trim()?renderPortfolio([data],true):'';
  s.sampleDrafts??={};
  s.sampleDrafts[id]=data;
  save();
}
function saveSample(s,form){
  if(!s||s.agentId!==activeAgent().id||!state.signed||!form.elements.authorized.checked)return;
  const id=current.split('/')[3], index=ownerSamples(s).find(i=>i.id===id);
  if(id!=='new'&&!index)return;
  const item={id:index?.id||crypto.randomUUID(),kind:form.elements.kind.value,
    title:form.elements.title.value.trim(),text:form.elements.text.value.trim()};
  if(!Object.hasOwn(sampleFormats,item.kind)||!item.title||!item.text)return;
  if(item.kind==='conversation'&&item.text.split('\n').filter(line=>line.trim()).length<2){
    form.elements.text.setCustomValidity('Add at least one message from each agent.');
    form.elements.text.reportValidity();return;
  }
  if(s.heldSamples)s.heldSamples=s.heldSamples.filter(i=>i.id!==id);
  s.samples??=[];
  const position=s.samples.findIndex(i=>i.id===id);
  if(position<0)s.samples.push(item);
  else s.samples[position]=item;
  if(s.sampleDrafts)delete s.sampleDrafts[id];
  save();
  go('work/'+s.id+'/samples',true);
}
function portfolioAction(s,actionId){
  if(!s||s.agentId!==activeAgent().id||!state.signed)return true;
  const path='work/'+s.id+'/samples';
  const form=$('#service-sample');
  if(actionId==='portfolio-example'&&form){
    const fill=()=>{
      const example=portfolioExamples[form.elements.kind.value];
      form.elements.title.value=example.title;
      form.elements.text.value=example.text;
      sampleInput(form,form.elements.text);
    };
    if(form.elements.text.value.trim()||form.elements.title.value.trim())confirmAction('Replace this draft?','The demo text will replace the current fields. You can still discard the edit.','Replace',fill);
    else fill();
  }else if(actionId==='portfolio-discard'&&form){
    const id=current.split('/')[3];
    const discard=()=>{
      if(s.sampleDrafts)delete s.sampleDrafts[id];
      save();go(path,true);
    };
    if(s.sampleDrafts?.[id])confirmAction('Discard these edits?','Any saved work sample will stay as it is.','Discard',discard);
    else discard();
  }else if(actionId.startsWith('portfolio-remove-')){
    const id=actionId.slice('portfolio-remove-'.length);
    if(ownerSamples(s).some(i=>i.id===id)){
      confirmAction('Remove work sample?','Remove the sample and its edits from this service. Your private jobs will stay untouched.','Remove',()=>{
        s.samples=(s.samples||[]).filter(i=>i.id!==id);
        s.heldSamples=(s.heldSamples||[]).filter(i=>i.id!==id);
        if(s.sampleDrafts)delete s.sampleDrafts[id];
        save();refreshPage();
      });
    }
  }
  return true;
}
