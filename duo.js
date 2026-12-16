'use strict';
if(!readOnly && new URLSearchParams(location.search).get('camera')!=='1'){
  const streams=new Map(), clears=new Map(), queue=[];
  let testing=false,generation=0,active=[];
  const board=window.Scoreboard;
  const turn=()=>generation+':'+DartGame.key(board.game);
  const now=()=>performance.now();
  const dialog=byId('check-dart');
  const fusion=DartFusion({turn,commit(label,source,position,detail){
    if(testing){
      const detailText=detail.readings.map(r=>r.camera+' · '+r.label).join(' / ');
      window.dispatchEvent(new CustomEvent('camera-trial',{detail:detailText+(detail.reason?' · '+detail.reason:'')}));
      return true;
    }
    if(board.locked())return false;
    const readings=detail.readings.map(({camera,label,position,error})=>({camera,label,position,error}));
    const meta={origin:'camera',readings,reason:detail.reason,decision:'automatic'};
    if(!queue.length&&!detail.reason)return board.add(label,source,position,meta);
    queue.push({source,meta,turn:detail.turn});
    if(queue.length===1)showReview();
    return true;
  }});
  function showReview(){
    const item=queue[0];
    if(!item){dialog.close();return;}
    byId('check-reason').textContent=item.meta.reason||'Weiteren Dart prüfen';
    const choices=byId('check-choices');
    choices.replaceChildren();
    for(const reading of item.meta.readings){
      const button=document.createElement('button');
      button.type='button';
      button.className='primary';
      button.textContent=reading.camera+' · '+reading.label+' · '+DartGame.parseHit(reading.label)?.points+' Punkte · Bestätigen';
      button.onclick=()=>resolve(item,reading.label,reading.position,'confirmed');
      choices.append(button);
    }
    byId('check-input').value='';
    byId('check-error').textContent='';
    if(!dialog.open)dialog.showModal();
  }
  function resolve(item,label,position,decision){
    if(!item||item!==queue[0]||item.turn!==turn())return;
    if(label!==null&&!board.add(label,item.source,position,{...item.meta,decision})){
      byId('check-error').textContent='Feld prüfen, z. B. T20, D16, Bull oder 0.';
      return;
    }
    queue.shift();
    if(board.locked())queue.length=0;
    showReview();
  }
  byId('check-edit').onsubmit=event=>{
    event.preventDefault();
    resolve(queue[0],byId('check-input').value,undefined,'corrected');
  };
  byId('check-dismiss').onclick=()=>resolve(queue[0],null);
  dialog.oncancel=event=>event.preventDefault();
  function update(){
    active=[...streams].filter(([,state])=>state.ready&&now()-state.at<1800).map(([id])=>id);
    fusion.setActive(active);
    const label=active.length===2?'Duo · Kamera A + B':active.length?'Ein-Kamera-Modus · '+active[0]:'Keine Kamera zur Wertung bereit';
    const target=byId('duo-state');
    if(target.textContent!==label)target.textContent=label;
  }
  function reset(){
    generation++;
    clears.clear();
    queue.length=0;
    if(dialog.open)dialog.close();
    fusion.reset();
  }
  function advance(){
    if(testing||queue.length||fusion.waiting()||!board.locked()||!active.length)return;
    if(active.every(id=>clears.get(id)===turn())&&board.advance())reset();
  }
  window.DuoDarts={
    turn,reset,
    get testing(){return testing},
    test(on){
      if(on&&(queue.length||fusion.waiting()))return false;
      reset();testing=on;window.dispatchEvent(new Event('camera-test-change'));return true;
    },
    feed(id,ready){
      streams.set(id,{ready,at:now()});
      if(!ready)clears.delete(id);
    },
    hit(id,hit){
      if(hit.turn!==turn())return;
      clears.delete(id);
      update();
      fusion.submit({...hit,camera:id},now());
    },
    disconnect(id){
      streams.delete(id);
      clears.delete(id);
      fusion.disconnect(id);
      update();
    },
    occupied(id){clears.delete(id);},
    clear(id){clears.set(id,turn());update();advance();}
  };
  window.addEventListener('manual-advance',reset);
  window.addEventListener('score-render',event=>{
    if(['undo','start','change'].includes(event.detail))reset();
  });
  setInterval(()=>{update();fusion.flush(now());advance();},80);
}
