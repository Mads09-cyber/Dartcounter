'use strict';
if(!readOnly && new URLSearchParams(location.search).get('camera')!=='1'){
  const streams=new Map(), clears=new Map();
  let testing=false,generation=0,active=[];
  const board=window.Scoreboard;
  const turn=()=>generation+':'+DartGame.key(board.game);
  const now=()=>performance.now();
  const fusion=DartFusion({turn,commit(label,source,position,detail){
    if(testing){
      const detailText=detail.readings.map(r=>r.camera+' · '+r.label).join(' / ');
      window.dispatchEvent(new CustomEvent('camera-trial',{detail:detailText+(detail.reason?' · '+detail.reason:'')}));
      return true;
    }
    if(board.locked())return false;
    const readings=detail.readings.map(({camera,label,position,error})=>({camera,label,position,error}));
    const meta={origin:'camera',readings,reason:detail.reason,decision:'automatic'};
    return board.add(label,source,position,meta);
  }});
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
    fusion.reset();
  }
  function advance(){
    if(testing||fusion.waiting()||!board.locked()||!active.length||byId('input-sheet')?.open)return;
    const t=turn();
    if(!active.every(id=>clears.get(id)===t))return;
    if(board.game.winner!==null){
      reset();
      window.dispatchEvent(new Event('camera-match-cleared'));
    }else if(board.advance())reset();
  }
  window.DuoDarts={
    turn,reset,
    get testing(){return testing},
    get ready(){return active.length>0},
    test(on){
      if(on&&fusion.waiting())return false;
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
