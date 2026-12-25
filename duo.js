'use strict';
if(!readOnly && new URLSearchParams(location.search).get('camera')!=='1'&&!window.DuoDarts){
  (function initializeDuo(){
  try{window.dartCameraCount=localStorage.getItem('cf-camera-count')==='1'?1:2;}catch{window.dartCameraCount=2;}
  const streams=new Map(), clears=new Map();
  const unbooked=[];
  let testing=false,generation=0,active=[],finished=false,knockout=null;
  let reviewRequested=false,manualCleared=false;
  const CLEAR_TIMEOUT=8000;let waitSince=null,waitRevision=-1,waitTurn=null;
  const count=()=>board.game.hits.length+unbooked.length;
  const visitLimit=()=>board.game.bull?1:board.game.config.bullLimitEnabled&&board.game.config.names.length>1&&Number.isInteger(board.game.config.bullLimit)&&board.game.legDarts?Math.min(3,board.game.config.bullLimit-board.game.legDarts[board.game.player]+board.game.hits.length):3;
  const editingReview=()=>reviewRequested&&!!byId('input-sheet')?.open;
  const reviewReady=()=>unbooked.length>0&&(reviewRequested||count()>=visitLimit());
  // The number shown in the review panel is rounded to whole percent.
  // That same displayed share is now the sole threshold for a suggested field.
  const reaches55=share=>Number.isFinite(share)&&Math.round(share*100)>=55;
  const isFootball=()=>board.game.config.mode==='football';
  const ordinary=label=>label==='0'||/^(?:T)?(?:[1-9]|1[0-9]|20)$/.test(label);
  function cleanOdds(odds){
    const map=new Map();
    for(const o of Array.isArray(odds)?odds:[]){
      const label=DartGame.parseHit(o?.label)?.label;
      if(label&&Number.isFinite(o.share)&&o.share>=0&&o.share<=1)
        map.set(label,Math.max(map.get(label)||0,o.share));
    }
    return [...map].map(([label,share])=>({label,share})).sort((a,b)=>b.share-a.share);
  }
  function decide(picked,odds,conflict=false){
    if(picked.bounce&&picked.label==='0'&&!conflict&&!picked.confirmation)
      return {label:'0',confirmation:false,yellow:true,bounce:true};
    const choices=cleanOdds(odds);
    let top=choices[0], footballGroup=false;
    // In football darts all singles, triples and misses have the same game
    // effect. Retain the best actual field label; never turn a bull/double
    // into an ordinary field just to avoid a question mark.
    if(isFootball()&&choices.length){
      const other=choices.filter(o=>ordinary(o.label));
      const total=Math.min(1,other.reduce((sum,o)=>sum+o.share,0));
      const special=choices.find(o=>!ordinary(o.label));
      if(other.length&&total>=(special?.share??0)){
        top={label:other[0].label,share:total};footballGroup=other.length>1;
      }else top=special;
    }
    const certainty=picked.certainty;
    const share=top?.share??(!conflict&&Number.isFinite(certainty)&&certainty>=0&&certainty<=1?certainty:null);
    const wasUncertain=conflict||picked.label==='0'||!!picked.confirmation||
      (Number.isFinite(certainty)&&certainty<.75);
    if(share===null)return {label:picked.label,confirmation:wasUncertain};
    if(!reaches55(share))return {label:top?.label||picked.label,confirmation:true};
    const label=top?.label||picked.label;
    const yellow=wasUncertain||label!==picked.label||label==='0'||share<.75||!!picked.review||footballGroup;
    return {label,confirmation:false,share,yellow,footballGroup};
  }
  function mark(meta,decision){
    if(!decision.yellow)return;
    const oldReason=meta.reason;
    meta.autoYellow=true;
    if(decision.bounce){meta.reason='Abpraller · als Fehlwurf gewertet';return;}
    meta.reason='Automatisch gebucht · '+Math.round(decision.share*100)+' % '+(decision.footballGroup?'Spielwirkung (ohne Tor/Ballgewinn)':'Feldanteil')+
      (oldReason?' · '+oldReason:'');
  }
  function combinedOdds(readings){
    const weights=new Map();
    for(const report of readings){
      const options=cleanOdds(isFootball()&&report.allOdds?.length?report.allOdds:report.odds?.length?report.odds:[{label:report.label,share:1}]);
      for(const {label,share} of options)weights.set(label,(weights.get(label)||0)+share/readings.length);
    }
    return [...weights].sort((a,b)=>b[1]-a[1]).map(([label,share])=>({label,share}));
  }
  const removedByHand=new Set();
  const resolvedFalls=new Set();
  const board=window.Scoreboard;
  const turn=()=>generation+':'+DartGame.key(board.game);
  const now=()=>performance.now();
  const fusion=window.DartFusion({turn,resolve:window.FrogPrecision?.resolve,onRefine(original,reading,resolved){
    if(byId('input-sheet')?.open)return;
    const item=unbooked.find(shot=>shot.observation===original);
    if(!item||!item.confirmation)return;
    const picked=resolved||reading;
    const conflict=!resolved&&original.label!==reading.label;
    const odds=conflict?combinedOdds([original,reading]):isFootball()&&picked.allOdds?picked.allOdds:picked.odds;
    const decision=decide(picked,odds,conflict);
    if(decision.confirmation||(!resolved&&reading.partial&&!decision.share))return;
    const source='Kamera '+[original.camera,reading.camera].sort().join('+');
    const readings=[...item.meta.readings,{camera:reading.camera,evidence:reading.evidence,shotId:reading.shotId,label:reading.label,
      position:reading.position,error:reading.error}];
    Object.assign(item,{label:decision.label,position:decision.label===picked.label?picked.position:undefined,source,confirmation:false,
      meta:{...item.meta,readings,reason:picked.review||'',odds,certainty:picked.certainty,modelLabel:undefined}});
    item.odds=odds;mark(item.meta,decision);
    drainShots();
  },commit(label,source,position,detail){
    if(testing){
      const detailText=detail.readings.map(r=>r.camera+' · '+r.label+
        (r.confirmation?'?':'')+
        (r.modelLabel?' · KI '+r.modelLabel:'')).join(' / ');
      window.dispatchEvent(new CustomEvent('camera-trial',{detail:detailText+(Number.isFinite(detail.picked?.certainty)?' → '+label+' · Modellgewicht '+Math.round(detail.picked.certainty*100)+' %':'')+(detail.reason?' · '+detail.reason:'')}));
      return true;
    }
    if(board.botTurn||board.locked()||board.missingDarts||editingReview()||count()>=visitLimit())return false;
    if(board.game.bull){
      const picked=detail.picked;
      const pos=picked.bounce?undefined:picked.cloud?.center||picked.position||picked.point;
      const r=Array.isArray(pos)&&pos.length===2&&pos.every(Number.isFinite)?Math.hypot(...pos):Infinity;
      const uncertain=detail.readings.some(r=>r.bounce)&&!detail.readings.every(r=>r.bounce)||!picked.bounce&&(picked.partial||picked.confirmation||detail.reason==='Kameras weichen ab'||(picked.error||0)>4);
      return board.addBull(r<=170?r:null,source,pos,{origin:'camera',bullReview:!!uncertain,reason:uncertain?'Abstand prüfen':'',readings:detail.readings.map(x=>({camera:x.camera,shotId:x.shotId}))},label);
    }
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
    const conflict=detail.readings.length===2&&(detail.readings.some(r=>r.bounce)&&!detail.readings.every(r=>r.bounce)||!weighted&&detail.readings.every(r=>!r.partial)&&detail.readings[0].label!==detail.readings[1].label);
    const odds=conflict?combinedOdds(detail.readings):isFootball()&&Array.isArray(detail.picked?.allOdds)?
      detail.picked.allOdds:detail.picked?.odds||[];
    const decision=decide(detail.picked,odds,conflict);
    const confirmation=decision.confirmation;
    if(label!==decision.label){
      label=decision.label;
      position=detail.readings.find(r=>r.label===label)?.position;
    }
    if(odds.length)meta.odds=odds.slice(0,3);
    mark(meta,decision);
    if(unbooked.length||confirmation){
      unbooked.push({label,source,position,meta,observation:detail.picked,odds,confirmation});
      checkpoint();
      return true;
    }
    const accepted=board.add(label,source,position,meta);
    if(accepted&&board.game.hits.length===3&&board.locked()){waitSince=now();waitTurn=turn();waitRevision=board.revision;}
    return accepted;
  }});
  const pendingKey='crazyfrog-open-throws-v1';
  function checkpoint(){
    try{
      if(!unbooked.length&&!knockout)localStorage.removeItem(pendingKey);
      else localStorage.setItem(pendingKey,JSON.stringify({turn:DartGame.key(board.game),
        last:board.actions.at(-1)?.id,length:board.actions.length,config:board.game.config,
        queue:unbooked,knockout,reviewRequested}));
    }catch{}
    board.refreshPending();
  }
  function drainShots(){
    while(!board.locked()&&unbooked.length&&!unbooked[0].confirmation){
      const item=unbooked.shift(),{label,source,position,meta}=item;
      if(!board.add(label,source,position,meta)){unbooked.unshift(item);break;}
    }
    if(board.locked()){unbooked.length=0;knockout=null;}
    if(!unbooked.length)reviewRequested=false;
    checkpoint();
  }
  function update(){
    active=[...streams].filter(([id,state])=>(id!=='B'||window.dartCameraCount!==1)&&state.ready&&now()-state.at<1800).map(([id])=>id);
    fusion.setActive(active);
    const label=active.length===2?'Duo · Kamera A + B':active.length?'Ein-Kamera-Modus · '+active[0]:'Keine Kamera zur Wertung bereit';
    const target=byId('duo-state');
    if(target.textContent!==label)target.textContent=label;
  }
  function reset(){
    generation++;
    waitSince=waitTurn=null;waitRevision=-1;
    clears.clear();
    removedByHand.clear();
    resolvedFalls.clear();
    knockout=null;
    unbooked.length=0;
    finished=false;reviewRequested=false;manualCleared=false;
    board.setMissingDarts(false);
    fusion.reset();
    checkpoint();
  }
  function freshClear(){
    const t=turn(),time=now();
    const observations=[...streams].filter(([id,state])=>(id!=='B'||window.dartCameraCount!==1)&&time-state.readyAt<2300)
      .map(([id])=>clears.get(id));
    return observations.length&&observations.every(reading=>reading?.turn===t&&time-reading.at<1800)?observations:null;
  }
  function advance(){
    if(board.botTurn||testing||finished||fusion.waiting()){
      waitSince=null;return;
    }
    const observations=freshClear();
    if(unbooked.length){
      waitSince=null;
      if((manualCleared||count()>=visitLimit())&&!reviewRequested){
        reviewRequested=true;checkpoint();
      }
      return;
    }
    if(!board.game.hits.length){manualCleared=false;waitSince=null;return;}
    if(!board.locked()){
      waitSince=null;
      if(manualCleared)board.setMissingDarts(true);
      return;
    }
    if(byId('input-sheet')?.open){waitSince=null;return;}
    // Only three actually booked darts qualify. No automatic guesses, no
    // missing darts, no uncertain Bull distances, no timeout during editing.
    const eligible=!board.game.bull&&board.game.hits.length===3&&
      board.game.winner===null&&!board.missingDarts&&!knockout&&
      board.game.hits.some(h=>String(h.source||'').startsWith('Kamera '));
    if(eligible){
      if(waitSince===null||waitTurn!==turn()||waitRevision!==board.revision){
        waitSince=now();waitTurn=turn();waitRevision=board.revision;
      }
    }else waitSince=null;
    const timedOut=waitSince!==null&&now()-waitSince>=CLEAR_TIMEOUT;
    if(!manualCleared&&(!active.length||!observations)&&!timedOut)return;
    if(board.game.winner!==null){
      finished=true;
      window.dispatchEvent(new Event('camera-match-cleared'));
    }else if(board.advance(true)){
      reset();
      // Camera engines receive the new turn, but never treat unknown old
      // darts as a new empty reference merely because the scoreboard advanced.
      window.dispatchEvent(new CustomEvent('camera-turn-advanced',{detail:{turn:turn(),timeout:timedOut}}));
      if(timedOut)byId('manual-clear-feedback').textContent='Spieler automatisch gewechselt · alte Darts bitte entfernen, falls sie noch stecken.';
    }
  }
  function canResolveKnockout(){
    return knockout&&unbooked[0]?.kind==='knockout';
  }
  function resolveKnockout(label,automatic=false){
    if(!reviewReady()||!canResolveKnockout())return false;
    reviewRequested=true;
    const {camera,shotIds}=knockout;
    const item=unbooked.shift();
    if(label===null){
      removedByHand.add(camera);
      if(clears.has(camera))clears.get(camera).removed=true;
    }else {
      // Earlier uncertain darts have already been reviewed; later darts remain
      // queued so recording the new impact cannot change their throw order.
      if(!board.knockouts(camera,shotIds,[],label,automatic)){
        unbooked.unshift(item);return false;
      }
    }
    for(const shotId of shotIds)resolvedFalls.add(shotId);
    knockout=null;
    drainShots();
    advance();
    return true;
  }
  function beginReview(allThrown=false){
    if(testing||board.botTurn||board.locked())return false;
    fusion.flush(now());
    if(fusion.waiting())return false;
    if(allThrown){
      // A camera may miss an entire throw. Never fill missing slots with zeros.
      while(count()<visitLimit())unbooked.push({label:null,source:'manuell',meta:{origin:'manual'},
        odds:[],confirmation:true,kind:'missing'});
    }
    if(!unbooked.length)return false;
    reviewRequested=true;checkpoint();return true;
  }
  window.DuoDarts={
    turn,reset,
    get learning(){return !testing&&!!window.DartLearning?.enabled;},
    get testing(){return testing},
    get ready(){return active.length>0},
    get watchClear(){return !testing&&!finished&&count()>0},
    get hold(){return Boolean(board.botTurn)||board.missingDarts||editingReview()||count()>=visitLimit()},
    get reviewReady(){return reviewReady();},
    get hasUnresolved(){return unbooked.length>0;},
    get queued(){return unbooked.map(item=>({label:item.confirmation?'?':item.label,uncertain:!!item.confirmation,yellow:!!item.meta?.autoYellow}));},
    beginReview,
    get phase(){
      if(testing)return 'test';
      if(knockout||unbooked.length||board.missingDarts)return 'review';
      if(board.locked())return 'removal';
      if(fusion.waiting())return 'fusion';
      return 'ready';
    },
    get pending(){return !canResolveKnockout()&&unbooked[0]?.confirmation?
      {removed:manualCleared||[...clears.values()].some(r=>r.removed),personal:unbooked[0].meta?.readings?.length===1&&window.DartLearning?.enabled?unbooked[0].observation?.personal:null,label:unbooked[0].label,certainty:unbooked[0].meta?.certainty,evidence:unbooked[0].observation?.evidence,odds:unbooked[0].odds||[],count:count(),index:board.game.hits.length+1,missing:unbooked[0].kind==='missing'}:null},
    get knockPending(){return canResolveKnockout()?{count:knockout.shotIds.length,index:board.game.hits.length+1}:null},
    resolveKnockout,
    confirmClear(){
      if(testing||board.botTurn||finished)return false;
      fusion.flush(now());
      if(fusion.waiting())return false;
      if(unbooked.length){
        // Keep the unresolved queue even if the player clears the physical board.
        reviewRequested=true;manualCleared=true;
        window.dispatchEvent(new Event('camera-manual-clear'));
        checkpoint();return true;
      }
      if(board.locked()&&board.game.hits.length){
        if(board.game.winner!==null){finished=true;window.dispatchEvent(new Event('camera-match-cleared'));}
        else if(!board.advance(true))return false;
        else reset();
      }else{
        generation++;fusion.reset();clears.clear();removedByHand.clear();
        if(board.game.hits.length)board.setMissingDarts(true);
      }
      window.dispatchEvent(new Event('camera-manual-clear'));
      return true;
    },
    resolve(value){
      const item=unbooked[0];
      if(!reviewReady()||!item?.confirmation||item.kind==='knockout'||board.locked())return false;
      // Latch review on entry: discarding one provisional dart must not close
      // the review while there are still other unknowns from the same visit.
      reviewRequested=true;
      if(value!==null){
        const hit=DartGame.parseHit(value);
        if(!hit)return false;
        unbooked.shift();
        if(!board.add(hit.label,item.source,undefined,{...item.meta,
          decision:'confirmed',previous:item.label,reason:item.meta.reason,modelLabel:undefined})){
          unbooked.unshift(item);return false;
        }
        if(item.meta.origin==='camera')window.DartLearning?.record(board.actions.at(-1));
      }else{
        unbooked.shift();
        if(knockout){
          const discarded=(item.meta.readings||[]).filter(reading=>reading.camera===knockout.camera).map(r=>r.shotId);
          knockout.shotIds=knockout.shotIds.filter(shotId=>!discarded.includes(shotId));
          if(!knockout.shotIds.length){
            const marker=unbooked.find(q=>q.kind==='knockout');
            if(marker){marker.kind='missing';marker.source='manuell';marker.meta={origin:'manual'};}
            knockout=null;
          }
        }
      }
      drainShots();advance();return true;
    },
    test(on){
      if(on&&(fusion.waiting()||unbooked.length||knockout))return false;
      reset();testing=on;window.dispatchEvent(new Event('camera-test-change'));return true;
    },
    feed(id,ready){
      if(id==='B'&&window.dartCameraCount===1)return false;
      const at=now();
      const readyAt=ready?at:streams.get(id)?.readyAt??-Infinity;
      streams.set(id,{ready,at,readyAt});
      if(!ready)clears.delete(id);
    },
    hit(id,hit){
      if(id==='B'&&window.dartCameraCount===1)return false;
      if(board.botTurn||hit.turn!==turn()||(!testing&&(board.locked()||board.missingDarts||editingReview())))return false;
      clears.delete(id);
      update();
      if(!active.includes(id))return false;
      const reading={...hit,camera:id};
      if(window.FrogPrecision?.valid(reading.cloud)){
        const options=window.FrogPrecision.distribution(reading.cloud);
        reading.odds=(isFootball()?options:options.slice(0,3)).map(({label,share})=>({label,share}));
      }
      if(!testing)window.DartLearning?.prepare(reading);
      fusion.submit(reading,now());return true;
    },
    knock(id,event){
      if(id==='B'&&window.dartCameraCount===1)return false;
      if(event.turn!==turn())return false;
      if(testing){
        window.dispatchEvent(new CustomEvent('camera-trial',{detail:'Kamera '+id+' · Dart verschwunden'}));
        return true;
      }
      if(board.botTurn||knockout||board.locked()||board.missingDarts||editingReview()||fusion.waiting()||
        count()>=3)return false;
      const shotIds=board.matchCameraShots(id,event.shotIds.filter(shotId=>!resolvedFalls.has(shotId)),unbooked);
      if(!shotIds.length)return false;
      knockout={camera:id,shotIds};
      // A possible impact is an unresolved slot, not a blocking modal.
      // Let the player finish the remaining throws before deciding.
      unbooked.push({kind:'knockout',label:null,source:'Kamera '+id,
        meta:{origin:'camera',readings:[]},odds:[],confirmation:true});
      update();checkpoint();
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
      if(id==='B'&&window.dartCameraCount===1)return false;
      if(observedTurn!==turn())return;
      const firstRemoval=removed&&!clears.get(id)?.removed;
      clears.set(id,{turn:observedTurn,removed:removed||removedByHand.has(id),at:now()});
      if(firstRemoval&&unbooked.length)board.refreshPending();
      update();advance();
    }
  };
  try{
    const saved=JSON.parse(localStorage.getItem(pendingKey)||'null');
    if(saved&&Array.isArray(saved.queue)&&saved.queue.every(x=>x&&x.meta&&(x.kind==='missing'||Array.isArray(x.meta.readings))&&(x.confirmation||DartGame.parseHit(x.label)))&&saved.turn===DartGame.key(board.game)&&saved.last===board.actions.at(-1)?.id&&
      saved.length===board.actions.length&&JSON.stringify(saved.config)===JSON.stringify(board.game.config)&&
      !board.locked()&&saved.queue.length+board.game.hits.length<=3){
      unbooked.push(...saved.queue);
      knockout=saved.knockout;
      reviewRequested=!!saved.reviewRequested;
      // Migrate the previous version's independent knockout record.
      if(knockout&&!unbooked.some(q=>q.kind==='knockout')&&count()<3)
        unbooked.push({kind:'knockout',label:null,source:'Kamera '+knockout.camera,meta:{origin:'camera',readings:[]},odds:[],confirmation:true});
      if(knockout&&!unbooked.some(q=>q.kind==='knockout'))knockout=null;
      board.refreshPending();
    }
  }catch{}
  window.addEventListener('manual-advance',reset);
  window.addEventListener('score-render',event=>{
    if(event.detail==='undo')reset();
    if(event.detail==='change'&&board.game.winner===null)finished=false;
    if(event.detail==='change'&&board.locked()&&unbooked.length){
      unbooked.length=0;knockout=null;reviewRequested=false;
      checkpoint();
    }
  });
  setInterval(()=>{update();fusion.flush(now());advance();},80);
  })();
}


