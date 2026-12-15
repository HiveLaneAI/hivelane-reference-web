// Guest tasks never switch to a paid balance.
const serviceQuote=()=>({amount:1});
const taskPrice=()=>'1 guest task';
const reviewDue=t=>Boolean(t.quote&&!t.settled&&t.messages.some(m=>m.delivery));
function taskEndAction(t){
  if(waitingForReply(t)||reviewDue(t))return '';
  const label=t.completed?'Reopen task':t.quote&&!t.settled?'Close task':'Mark complete';
  return action('complete',label,'secondary');
}
function taskState(t){
  if(t.completed)return t.quote&&!t.settled?'Closed':'Completed';
  return reviewDue(t)?'Ready to review':'In progress';
}
function taskTerms(t){
  if(!t.quote)return '';
  if(t.settled)return 'Accepted · Follow-ups included';
  if(t.completed)return 'No charge';
  return taskPrice()+' on acceptance';
}
function taskSettlement(t){
  if(!t.quote||waitingForReply(t))return '';
  if(t.settled){
    const reopen=inPrivate()&&t.completed?action('complete','Reopen task','secondary'):'';
    return `<div class="task-settlement paid" role="status"><span>${icon('check')} ${taskPrice()} used · Follow-ups included</span>${reopen}</div>`;
  }
  if(t.completed)return '<div class="task-settlement">Closed without a delivery. No charge.</div>';
  if(!reviewDue(t))return '<p class="task-fee">No charge yet. Questions and follow-ups are included.</p>';
  const delivery=t.messages.findLast(m=>m.delivery);
  const recap=delivery===t.messages.at(-1)?'':`<details><summary>Review delivery</summary><p>${escapeHtml(delivery.answer)}</p></details>`;
  return `<section class="task-settlement" aria-label="Review delivery">
    <div><strong>Ready to review</strong><p>You can ask for changes in chat at no extra cost.</p>${recap}</div>
    ${action('accept-delivery','Accept delivery · '+taskPrice())}
  </section>`;
}
function acceptDelivery(t){
  if(!reviewDue(t)||waitingForReply(t)||t.completed)return;
  if(available()<t.quote.amount){showLimit();return;}
  state.guestUsed+=t.quote.amount;
  t.updated=Date.now();
  t.settled=true;
  t.completed=true;
  save();render();
  workspace.scrollTop=workspace.scrollHeight;
}
