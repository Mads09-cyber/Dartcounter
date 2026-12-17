'use strict';
if(!readOnly && new URLSearchParams(location.search).get('camera')!=='1'){
  const streams=new Map(), clears=new Map();
  let testing=false,generation=0,active=[],finished=false;
  const board=window.Scoreboard;
  const turn=()=>generation+':'+DartGame.key(board.game);
  const now=()=>performance.now();
  const fusion=DartFusion({turn,commit(label,source,position,detail){
    if(testing){
      const detailText=detail.readings.map(r=>r.camera+' · '+r.label+
        (r.modelLabel?' · KI '+r.modelLabel:'')).join(' / ');
      window.dispatchEvent(new CustomEvent('camera-trial',{detail:detailText+(detail.reason?' · '+detail.reason:'')}));
      return true;
    }
    if(board.locked()||board.missingDarts)return false;
    const readings=detail.readings.map(({camera,label,position,error})=>({camera,label,position,error}));
    const modelLabel=detail.readings.find(r=>r.label===label&&r.modelLabel)?.modelLabel;
    const suggestion=modelLabel&&modelLabel!==label?'KI-Vorschlag '+modelLabel:'';
    const reason=[detail.reason,suggestion].filter(Boolean).join(' · ');
    const meta={origin:'camera',readings,reason,decision:'automatic',modelLabel:suggestion?modelLabel:undefined};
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
    finished=false;
    board.setMissingDarts(false);
    fusion.reset();
  }
  function advance(){
    if(testing||finished||fusion.waiting()||!board.game.hits.length||!active.length)return;
    const t=turn();
    // Keep a recently ready camera in the check when a hand briefly obscures it.
    const time=now();
    const observations=[...streams].filter(([,state])=>time-state.readyAt<2300)
      .map(([id])=>clears.get(id));
    if(!observations.every(reading=>reading?.turn===t))return;
    if(!board.locked()){
      if(observations.some(reading=>reading.removed))board.setMissingDarts(true);
      return;
    }
    if(board.game.winner!==null){
      if(byId('input-sheet')?.open)return;
      finished=true;
      window.dispatchEvent(new Event('camera-match-cleared'));
    }else if(board.advance(true))reset();
  }
  window.DuoDarts={
    turn,reset,
    get testing(){return testing},
    get ready(){return active.length>0},
    get watchClear(){return !testing&&!finished&&board.game.hits.length>0},
    get hold(){return board.missingDarts},
    test(on){
      if(on&&fusion.waiting())return false;
      reset();testing=on;window.dispatchEvent(new Event('camera-test-change'));return true;
    },
    feed(id,ready){
      const at=now();
      const readyAt=ready?at:streams.get(id)?.readyAt??-Infinity;
      streams.set(id,{ready,at,readyAt});
      if(!ready)clears.delete(id);
    },
    hit(id,hit){
      if(hit.turn!==turn()||(!testing&&board.missingDarts))return;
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
    clear(id,removed=false,observedTurn=turn()){
      if(observedTurn!==turn())return;
      clears.set(id,{turn:observedTurn,removed});
      update();advance();
    }
  };
  window.addEventListener('manual-advance',reset);
  window.addEventListener('score-render',event=>{
    if(['undo','start'].includes(event.detail))reset();
    if(event.detail==='change'&&board.game.winner===null)finished=false;
  });
  setInterval(()=>{update();fusion.flush(now());advance();},80);
}
