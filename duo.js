'use strict';
if(!readOnly && new URLSearchParams(location.search).get('camera')!=='1'){
  const streams=new Map(), clears=new Map();
  const unbooked=[];
  let testing=false,generation=0,active=[],finished=false,knockout=null;
  const removedByHand=new Set();
  const resolvedFalls=new Set();
  const board=window.Scoreboard;
  const turn=()=>generation+':'+DartGame.key(board.game);
  const now=()=>performance.now();
  const fusion=DartFusion({turn,onRefine(original,reading){
    const item=unbooked.find(shot=>shot.observation===original);
    if(!item||!item.confirmation||reading.partial||reading.confirmation)return;
    const source='Kamera '+[original.camera,reading.camera].sort().join('+');
    const readings=[...item.meta.readings,{camera:reading.camera,shotId:reading.shotId,label:reading.label,
      position:reading.position,error:reading.error}];
    Object.assign(item,{label:reading.label,position:reading.position,source,confirmation:false,
      meta:{...item.meta,readings,reason:reading.review||'',modelLabel:undefined}});
    drainShots();
  },commit(label,source,position,detail){
    if(testing){
      const detailText=detail.readings.map(r=>r.camera+' · '+r.label+
        (r.confirmation?'?':'')+
        (r.modelLabel?' · KI '+r.modelLabel:'')).join(' / ');
      window.dispatchEvent(new CustomEvent('camera-trial',{detail:detailText+(detail.reason?' · '+detail.reason:'')}));
      return true;
    }
    if(board.locked()||board.missingDarts||board.game.hits.length+unbooked.length>=3)return false;
    const readings=detail.readings.map(({camera,shotId,label,position,error})=>({camera,shotId,label,position,error}));
    const modelLabel=detail.readings.find(r=>r.label===label&&r.modelLabel)?.modelLabel;
    const suggestion=modelLabel&&modelLabel!==label?'KI-Vorschlag '+modelLabel:'';
    const reason=[detail.reason,suggestion].filter(Boolean).join(' · ');
    const meta={origin:'camera',readings,reason,decision:'automatic',modelLabel:suggestion?modelLabel:undefined};
    const conflict=detail.readings.length===2&&detail.readings.every(r=>!r.partial)
      &&detail.readings[0].label!==detail.readings[1].label;
    const confirmation=Boolean(detail.picked?.confirmation)||conflict;
    let odds=detail.picked?.odds||[];
    if(conflict){
      const weights=new Map();
      for(const report of detail.readings){
        const options=report.odds?.length?report.odds:[{label:report.label,share:1}];
        for(const {label,share} of options)weights.set(label,(weights.get(label)||0)+share/2);
      }
      odds=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([label,share])=>({label,share}));
    }
    if(unbooked.length||confirmation){
      unbooked.push({label,source,position,meta,observation:detail.picked,odds,confirmation});
      board.refreshPending();
      return true;
    }
    return board.add(label,source,position,meta);
  }});
  function drainShots(){
    while(!board.locked()&&unbooked.length&&!unbooked[0].confirmation){
      const {label,source,position,meta}=unbooked[0];
      if(!board.add(label,source,position,meta))break;
      unbooked.shift();
    }
    if(board.locked()){unbooked.length=0;knockout=null;}
    board.refreshPending();
  }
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
    removedByHand.clear();
    resolvedFalls.clear();
    knockout=null;
    unbooked.length=0;
    finished=false;
    board.setMissingDarts(false);
    board.refreshPending();
    fusion.reset();
  }
  function advance(){
    if(unbooked.length||knockout)return;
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
  function canResolveKnockout(){
    return knockout&&unbooked.every(item=>!item.confirmation||item.meta.readings.some(
      reading=>reading.camera===knockout.camera&&knockout.shotIds.includes(reading.shotId)));
  }
  function resolveKnockout(label,automatic=false){
    if(!canResolveKnockout())return false;
    const {camera,shotIds}=knockout;
    if(label===null){
      removedByHand.add(camera);
      if(clears.has(camera))clears.get(camera).removed=true;
    }else if(!board.knockouts(camera,shotIds,unbooked,label,automatic))return false;
    else unbooked.length=0;
    for(const shotId of shotIds)resolvedFalls.add(shotId);
    knockout=null;
    drainShots();
    advance();
    return true;
  }
  window.DuoDarts={
    turn,reset,
    get testing(){return testing},
    get ready(){return active.length>0},
    get watchClear(){return !testing&&!finished&&board.game.hits.length+unbooked.length>0},
    get hold(){return Boolean(knockout)||board.missingDarts||board.game.hits.length+unbooked.length>=3},
    get pending(){return !canResolveKnockout()&&unbooked[0]?.confirmation?
      {odds:unbooked[0].odds,count:board.game.hits.length+unbooked.length}:null},
    get knockPending(){return knockout?{count:knockout.shotIds.length}:null},
    resolveKnockout,
    resolve(value){
      const item=unbooked[0];
      if(!item?.confirmation||board.locked())return false;
      if(value!==null){
        const hit=DartGame.parseHit(value);
        if(!hit)return false;
        if(!board.add(hit.label,item.source,undefined,{...item.meta,
          decision:'confirmed',reason:item.meta.reason,modelLabel:undefined}))return false;
      }else if(knockout){
        const discarded=item.meta.readings.filter(reading=>reading.camera===knockout.camera).map(r=>r.shotId);
        knockout.shotIds=knockout.shotIds.filter(shotId=>!discarded.includes(shotId));
        if(!knockout.shotIds.length)knockout=null;
      }
      unbooked.shift();
      drainShots();
      advance();
      return true;
    },
    test(on){
      if(on&&(fusion.waiting()||unbooked.length||knockout))return false;
      reset();testing=on;window.dispatchEvent(new Event('camera-test-change'));return true;
    },
    feed(id,ready){
      const at=now();
      const readyAt=ready?at:streams.get(id)?.readyAt??-Infinity;
      streams.set(id,{ready,at,readyAt});
      if(!ready)clears.delete(id);
    },
    hit(id,hit){
      if(hit.turn!==turn()||knockout||(!testing&&board.missingDarts))return;
      clears.delete(id);
      update();
      fusion.submit({...hit,camera:id},now());
    },
    knock(id,event){
      if(event.turn!==turn())return false;
      if(testing){
        window.dispatchEvent(new CustomEvent('camera-trial',{detail:'Kamera '+id+' · Dart verschwunden'}));
        return true;
      }
      if(knockout||board.locked()||board.missingDarts||fusion.waiting()||
        board.game.hits.length+unbooked.length>=3)return false;
      const shotIds=board.matchCameraShots(id,event.shotIds.filter(shotId=>!resolvedFalls.has(shotId)),unbooked);
      if(!shotIds.length)return false;
      knockout={camera:id,shotIds};
      update();
      if(event.automatic&&active.length===1&&shotIds.length===event.shotIds.length&&resolveKnockout('0',true))return true;
      board.refreshPending();
      return true;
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
      clears.set(id,{turn:observedTurn,removed:removed||removedByHand.has(id)});
      update();advance();
    }
  };
  window.addEventListener('manual-advance',reset);
  window.addEventListener('score-render',event=>{
    if(['undo','start'].includes(event.detail))reset();
    if(event.detail==='change'&&board.game.winner===null)finished=false;
    if(event.detail==='change'&&board.locked()&&unbooked.length){
      unbooked.length=0;
      board.refreshPending();
    }
  });
  setInterval(()=>{update();fusion.flush(now());advance();},80);
}
