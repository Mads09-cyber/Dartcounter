'use strict';
if(!readOnly && new URLSearchParams(location.search).get('camera')!=='1'){
  const streams=new Map(), clears=new Set();
  const turn=()=>DartGame.key(window.Scoreboard.game);
  const fusion=DartFusion({turn,commit:(...args)=>window.Scoreboard.add(...args)});
  const now=()=>performance.now();
  let active=[];
  function update(){
    active=[...streams].filter(([,state])=>state.ready&&now()-state.at<1800).map(([id])=>id);
    fusion.setActive(active);
    const label=active.length===2?'Duo · Kamera A + B':active.length?'Ein-Kamera-Modus · '+active[0]:'Keine Kamera zur Wertung bereit';
    const target=byId('duo-state');
    if(target.textContent!==label)target.textContent=label;
  }
  function advance(){
    if(!window.Scoreboard.locked()||!active.length||!active.every(id=>clears.has(id)))return;
    fusion.flush(now(),true);
    if(window.Scoreboard.advance())fusion.reset(now());
    clears.clear();
  }
  window.DuoDarts={
    turn,
    feed(id,ready){streams.set(id,{ready,at:now()});},
    hit(id,hit){
      clears.delete(id);update();
      fusion.submit({...hit,camera:id},now());
    },
    clear(id){clears.add(id);update();advance();},
    reset(){clears.clear();fusion.reset(now());}
  };
  window.addEventListener('manual-advance',window.DuoDarts.reset);
  window.addEventListener('score-render',event=>{
    if(event.detail==='undo'||event.detail==='start')window.DuoDarts.reset();
  });
  setInterval(()=>{update();fusion.flush(now());advance();},80);
}
