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
  const fusion=DartFusion({turn,resolve:window.FrogPrecision?.resolve,onRefine(original,reading,resolved){
    if(resolved?.confirmation||(resolved||reading).label==='0')return;
    const item=unbooked.find(shot=>shot.observation===original);
    if(!item||!item.confirmation||!resolved&&(reading.partial||reading.confirmation))return;
    const picked=resolved||reading;
    const source='Kamera '+[original.camera,reading.camera].sort().join('+');
    const readings=[...item.meta.readings,{camera:reading.camera,evidence:reading.evidence,shotId:reading.shotId,label:reading.label,
      position:reading.position,error:reading.error}];
    Object.assign(item,{label:picked.label,position:picked.position,source,confirmation:false,
      meta:{...item.meta,readings,reason:picked.review||'',odds:picked.odds,certainty:picked.certainty,modelLabel:undefined}});
    drainShots();
  },commit(label,source,position,detail){
    if(testing){
      const detailText=detail.readings.map(r=>r.camera+' · '+r.label+
        (r.confirmation?'?':'')+
        (r.modelLabel?' · KI '+r.modelLabel:'')).join(' / ');
      window.dispatchEvent(new CustomEvent('camera-trial',{detail:detailText+(Number.isFinite(detail.picked?.certainty)?' → '+label+' · Modellgewicht '+Math.round(detail.picked.certainty*100)+' %':'')+(detail.reason?' · '+detail.reason:'')}));
      return true;
    }
    if(board.botTurn||board.locked()||board.missingDarts||board.game.hits.length+unbooked.length>=3)return false;
    const readings=detail.readings.map(({camera,shotId,label,position,error,evidence})=>({camera,shotId,label,position,error,evidence}));
    const personal=detail.readings.length===1?detail.picked?.personal:
      detail.readings.every(r=>r.personal&&r.personal===detail.readings[0].personal)?detail.readings[0].personal:undefined;
    const modelLabel=personal||detail.readings.find(r=>r.label===label&&r.modelLabel)?.modelLabel;
    const suggestion=modelLabel&&modelLabel!==label?(personal?'Persönlicher Vorschlag ':'KI-Vorschlag ')+modelLabel:'';
    const reason=[label==='0'?'Fehlwurf bestätigen':detail.reason,suggestion].filter(Boolean).join(' · ');
    const meta={origin:'camera',readings,reason,decision:'automatic',modelLabel:suggestion?modelLabel:undefined};
    const weighted=Number.isFinite(detail.picked?.certainty);
    if(weighted){
      meta.odds=detail.picked.odds;meta.certainty=detail.picked.certainty;
      meta.combined=!!detail.picked.joint;
    }
    const conflict=!weighted&&detail.readings.length===2&&detail.readings.every(r=>!r.partial)
      &&detail.readings[0].label!==detail.readings[1].label;
    // Zero from an image is only a proposal, never a silently booked miss.
    const confirmation=label==='0'||Boolean(detail.picked?.confirmation)||conflict;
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
      checkpoint();
      return true;
    }
    return board.add(label,source,position,meta);
  }});
  const pendingKey='crazyfrog-open-throws-v1';
  function checkpoint(){
    try{
      if(!unbooked.length&&!knockout)localStorage.removeItem(pendingKey);
      else localStorage.setItem(pendingKey,JSON.stringify({turn:DartGame.key(board.game),
        last:board.actions.at(-1)?.id,length:board.actions.length,config:board.game.config,
        queue:unbooked,knockout}));
    }catch{}
    board.refreshPending();
  }
  function drainShots(){
    while(!board.locked()&&unbooked.length&&!unbooked[0].confirmation){
      const {label,source,position,meta}=unbooked[0];
      if(!board.add(label,source,position,meta))break;
      unbooked.shift();
    }
    if(board.locked()){unbooked.length=0;knockout=null;}
    checkpoint();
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
    checkpoint();
    fusion.reset();
  }
  function advance(){
    if(unbooked.length||knockout)return;
    if(board.botTurn||testing||finished||fusion.waiting()||!board.game.hits.length||!active.length)return;
    const t=turn();
    // Keep a recently ready camera in the check when a hand briefly obscures it.
    const time=now();
    const observations=[...streams].filter(([,state])=>time-state.readyAt<2300)
      .map(([id])=>clears.get(id));
    if(!observations.length||!observations.every(reading=>reading?.turn===t&&time-reading.at<1800))return;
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
    get learning(){return !testing&&!!window.DartLearning?.enabled;},
    get testing(){return testing},
    get ready(){return active.length>0},
    get watchClear(){return !testing&&!finished&&board.game.hits.length+unbooked.length>0},
    get hold(){return Boolean(board.botTurn)||Boolean(knockout)||board.missingDarts||board.game.hits.length+unbooked.length>=3},
    get phase(){
      if(testing)return 'test';
      if(knockout||unbooked.length||board.missingDarts)return 'review';
      if(board.locked())return 'removal';
      if(fusion.waiting())return 'fusion';
      return 'ready';
    },
    get pending(){return !canResolveKnockout()&&unbooked[0]?.confirmation?
      {removed:[...clears.values()].some(r=>r.removed),personal:unbooked[0].meta.readings.length===1&&window.DartLearning?.enabled?unbooked[0].observation?.personal:null,label:unbooked[0].label,certainty:unbooked[0].meta.certainty,evidence:unbooked[0].observation?.evidence,odds:unbooked[0].odds,count:board.game.hits.length+unbooked.length}:null},
    get knockPending(){return knockout?{count:knockout.shotIds.length}:null},
    resolveKnockout,
    confirmClear(){
      if(testing||board.botTurn||finished)return false;
      fusion.flush(now());
      if(fusion.waiting())return false;
      if(knockout&&!resolveKnockout(null))return false;
      if(unbooked.length)return false;
      if(board.locked()&&board.game.hits.length){
        if(board.game.winner!==null){finished=true;window.dispatchEvent(new Event('camera-match-cleared'));}
        else if(!board.advance(true))return false;
        else reset();
      }else{
        // Do not invent missing throws or end a partially scored visit.
        generation++;fusion.reset();clears.clear();removedByHand.clear();
        if(board.game.hits.length)board.setMissingDarts(true);
      }
      window.dispatchEvent(new Event('camera-manual-clear'));
      return true;
    },
    resolve(value){
      const item=unbooked[0];
      if(!item?.confirmation||board.locked())return false;
      if(value!==null){
        const hit=DartGame.parseHit(value);
        if(!hit)return false;
        if(!board.add(hit.label,item.source,undefined,{...item.meta,
          decision:'confirmed',previous:item.label,reason:item.meta.reason,modelLabel:undefined}))return false;
        window.DartLearning?.record(board.actions.at(-1));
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
      if(board.botTurn||hit.turn!==turn()||knockout||(!testing&&board.missingDarts))return;
      clears.delete(id);
      update();
      const reading={...hit,camera:id};
      if(window.FrogPrecision?.valid(reading.cloud)){
        const options=window.FrogPrecision.distribution(reading.cloud);
        reading.odds=options.slice(0,3).map(({label,share})=>({label,share}));
      }
      if(!testing)window.DartLearning?.prepare(reading);
      fusion.submit(reading,now());
    },
    knock(id,event){
      if(event.turn!==turn())return false;
      if(testing){
        window.dispatchEvent(new CustomEvent('camera-trial',{detail:'Kamera '+id+' · Dart verschwunden'}));
        return true;
      }
      if(board.botTurn||knockout||board.locked()||board.missingDarts||fusion.waiting()||
        board.game.hits.length+unbooked.length>=3)return false;
      const shotIds=board.matchCameraShots(id,event.shotIds.filter(shotId=>!resolvedFalls.has(shotId)),unbooked);
      if(!shotIds.length)return false;
      knockout={camera:id,shotIds};
      update();
      if(event.automatic&&active.length===1&&shotIds.length===event.shotIds.length&&resolveKnockout('0',true))return true;
      checkpoint();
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
      const firstRemoval=removed&&!clears.get(id)?.removed;
      clears.set(id,{turn:observedTurn,removed:removed||removedByHand.has(id),at:now()});
      if(knockout?.camera===id&&removed&&canResolveKnockout())resolveKnockout(null);
      if(firstRemoval&&unbooked.length)board.refreshPending();
      update();advance();
    }
  };
  try{
    const saved=JSON.parse(localStorage.getItem(pendingKey)||'null');
    if(saved&&saved.turn===DartGame.key(board.game)&&saved.last===board.actions.at(-1)?.id&&
      saved.length===board.actions.length&&JSON.stringify(saved.config)===JSON.stringify(board.game.config)&&
      !board.locked()&&saved.queue.length+board.game.hits.length<=3){
      unbooked.push(...saved.queue);
      knockout=saved.knockout;
      board.refreshPending();
    }
  }catch{}
  window.addEventListener('manual-advance',reset);
  window.addEventListener('score-render',event=>{
    if(['undo','start'].includes(event.detail))reset();
    if(event.detail==='change'&&board.game.winner===null)finished=false;
    if(event.detail==='change'&&board.locked()&&unbooked.length){
      unbooked.length=0;
      checkpoint();
    }
  });
  setInterval(()=>{update();fusion.flush(now());advance();},80);
}

