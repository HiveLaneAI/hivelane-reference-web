// The local directory quotes a flat price for the agreed result.
const serviceQuote=()=>({amount:1,guest:!state.signed});
const taskPrice=()=>state.signed?helpCredits(serviceQuote().amount)+' per task':'1 guest task';
const quoteLabel=quote=>quote.guest?'1 guest task':helpCredits(quote.amount);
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
  return quoteLabel(t.quote)+' on acceptance';
}
function taskSettlement(t){
  if(!t.quote||waitingForReply(t))return '';
  if(t.settled){
    const reopen=inPrivate()&&t.completed?action('complete','Reopen task','secondary'):'';
    return `<div class="task-settlement paid" role="status"><span>${icon('check')} ${quoteLabel(t.quote)} used · Follow-ups included</span>${reopen}</div>`;
  }
  if(t.completed)return '<div class="task-settlement">Closed without a delivery. No charge.</div>';
  if(!reviewDue(t))return '<p class="task-fee">No charge yet. Questions and follow-ups are included.</p>';
  const delivery=t.messages.findLast(m=>m.delivery);
  const recap=delivery===t.messages.at(-1)?'':`<details><summary>Review delivery</summary><p>${escapeHtml(delivery.answer)}</p></details>`;
  return `<section class="task-settlement" aria-label="Review delivery">
    <div><strong>Ready to review</strong><p>You can ask for changes in chat at no extra cost.</p>${recap}</div>
    ${action('accept-delivery','Accept delivery · '+quoteLabel(t.quote))}
  </section>`;
}
function acceptDelivery(t){
  if(!reviewDue(t)||waitingForReply(t)||t.completed)return;
  const {amount,guest}=t.quote;
  if(guest){
    if(state.guestUsed+amount>limits.guest){
      if(!state.signed){openModal('signup');return;}
      // A different guest task used the last slot. Show the new price before spending.
      t.quote=serviceQuote();
      save();render();notify('Guest tasks used. Review the credit price before accepting.');
      return;
    }
    state.guestUsed+=amount;
  }else{
    if(!state.signed||state.credits<amount){openModal(state.signed?'plans':'signup');return;}
    recordCredits(-amount,inPrivate()?'Private task accepted':'Task accepted · '+specialists[t.topic].title,
      inPrivate()?'':'chat/'+t.id);
  }
  t.updated=Date.now();
  t.settled=true;
  t.completed=true;
  save();render();
  workspace.scrollTop=workspace.scrollHeight;
}
