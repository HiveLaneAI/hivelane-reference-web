// Local, scripted examples. Only the messages shared with this specialist inform the reply.
function specialistReply(t,input){
  const round=t.messages.length;
  const notes=[...t.messages.map(m=>m.input),input].join('\n');
  const say=(answer,follow='',needsInput=false)=>({answer,follow,needsInput});
  const deliver=(answer,follow)=>({...say(answer,follow),delivery:true});
  const ask=(question,suggestion)=>say(question,suggestion,true);
  const steps=templates[t.topic].steps;
  // Offer a different useful detail if the visitor keeps exploring the example.
  function more(priority,first,second,third){
    const answers=priority?[second,first,third]:[first,second,third];
    return say(answers.find(text=>!t.messages.some(m=>m.answer===text))||
      answers.find(text=>text!==t.messages.at(-1).answer));
  }

  if(t.topic==='design'){
    const reuse=/reuse|same (?:order )?id|沿用|复用|複用|同一[个個]?(?:订单|訂單)/i.test(notes);
    const fresh=/new (?:order )?id|new order on|重新[建生]|新的?(?:订单|訂單| *id)/i.test(notes);
    if(!round){
      if(reuse||fresh)return ask('The original order ID identifies the purchase. Does your payment provider also get the same idempotency key when you retry?', 'We generate a new payment key on each attempt.');
      return ask('A timeout can hide a successful charge. Does your retry reuse the original order ID?',steps[0][1]);
    }
    if(round===1){
      const risk=reuse?'Keeping the order ID helps. A second charge is still possible if the payment key changes.':
        fresh?'That creates a second order even if the first payment succeeds.':'A retry can create a second order while the first payment is still pending.';
      return say(risk+' Keep one stable order ID and one payment key for the same purchase. If the status is unknown, look up the first attempt before trying again.',steps[1][1]);
    }
    if(round===2)return deliver('Regression test · Late payment confirmation\n1. Save order A and hold its successful payment response.\n2. Trigger the timeout and retry with the same order ID and payment key.\n3. Release the original response after the retry finishes.\n4. Verify one order, one successful payment and one receipt.', 'What if the webhook arrives twice?');
    const events='Store the provider’s event ID with a unique constraint. Apply the order update and queue the receipt in the same transaction. Replaying the same event should queue zero extra receipts.';
    const summary='Design review note — one purchase keeps one order ID and one payment key across retries. Test a late confirmation and a duplicate webhook before release.';
    return more(/summar|short|总结|總結/i.test(input),events,summary,steps[3][0]);
  }

  if(t.topic==='audio'){
    const advice=/advice|tips?|takeaway|建议|建議|技巧/i.test(notes);
    const focus=advice?'practical tip':'surprising finding';
    const seconds=Number(notes.match(/\b(30|60)\s*[- ]?(?:s\b|sec|秒)/i)?.[1]||45);
    if(!round){
      if(advice||/surpris|finding|发现|發現|反转|反轉/i.test(input))return ask('Should the guest’s voice open the trailer, or should we hear the interview question first?', 'Start with the guest.');
      return ask('What should listeners remember most — the guest’s surprising finding or a piece of advice?',steps[0][1]);
    }
    const guest=/start with the guest|guest first|嘉宾先|嘉賓先/i.test(notes);
    if(round===1)return say((guest?'Open with a short excerpt of the guest’s voice.':'Open with the interviewer’s question.')+' Keep the first complete answer about the '+focus+' intact. Use one example to show why it matters, then invite listeners to the full episode.', 'Give me the '+seconds+'-second timing sheet.');
    if(round===2){
      const cut=seconds===30?17:seconds===60?32:24;
      return deliver('Trailer edit · '+seconds+' seconds\n00–05s  '+(guest?'Guest sound bite':'Opening question')+'\n05–'+cut+'s  Guest’s '+focus+'\n'+cut+'–'+(seconds-5)+'s  One concrete example\n'+(seconds-5)+'–'+seconds+'s  “Hear the full conversation in this week’s episode.”',steps[2][1]);
    }
    const shorter='For a 15-second version, use 3 seconds for the question, 9 for one complete thought and 3 for “Listen to the full episode.”';
    const mix='Keep the music quiet under the guest’s words. Fade it up on the closing line, then check the whole cut on a phone speaker.';
    return more(/short|15|缩短|縮短/i.test(input),steps[3][0],shorter,mix);
  }

  if(t.topic==='code'){
    if(!round){
      if(/debounc|防抖/i.test(input))return ask('Can two searches still overlap if the first response takes longer than the debounce delay?', 'Yes, slow responses can arrive late.');
      return ask('Can two searches be in flight together? A slow first response could replace the newer results.',steps[0][1]);
    }
    const clear=/clear|empty|清空|删除|刪除/i.test(notes);
    if(round===1)return say(steps[1][0]+(clear?' Increment the sequence even when the input becomes empty.':''),steps[1][1]);
    if(round===2)return deliver('Browser regression test\n1. Hold the response to “tea”.\n2. Search for “teapot” and return that result first.\n3. Release “tea” and wait for both responses to finish.\n4. Verify that only “teapot” appears.'+(clear?' Clear the field and assert that the list stays empty.':''),clear?'What happens on an error?':'What if the user clears the field?');
    const empty='On clear, increment the sequence and empty the list immediately. Release a delayed response in the test and verify that no results reappear.';
    const error='Guard the error and loading states with the same sequence check. An old failure should never replace a successful result for the current query.';
    return more(/error|fail|错误|失敗|失败/i.test(input),empty,error,steps[3][0]);
  }

  if(t.topic==='translate'){
    const review=/review screen|another screen|no charge|doesn.t charge|does not charge|不会扣|不會扣|不扣款|下一[步頁页]/i.test(notes);
    if(!round){
      if(review||/charges? (the|my) card|immediate|立即扣|直接扣/i.test(input))return ask('Can the buyer see the total next to the button?', 'Yes, the amount is right above it.');
      return ask(...steps[0]);
    }
    if(round===1)return review?
      say('Use「檢查訂單」to tell buyers the next screen is a review step. Save「確認付款」for the button that actually charges the card.', 'Write the copy for both screens.'):
      say(steps[1][0],'Write the pending and success messages.');
    if(round===2)return deliver((review?'Review · 檢查訂單\n':'')+'Pay · 確認付款\nPending · 付款處理中，請稍候。\nSuccess · 付款成功。你可以在訂單紀錄查看明細。', 'What should I show if payment fails?');
    const failure='For a confirmed failure, show「付款失敗，請更換付款方式或再試一次。」If the result is still unknown, keep the pending message and check the order status first.';
    const brief='Short labels for a narrow screen —「確認付款」→「處理中」→「付款成功」. Keep the total visible before the tap.';
    return more(/short|短/i.test(input),failure,brief,steps[3][0]);
  }
}
