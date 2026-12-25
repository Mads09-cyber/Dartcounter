'use strict';
const byId=id=>document.getElementById(id);
const readOnly=new URLSearchParams(location.search).get('score')==='1';
const storageKey='dartcounter-match-v3';
const defaultConfig={names:['Crazyfrog','Gast'],start:501,legs:3,format:'first',sets:1,doubleIn:false,doubleOut:true};
let config=defaultConfig, actions=[], game=DartGame.play(config,actions), selected=null, undoStack=[];
let revision=0, missingDarts=false;

function entryStatus(message){
  byId('entry-status').textContent=message;
}
function restore(raw){
  if(!raw) return;
  try {
    const saved=JSON.parse(raw);
    const restored=DartGame.play(saved.config,saved.actions);
    config=saved.config;actions=saved.actions;game=restored;
  } catch {
    entryStatus('Das gespeicherte Spiel konnte nicht geöffnet werden.');
  }
}
try {restore(localStorage.getItem(storageKey));} catch {}
window.addEventListener('storage',event=>{
  if(readOnly && event.key===storageKey){restore(event.newValue);render();}
});
function persist(){
  try {localStorage.setItem(storageKey,JSON.stringify({config,actions}));}
  catch {entryStatus('Dieses Gerät kann den Spielstand im Browser gerade nicht speichern.');}
}
function commit(updated,message='',kind='change'){
  try {
    const result=DartGame.play(config,updated);
    if(DartGame.key(game)!==DartGame.key(result)){
      byId('shot-target').value='';
      missingDarts=false;
    }
    undoStack.push(actions);
    actions=updated;game=result;revision++;
    entryStatus(message);
    persist();render();
    publish(kind);
    return true;
  } catch(error) {
    entryStatus(error.message);
    return false;
  }
}
function botTurn(){
  return Boolean(config.bot)&&game.player===config.names.length-1&&game.winner===null;
}
function locked(){
  return !!game.visitDone||game.hits.length===3 || game.bust || game.legWinner!==null || game.winner!==null;
}
function setMissingDarts(value){
  if(missingDarts===value)return;
  missingDarts=value;
  render();
}
function documentedTarget(){
  if(config.mode==='segment')return config.target;
  if(config.mode||botTurn())return undefined;
  const value=byId('shot-target').value;
  return value?DartGame.parseHit(value)?.label:undefined;
}
function actionMeta(){
  return {at:new Date().toISOString(),target:documentedTarget()};
}
function addBull(distance,source='manuell',position,detection={origin:'manual'},label='0'){
  if(readOnly||!game.bull||game.winner!==null||(botTurn()&&source!=='Bot'))return false;
  if(distance!==null&&(!Number.isFinite(distance)||distance<0||distance>170)){entryStatus('Abstand 0–170 mm oder Fehlwurf wählen.');return false;}
  const existing=game.hits[0];
  if(existing&&source!=='manuell')return false;
  const action={type:'bull',key:DartGame.key(game),label,distance,source,id:existing?.id||crypto.randomUUID(),position,detection,...actionMeta()};
  return commit(existing?actions.map(a=>a.id===existing.id?action:a):[...actions,action],'',existing?'change':'hit');
}
function add(label,source='manuell',position,detection={origin:'manual'}){
  if(game.bull){
    if(source==='manuell'){if(label==='0')return addBull(null);entryStatus('Beim Ausbullen bitte den Abstand in Millimetern eingeben.');return false;}
    const r=Array.isArray(position)&&position.every(Number.isFinite)?Math.hypot(...position):Infinity;
    return addBull(r<=170?r:null,source,position,detection,label);
  }
  if(botTurn()&&source!=='Bot')return false;
  const hit=DartGame.parseHit(label);
  if(!hit){entryStatus('Gültig sind z. B. T20, D16, 20, 25, Bull oder 0.');return false;}
  if(locked()){entryStatus('Beende die Aufnahme oder tippe auf einen Dart, um ihn zu korrigieren.');return false;}
  return commit([...actions,{type:'hit',key:DartGame.key(game),label:hit.label,source,id:crypto.randomUUID(),position,detection,...actionMeta()}], '', 'hit');
}
function matchCameraShots(camera,shotIds,queued){
  const key=DartGame.key(game);
  const detections=actions.filter(shot=>shot.type==='hit'&&shot.key===key).map(shot=>shot.detection);
  detections.push(...queued.map(item=>item.meta));
  return [...new Set(detections.flatMap(detection=>(detection?.readings||[])
    .filter(r=>r.camera===camera&&shotIds.includes(r.shotId)).map(r=>r.shotId)))];
}
function knockouts(camera,shotIds,queued,newField,automatic){
  if(locked())return false;
  const key=DartGame.key(game);
  const matched=new Set();
  const fallen=detection=>{
    for(const reading of detection?.readings||[]){
      if(reading.camera===camera&&shotIds.includes(reading.shotId)){
        matched.add(reading.shotId);
        return true;
      }
    }
    return false;
  };
  const decision=automatic?'automatic':'confirmed';
  const change=shot=>({...shot,label:'0',position:undefined,detection:{...shot.detection,
    previous:shot.label,reason:'Herausgeworfen',decision,modelLabel:undefined}});
  const updated=actions.map(shot=>shot.type==='hit'&&shot.key===key&&fallen(shot.detection)?change(shot):shot);
  for(const item of queued){
    const shot={type:'hit',key,label:item.label,source:item.source,id:crypto.randomUUID(),
      position:item.position,detection:item.meta,...actionMeta()};
    updated.push(fallen(shot.detection)?change(shot):shot);
  }
  if(matched.size!==shotIds.length)return false;
  const hit=DartGame.parseHit(newField);
  if(!hit||game.hits.length+queued.length>=3)return false;
  updated.push({type:'hit',key,label:hit.label,source:'Kamera '+camera,id:crypto.randomUUID(),
    detection:{origin:'camera',decision,reason:hit.label==='0'?'Abpraller':'Dart blieb stecken'},...actionMeta()});
  return commit(updated,'Herausgefallene Darts als 0 gewertet.','hit');
}
function advance(automatic=false){
  if(game.bull&&actions.at(-1)?.detection?.bullReview){byId('bull-feedback').textContent='Bitte zuerst den geschätzten Bull-Abstand bestätigen oder korrigieren.';return false;}
  if(!game.hits.length || game.winner!==null)return false;
  if(config.mode==='halfit'&&game.hits.length!==3){byId('manual-clear-feedback').textContent='Half It: Bitte alle drei Darts erfassen (Fehlwürfe als 0).';return false;}
  if(!commit([...actions,{type:'end',key:DartGame.key(game),at:new Date().toISOString()}],'','end'))return false;
  const editor=byId('input-sheet');
  // An existing dart is edited by ID. An unassigned entry must stay with its old visit.
  if(automatic&&editor?.open&&!selected){
    byId('hit').value='';
    editor.close();
  }
  return true;
}
function make(tag,content,className){
  const element=document.createElement(tag);
  if(content!==undefined)element.textContent=content;
  if(className)element.className=className;
  return element;
}
function selectHit(hit){
  selected=hit.id;
  if(document.body.dataset.view!=='match')window.dispatchEvent(new CustomEvent('app-route',{detail:'match'}));
  const field=byId('hit');
  field.value=hit.label==='Bull'?'Bull':hit.label;
  const details=autoAction(hit)?.detection;
  const estimates=details?.odds?.map(o=>o.label+' '+Math.round(o.share*100)+' %').join(' · ');
  entryStatus(awaitingReview(hit)?[details.reason,estimates?'Feldgewichte '+estimates:''].filter(Boolean).join(' · '):'');
  renderEntry();
  window.openEntry?.();
}
function renderEntry(){
  const target=actions.find(action=>action.id===selected);
  const hub=window.DuoDarts;
  const reviewing=hub?.reviewReady&&(hub.pending||hub.knockPending);
  byId('hit-label').textContent=target?'Dart korrigieren · '+target.label:reviewing?
    'Dart '+(hub.pending?.index||hub.knockPending?.index)+' · Feld wählen':'Dart eingeben';
  byId('submit-hit').hidden=!target;
  byId('submit-hit').textContent='Treffer bestätigen';
  byId('miss').disabled=!target&&(locked()||botTurn()||Boolean(hub?.hasUnresolved&&!hub.reviewReady));
  byId('cancel-edit').hidden=!target;
  const suggestion=target&&awaitingReview(target)&&target.detection.modelLabel;
  const button=byId('accept-model-tip');
  button.hidden=!suggestion;
  button.textContent=suggestion?'KI-Vorschlag '+suggestion+' übernehmen':'KI-Vorschlag übernehmen';
}
function reviewEntry(){
  if(!window.DuoDarts?.reviewReady)return;
  selected=null;byId('hit').value='';entryStatus('');renderEntry();window.openEntry?.();
}
function updateVisitMessage(){
  const training=config.mode==='segment',football=config.mode==='football',clock=config.mode==='clock',cricket=config.mode==='cricket';
  let message=config.names[game.player]+' · Dart '+(game.hits.length+1)+' von 3';
  if(game.bull){
    const shot=game.hits[0];
    byId('game-status').textContent=(game.bull.reason==='start'?'Ausbullen um den Anwurf':'Ausbullen um das Leg')+' · '+config.names[game.player]+(shot?' · Darts entfernen':' · ein Dart');
    byId('game-status').hidden=false;byId('missing-visit').hidden=true;return;
  }
  if(game.winner!==null) message=training?'Training abgeschlossen.':config.mode==='halfit'?DartGame.winnerLabel(game)+'.':config.names[game.winner]+' gewinnt das Match.';
  else if(botTurn())message=config.names[game.player]+' wirft';
  else if(game.visitDone&&game.legWinner===null)message=(game.bust?'Überworfen':game.legDarts?'Dartlimit erreicht':'Finish')+' · Darts entfernen';
  else if(game.legWinner!==null) message=config.names[game.legWinner]+(game.setWinner!==null?' gewinnt den Satz.':' gewinnt das Leg.')+' Darts herausziehen oder weiter.';
  else if(game.bust) message='Bust · Aufnahme zählt 0. Darts herausziehen oder weiter.';
  else if(game.hits.length===3)message=config.mode==='halfit'?(game.live?.halved?'Punkte halbiert · '+game.rest[game.player]:'+'+game.live.points+' Punkte')+' · Darts entfernen':'Darts entfernen';
  else if(config.mode==='halfit')message+=' · Ziel '+DartGame.halfItTargetLabel(game.halfTarget);
  else if(clock)message+=' · Ziel '+(game.rest[game.player]===21?'Bull oder 25':game.rest[game.player]);
  else if(cricket)message+=' · Drei Markierungen schließen ein Feld';
  else if(!training && !football && game.entered[game.player]){
    let route=[];
    route=DartGame.availableCheckout(game);
    if(route.length) message+=' · Checkout '+route.join(' → ');
  }
  byId('game-status').textContent=message;
  if(football&&game.winner===null&&game.hits.length<3)
    byId('game-status').textContent=game.ball?.player!==game.player?'Ball holen · 25 oder 50':game.ball.color==='red'?'Rotes Doppel treffen':'Grünes Doppel treffen';
  const needsEntry=missingDarts&&!locked();
  byId('missing-visit').hidden=!needsEntry;
  byId('game-status').hidden=needsEntry;
  if(needsEntry)byId('missing-count').textContent=game.hits.length+' von 3 Darts erfasst';
}
function renderQueuedVisit(hub){
  const queued=hub?.queued||[];
  if(game.bull){
    const shot=game.hits[0];byId('visit-label').textContent='Ausbullen · '+config.names[game.player];
    byId('darts').replaceChildren(make('span',shot?(shot.distance===null?'Fehlwurf':shot.distance.toFixed(1)+' mm'):'–','dart'));
    byId('visit-unit').textContent='Abstand';byId('visit-total').textContent=shot?.distance!=null?shot.distance.toFixed(1)+' mm':'–';
    byId('review-status').hidden=true;updateVisitMessage();return;
  }
  if(!queued.length){
    updateVisitMessage();
    const shown=game.live;
    byId('review-status').hidden=(Boolean(game.live)&&!locked()&&!missingDarts)||!shown?.hits?.some(awaitingReview);
  }
  // A checkpoint is also called for a queued throw, without a score-render.
  // Refresh only the visit chips; scores/averages remain confirmed values.
  const shown=game.live;
  const hits=queued.length?game.hits:shown?.hits||[];
  byId('visit-label').textContent=(config.mode==='halfit'?'Runde '+(game.halfRound+1)+' · ':'Aufnahme · ')+config.names[game.player];
  byId('darts').replaceChildren(...Array.from({length:3},(_,i)=>{
    if(hits[i])return chip(hits[i],true);
    const q=queued[i-hits.length];
    if(!q)return make('span','–','dart empty');
    const el=make(q.uncertain?'button':'span',undefined,'dart queued'+(q.uncertain?' needs-review':q.yellow?' auto-yellow':''));
    const label=q.label==='?'?'?':/^\d+$/.test(q.label)&&+q.label>0&&+q.label<=20?'S'+q.label:q.label;
    el.append(make('b',label));
    if(q.uncertain){
      el.type='button';
      el.disabled=!hub.reviewReady||i!==hits.length;
      el.setAttribute('aria-label','Dart '+(i+1)+' · unbekannt'+(el.disabled?', nach der Aufnahme prüfen':', Feld wählen'));
      el.title=el.disabled?'Nach der Aufnahme prüfen':'Feld wählen';
      if(!el.disabled)el.onclick=()=>{
        // A possible fallen dart has its own end-of-visit options.
        if(hub.knockPending){byId('knockout').scrollIntoView?.({block:'nearest'});return;}
        reviewEntry();
      };
    }else el.setAttribute('aria-label','Dart '+(i+1)+' · '+label+' vorgemerkt');
    return el;
  }));
  byId('visit-total').textContent=queued.length?'?':shown?.halved?'−'+shown.penalty:shown?.points||0;
  if(queued.length){
    const count=Math.min(3,hits.length+queued.length);
    byId('game-status').textContent=hub.reviewReady?'Aufnahme prüfen · '+count+' von 3 Darts':
      config.names[game.player]+' · Dart '+(count+1)+' von 3'+(config.mode==='halfit'?' · Ziel '+DartGame.halfItTargetLabel(game.halfTarget):'');
    byId('game-status').hidden=false;
    byId('review-status').hidden=true;
  }
}
function refreshPending(){
  const hub=window.DuoDarts,pending=hub?.pending,knock=hub?.knockPending;
  const reviewing=Boolean(hub?.reviewReady);
  const hasQueue=Boolean(hub?.hasUnresolved);
  byId('knockout').hidden=!reviewing||!knock;
  const panel=byId('pending-dart');
  panel.hidden=!reviewing||!pending;
  const blocked=botTurn()||Boolean(hub?.testing);
  byId('next').disabled=blocked||(!hasQueue&&!game.hits.length)||(game.winner!==null&&!cameraFinish());
  byId('next').textContent=game.bull?'Dart entfernt · weiter':hasQueue?(reviewing?'Aufnahme prüfen':'Aufnahme beenden'):cameraFinish()?'Ergebnis ansehen':game.legWinner!==null?'Nächstes Leg':'Aufnahme beenden';
  byId('manual-clear').disabled=readOnly||blocked;
  byId('all-thrown').disabled=blocked||Boolean(game.bull)||locked()||reviewing;
  byId('miss').disabled=blocked||(!selected&&(locked()||(hasQueue&&!reviewing)));
  byId('finish-training').disabled=blocked||hasQueue;
  // Do not open a second review UI for missing throws while resolving the queue.
  byId('missing-visit').hidden=hasQueue||!missingDarts||locked();
  renderQueuedVisit(hub);
  if(knock&&reviewing)byId('knockout-title').textContent='Dart '+knock.index+' · möglicher herausgefallener Dart';
  else byId('knockout-feedback').textContent='';
  if(!reviewing||!pending){
    byId('pending-options').replaceChildren();
    byId('pending-feedback').textContent='';
    return;
  }
  byId('pending-title').textContent='Dart '+pending.index+' prüfen · '+(pending.missing?'Treffer fehlt':pending.label==='0'?'Möglicher Fehlwurf':'Feld unklar');
  const options=(Array.isArray(pending.odds)?pending.odds:[]).filter(o=>o&&o.share>=.01&&DartGame.parseHit(o.label));
  if(pending.personal)options.sort((a,b)=>Number(b.label===pending.personal)-Number(a.label===pending.personal));
  const estimate=byId('pending-estimate');
  estimate.hidden=!options.length;
  estimate.textContent='Erkannte Feldvorschläge · bitte prüfen';
  const choices=options.length?options:pending.label?[{label:pending.label}]:[];
  byId('pending-options').replaceChildren(...choices.map(({label,share})=>{
    const btn=make('button',(label===pending.personal?'Persönlich · ':'')+label+
      (Number.isFinite(share)?' · ca. '+Math.round(share*100)+' %':' übernehmen'));
    btn.type='button';btn.onclick=()=>resolvePending(label);return btn;
  }));
}
function resolvePending(label){
  if(window.DuoDarts?.resolve(label)){
    byId('pending-feedback').textContent='';
  }else if(window.DuoDarts?.pending){
    byId('pending-feedback').textContent='Bitte das richtige Feld nach der Aufnahme auswählen.';
  }
}
function autoAction(hit){return actions.find(action=>action.id===hit.id&&action.detection?.origin==='camera');}
function awaitingReview(hit){const d=autoAction(hit)?.detection;return Boolean(d?.reason&&d.decision==='automatic');}
function cameraFinish(){return game.winner!==null&&game.hits.some(autoAction);}
function chip(hit,current=false){
  const canEdit=!current||locked()||missingDarts;
  const review=canEdit&&awaitingReview(hit);
  const defer=!canEdit&&Boolean(autoAction(hit));
  const label=hit.event?hit.label+' · '+hit.event:hit.label;
  const yellow=autoAction(hit)?.detection?.autoYellow&&awaitingReview(hit);
  const style=yellow?'dart auto-yellow':review?'dart needs-review':'dart';
  if(readOnly)return make('span',label,style);
  const button=make('button',label,style);
  button.replaceChildren(make('b',/^\d+$/.test(hit.label)&&+hit.label>0&&+hit.label<=20?'S'+hit.label:hit.label),make('small',hit.event||DartGame.parseHit(hit.label)?.points||0));
  button.type='button';
  button.setAttribute('aria-label',hit.label+(yellow?', automatisch gebucht':review?', bitte prüfen':'')+' · korrigieren');
  button.title=defer?'Nach der Aufnahme korrigierbar':review?autoAction(hit).detection.reason:(hit.source||'Treffer');
  button.disabled=defer;
  if(!defer)button.onclick=()=>selectHit(hit);
  return button;
}
const number=value=>value.toFixed(2).replace('.',',');
function render(){
  const bull=game.bull;
  byId('bull-panel').hidden=!bull;
  if(bull){
    byId('bull-title').textContent=(bull.reason==='start'?'Anwurf':'Leg-Entscheidung')+' · Runde '+bull.round;
    byId('bull-results').replaceChildren(...bull.players.map(p=>{
      const shot=bull.results.find(r=>r.player===p)||(p===game.player?game.hits[0]:null);
      return make('p',config.names[p]+': '+(shot?shot.distance===null?'Fehlwurf':shot.distance.toFixed(1)+' mm':p===game.player?'wirft':'wartet'));
    }));
    byId('bull-distance').disabled=readOnly||botTurn();byId('bull-save').disabled=readOnly||botTurn();byId('bull-miss').disabled=readOnly||botTurn();
    byId('bull-feedback').textContent=actions.at(-1)?.detection?.bullReview?'Kameraabstand geschätzt – bitte bestätigen oder korrigieren.':'';
    byId('bull-save').textContent=game.hits.length?'Abstand korrigieren':'Abstand übernehmen';
    byId('bull-distance').value=game.hits[0]?.distance??'';
  }
  const oldRest=Array.from(byId('players').children||[],card=>card.dataset.rest);
  const oldPlayer=byId('players').dataset.active;
  byId('players').dataset.active=String(game.player);
  const stats=DartGame.statistics(game);
  const practice=DartGame.practiceNames?.[config.mode];
  const clock=config.mode==='clock',cricket=config.mode==='cricket',finish=config.mode==='finish',halfit=config.mode==='halfit';
  const training=config.mode==='segment',football=config.mode==='football';
  document.body.classList.toggle('training-match',training||football||halfit);
  const legFormat=config.format==='best' && config.names.length<=2?'Best of '+(config.legs*2-1)+' Legs':'First to '+config.legs+' Legs';
  const title=[config.start,config.doubleIn?'Double In':null,config.doubleOut?'Double Out':'Straight Out',
    config.sets===1?legFormat:legFormat+' pro Satz · First to '+config.sets+' Sätze'].filter(Boolean).join(' · ');
  byId('match').textContent=practice?practice+(finish?' · '+config.start+' Rest · Double Out':halfit?' · Runde '+(game.halfRound+1)+' / 9':''):football?'Fußball-Darts · First to '+config.goals:training?'Segmenttraining':title+'  |  Leg '+(game.leg+1)+(config.sets>1?' · Satz '+(game.set+1):'');
  byId('players').replaceChildren(...config.names.map((name,i)=>{
    const active=i===game.player && game.winner===null;
    const card=make('article',undefined,active?'player active':'player');
    const mainValue=clock?(game.rest[i]===22?'✓':game.rest[i]===21?'Bull':game.rest[i]):training?config.target:game.rest[i];
    card.dataset.rest=String(game.rest[i]);
    if(readOnly){
      card.append(make('h2',name),make('strong',mainValue),make('span',football?'Tore':halfit?'Punkte · '+game.halfRounds[i]+' / 9 Runden':training?game.rest[i]+' / '+stats[i].darts:'Average '+number(stats[i].average),'meta'));
      if(active){
        card.setAttribute('aria-current','true');
        if(halfit)card.append(make('span','Ziel · '+DartGame.halfItTargetLabel(game.halfTarget),'halfit-focus-target'));
      }
      return card;
    }
    const heading=make('div',undefined,'player-head');
    const mascot=/^(crazyfrog|luuk)$/i.test(name);
    const avatar=make(mascot?'img':'span',mascot?undefined:name.slice(0,2).toUpperCase(),'avatar');
    if(mascot){avatar.src='frog-mark.png';avatar.alt='';}
    else avatar.setAttribute('aria-hidden','true');
    const identity=make('div',undefined,'player-id');
    identity.append(make('h2',name));
    if(active){identity.append(make('span','▸','active-label'));card.setAttribute('aria-current','true')}
    if(football&&game.ball?.player===i)identity.append(make('span',game.ball.color==='red'?'● Roter Ball':'● Grüner Ball','ball-label '+game.ball.color));
    heading.append(avatar,identity);
    const rest=make('strong',mainValue,oldRest[i]!==undefined&&oldRest[i]!==String(game.rest[i])?'score-pop':'');
    const statsRow=make('div',undefined,'player-metrics');
    const metrics=clock?[['Erledigt',(game.rest[i]-1)+' / 21'],['Darts',stats[i].darts]]:
      cricket?[['Geschlossen',game.marks[i].filter(n=>n===3).length+' / 7'],['Darts',stats[i].darts]]:
      finish?[['Finishes',game.finishes+' / 3'],['Versuch',game.turn+1]]:
      halfit?[['Runden',game.halfRounds[i]+' / 9'],['Halbiert',game.halfLosses[i]],['Darts',stats[i].darts]]:
      football?[['Tore zum Sieg',config.goals],['Balleroberungen',game.recoveries[i]]]:training?[['Treffer / Versuche',game.rest[i]+' / '+stats[i].darts],['Trefferquote',stats[i].darts?number(100*game.rest[i]/stats[i].darts)+' %':'–']]:[['Ø 3 Darts',stats[i].darts?number(stats[i].average):'–'],['Letzte',game.rows.filter(r=>r.player===i).at(-1)?.points??'–'],['Darts',stats[i].darts]];
    if(!practice&&!training&&!football)heading.append(make('small',game.legs[i]+' Legs · '+game.sets[i]+' Sets'));
    if(!practice&&!training&&!football&&metrics.length===3){
      metrics.splice(1,0,['First 9',stats[i].firstDarts?number(stats[i].firstNine):'–']);
      statsRow.classList.add('x-metrics');
    }
    for(const [name,value] of metrics){
      const metric=make('div');
      metric.append(make('span',name),make('b',value));
      statsRow.append(metric);
    }
    if(active && oldPlayer!==undefined && oldPlayer!==String(game.player))card.classList.add('new-turn');
    if(halfit&&active)heading.append(make('span','Ziel · '+DartGame.halfItTargetLabel(game.halfTarget),'halfit-focus-target'));
    card.append(heading,rest,statsRow);
    return card;
  }));
  if(readOnly)return;
  byId('arena-title').textContent=practice|| (football?'Fußball-Darts':training?'Segmenttraining':'Live-Match');
  const previousVisit=game.rows.at(-1);
  const shown=game.live;
  byId('visit-label').textContent=(game.live?'Aufnahme · ':shown?'Letzte Aufnahme · ':'Aufnahme')+(shown?config.names[shown.player]:'');
  const shownHits=shown?.hits||[];
  const current=Boolean(game.live);
  byId('review-status').hidden=(current&&!locked()&&!missingDarts)||!shownHits.some(awaitingReview);
  // Visit chips (including unconfirmed camera slots) are rendered by refreshPending.
  const previousNeedsReview=Boolean(previousVisit?.hits.some(awaitingReview));
  byId('previous-review').hidden=!previousNeedsReview;
  byId('previous-darts').replaceChildren(...(previousNeedsReview?previousVisit.hits.map(hit=>chip(hit)):[]));
  byId('visit-total').textContent=shown?.halved?'−'+shown.penalty:shown?.points||0;
  byId('visit-unit').textContent=bull?'Abstand':clock?'Ziele':football?'Tore':training?'Zieltreffer':'Punkte';
  updateVisitMessage();
  byId('manual-clear-feedback').textContent='';
  const marks=byId('cricket-marks');
  marks.hidden=!cricket;
  if(cricket){
    const table=make('table'),head=make('tr');
    head.append(make('th','Ziel'),...config.names.map(n=>make('th',n)));
    table.append(head);
    DartGame.targets.forEach((value,i)=>{
      const row=make('tr');
      row.append(make('th',value),...game.marks.map(m=>make('td',['–','／','×','⊗'][m[i]])));
      table.append(row);
    });
    marks.replaceChildren(table);
  }
  const halfPanel=byId('halfit-rounds');
  if(halfPanel){
    halfPanel.hidden=!halfit;
    if(halfit){
      const head=make('div',undefined,'halfit-heading');
      head.append(make('span','Ziel · Runde '+(game.halfRound+1)+' / 9'),make('strong',DartGame.halfItTargetLabel(game.halfTarget)));
      const table=make('table'),header=make('tr');
      header.append(make('th','Runde'),...config.names.map(n=>make('th',n)));
      table.append(header);
      const visits=[...game.rows,...(game.live?[game.live]:[])];
      DartGame.halfItTargets.forEach((target,i)=>{
        const row=make('tr',undefined,i===game.halfRound?'current':'');
        row.append(make('th',(i+1)+' · '+(target==='D'?'Doppel':target==='T'?'Triple':target)));
        config.names.forEach((_,player)=>{
          const visit=visits.find(v=>v.round===i&&v.player===player);
          const cell=make('td',visit?visit.halved?'½ · '+visit.ending:visit.completed?'+'+visit.points:visit.points+'…':'–',
            visit?.halved?'halved':visit?.completed?'scored':'');
          if(visit)cell.title='Punktestand '+visit.start+' → '+visit.ending;
          row.append(cell);
        });
        table.append(row);
      });
      halfPanel.replaceChildren(head,table);
    }
  }
  byId('stats-panel').hidden=Boolean(practice||training||football);
  byId('training-rematch').textContent=football||halfit?'Revanche':'Erneut trainieren';
  byId('training-rematch').hidden=(!practice&&!training&&!football)||game.winner===null;
  const ball=byId('ball-status');
  ball.hidden=!football;
  ball.textContent=game.ball?'Ballbesitz · '+config.names[game.ball.player]+(game.ball.color==='red'?' · Rot':' · Grün'):'Ball frei';
  byId('training-board-wrap').hidden=!training&&!football&&!halfit;
  if(training||football||halfit)drawTrainingBoard(football);

  byId('stats').replaceChildren();
  const head=make('thead');
  const headings=make('tr');
  headings.append(...['Statistik',...config.names].map(value=>make('th',value)));
  head.append(headings);
  const body=make('tbody');
  const metrics=[
    ['3-Dart-Average',s=>number(s.average)],['First 9',s=>number(s.firstNine)],
    ['Geworfene Darts',s=>s.darts],['Punkte gesamt',s=>s.points],
    ['Höchste Aufnahme',s=>s.high],['Höchstes Checkout',s=>s.bestOut||'–'],
    ['Checkoutquote pro Aufnahme',s=>s.chances?number(100*s.finishes/s.chances)+' % ('+s.finishes+'/'+s.chances+')':'–'],
    ['60+',s=>s.over60],['100+',s=>s.over100],['140+',s=>s.over140],['180er',s=>s.max],
    ['Busts',s=>s.busts],['Legs gewonnen',(_,i)=>game.totalLegs[i]],
    ['Sätze gewonnen',(_,i)=>game.sets[i]]
  ];
  for(const [label,value] of metrics){
    const row=make('tr'), heading=make('th',label);
    heading.scope='row';
    row.append(heading,...stats.map((s,i)=>make('td',value(s,i))));
    body.append(row);
  }
  byId('stats').append(head,body);
  const history=game.rows.slice(-12).reverse().map(visit=>{
    const row=make('div',undefined,'history-row');
    row.append(make('span',training?'Aufnahme':halfit?'Runde '+(visit.round+1)+' · '+config.names[visit.player]:'Leg '+(visit.leg+1)+' · '+config.names[visit.player]),...visit.hits.map(hit=>chip(hit)),make('strong',visit.halved?'½ → '+visit.ending:visit.bust?'Bust':visit.points));
    return row;
  });
  byId('history').replaceChildren(...(history.length?history:[make('p','Noch keine abgeschlossene Aufnahme.')]));
  byId('miss').disabled=locked();
  byId('undo').disabled=!undoStack.length&&!actions.length;
  byId('next').disabled=!game.hits.length||(game.winner!==null&&!cameraFinish());
  byId('all-thrown').disabled=locked();
  byId('shot-target-label').hidden=Boolean(bull||practice||training||football);
  byId('finish-training').hidden=!training||game.winner!==null||!actions.length;
  byId('view-result-stats').hidden=game.winner===null;

  byId('next').textContent=cameraFinish()?'Ergebnis ansehen':game.legWinner!==null?'Nächstes Leg':'Aufnahme beenden';
  renderEntry();
  refreshPending();
}

byId('pending-pick').onclick=reviewEntry;
byId('discard-pending').onclick=()=>resolvePending(null);
function resolveKnockout(label){
  if(!window.DuoDarts?.resolveKnockout(label))
    byId('knockout-feedback').textContent='Bitte das neue Feld auswählen oder Herausziehen bestätigen.';
}
byId('knockout-fell').onclick=()=>resolveKnockout('0');
byId('knockout-removed').onclick=()=>resolveKnockout(null);
byId('knockout-pick').onclick=reviewEntry;
byId('manual').onsubmit=event=>{
  event.preventDefault();submitDart(byId('hit').value);
};
function submitDart(value){
  const field=byId('hit'), hit=DartGame.parseHit(value);
  if(!hit){entryStatus('Gültig sind z. B. T20, D16, 20, 25, Bull oder 0.');return;}
  if(selected){
    const corrected=actions.map(action=>{
      if(action.id!==selected)return action;
      if(action.label===hit.label)return action.detection?.origin==='camera'?{...action,detection:{...action.detection,decision:'confirmed'}}:action;
      return {...action,label:hit.label,source:'korrigiert',position:undefined,detection:{...action.detection,origin:action.detection?.origin||'legacy',decision:'corrected',previous:action.label}};
    });
    if(!commit(corrected,'Treffer korrigiert. Punkte und Statistiken wurden neu berechnet.'))return;
    window.DartLearning?.record(corrected.find(a=>a.id===selected));
    selected=null;
  }else if(window.DuoDarts?.hasUnresolved){
    const hub=window.DuoDarts;
    if(!hub.reviewReady){entryStatus('Treffer werden nach der Aufnahme geprüft.');return;}
    if(hub.knockPending){if(!hub.resolveKnockout(hit.label))return;}
    else if(!hub.resolve(hit.label))return;
  }else if(!add(hit.label))return;
  field.value='';
  byId('input-sheet')?.close();renderEntry();
};
byId('cancel-edit').onclick=()=>{selected=null;byId('hit').value='';renderEntry();entryStatus('');};
byId('accept-model-tip').onclick=()=>{
  const target=actions.find(action=>action.id===selected);
  if(!target||!awaitingReview(target)||!target.detection.modelLabel)return;
  byId('hit').value=target.detection.modelLabel;
  submitDart(byId('hit').value);
};
byId('miss').onclick=()=>add('0');
byId('bull-save').onclick=()=>{
  const input=byId('bull-distance');
  if(input.value.trim()===''||!Number.isFinite(Number(input.value))||Number(input.value)<0||Number(input.value)>170){entryStatus('Bitte einen Abstand zwischen 0 und 170 mm eingeben.');return;}
  if(addBull(Number(input.value)))byId('bull-feedback').textContent='Abstand übernommen.';
};
byId('bull-miss').onclick=()=>addBull(null);
byId('missing-hit').onclick=()=>{
  if(!missingDarts||locked())return;
  selected=null;
  byId('hit').value='';
  entryStatus('');
  renderEntry();
  window.openEntry?.();
};
byId('missing-miss').onclick=()=>{
  if(missingDarts&&!locked())add('0');
};
byId('undo').onclick=()=>{
  const before=actions;
  const updated=undoStack.pop() || actions.slice(0,-1);
  try{
    game=DartGame.play(config,updated);
    actions=updated;selected=null;missingDarts=false;byId('hit').value='';revision++;
    entryStatus('Letzten Schritt rückgängig gemacht.');
    persist();render();publish('undo');
    if(window.DartLearning)window.dispatchEvent(new CustomEvent('learning-undo',{detail:{before,after:actions}}));
  } catch(error) {entryStatus(error.message);}
};
byId('manual-clear').onclick=()=>{
  if(window.DuoDarts?.confirmClear()){
    byId('manual-clear-feedback').textContent='Freie Scheibe bestätigt.';
  }else byId('manual-clear-feedback').textContent='Bitte zuerst den offenen Treffer prüfen oder kurz auf die Kamera warten.';
};
byId('next').onclick=()=>{
  if(window.DuoDarts?.hasUnresolved){
    if(window.DuoDarts.beginReview()) {
      if(window.DuoDarts.pending)reviewEntry();
      else byId('knockout').scrollIntoView?.({block:'nearest'});
    }
    return;
  }
  if(cameraFinish()){
    window.dispatchEvent(new Event('camera-match-cleared'));
    return;
  }
  if(advance())window.dispatchEvent(new Event('manual-advance'));
};
byId('all-thrown').onclick=()=>{
  if(locked())return;
  if(window.DuoDarts?.beginReview(true)){
    if(window.DuoDarts.pending)reviewEntry();
    else byId('knockout').scrollIntoView?.({block:'nearest'});
  }else byId('manual-clear-feedback').textContent='Bitte kurz auf die Kamera warten und dann erneut prüfen.';
};
function focusResult(){
  window.CrazyStats?.focusSession(actions.find(action=>action.type==='hit')?.id);
}
byId('view-result-stats').onclick=focusResult;
byId('finish-training').onclick=()=>{
  if(config.mode!=='segment'||game.winner!==null||!actions.length)return;
  if(commit([...actions,{type:'finish',key:DartGame.key(game),at:new Date().toISOString()}],'','end')){
    focusResult();
    window.dispatchEvent(new CustomEvent('app-route',{detail:'stats'}));
  }
};
byId('start-training').onclick=()=>{
  const target=DartGame.parseHit(byId('training-target').value)?.label;
  const name=byId('training-player').value.trim().slice(0,30);
  if(!name||!target||target==='0'){byId('training-status').textContent='Spieler und Zielfeld angeben.';return;}
  byId('training-status').textContent='';
  startPractice({...defaultConfig,names:[name],mode:'segment',target});
};
function repeatPractice(nextConfig){
  startPractice(nextConfig);
}
function startPractice(nextConfig){startFresh(nextConfig);}
byId('training-rematch').onclick=()=>startPractice(config);
for(const [id,panel,other] of [['choose-football','football-config','segment-config'],['choose-segment','segment-config','football-config']]){
  byId(id).onclick=()=>{
    byId(panel).hidden=false;byId(other).hidden=true;
    byId(panel).querySelector('input, textarea').focus();
  };
}
for(const btn of document.querySelectorAll('[data-goals]'))
  btn.onclick=()=>{byId('football-goals').value=btn.dataset.goals;};
byId('football-use-players').onclick=()=>{
  const names=config.names;
  if(names.length>=2)byId('football-names').value=names.join('\n');
  else byId('football-status').textContent='Im aktuellen Spiel ist nur ein Spieler eingetragen.';
};
byId('football-config').onsubmit=event=>{
  event.preventDefault();
  const names=byId('football-names').value.split('\n').map(name=>name.trim().slice(0,30)).filter(Boolean);
  const goals=Number(byId('football-goals').value);
  if(names.length<2||names.length>4||new Set(names.map(name=>name.toLowerCase())).size!==names.length||!Number.isSafeInteger(goals)||goals<1){
    byId('football-status').textContent='Gib zwei bis vier unterschiedliche Namen und eine positive ganze Torzahl ein.';return;
  }
  byId('football-status').textContent='';
  startPractice({...defaultConfig,names,mode:'football',goals});
};
function renderFormat(){
  const best=byId('format').value==='best';
  byId('legs-label').textContent=best?'Maximale Legs (ungerade)':'Legs zum Satzgewinn';
  const field=byId('legs');
  field.step=best?'2':'1';
  field.max=best?'49':'25';
}
byId('format').onchange=()=>{
  const count=Number(byId('legs').value);
  if(count>0)byId('legs').value=byId('format').value==='best'?2*count-1:Math.ceil(count/2);
  renderFormat();
};
byId('drill-form').onsubmit=event=>{
  event.preventDefault();
  const mode=byId('drill').value;
  const names=byId('drill-names').value.split('\n').map(n=>n.trim().slice(0,30)).filter(Boolean);
  const start=Number(byId('drill-start').value);
  const notice=byId('drill-status');
  const validCount=mode==='finish'?names.length===1:mode==='cricket'?names.length>=2:names.length>=1;
  if(!validCount||names.length>4||new Set(mode==='halfit'?names.map(n=>n.toLowerCase()):names).size!==names.length){
    notice.textContent=mode==='finish'?'Einen Namen angeben.':'Bitte unterschiedliche Namen angeben. Cricket braucht 2–4 Spieler.';
    return;
  }
  if(mode==='finish'&&!DartGame.checkout(start,3,true).length){
    notice.textContent='Dieses Finish ist mit drei Darts unerreichbar.';
    return;
  }
  notice.textContent='';
  repeatPractice({...defaultConfig,mode,start:mode==='halfit'?40:start,names,legs:1});
};
byId('drill').onchange=()=>{
  const finish=byId('drill').value==='finish';
  byId('drill-start').disabled=!finish;
  byId('drill-points').hidden=!finish;
  const half=byId('drill').value==='halfit';
  byId('drill-start-button').textContent=half?'Spiel starten':'Training starten';
  byId('drill-rules').textContent=half?'40 Startpunkte · 9 Runden mit je 3 Darts: 15, 16, Doppel (D1–D20), 17, 18, Triple (T1–T20), 19, 20, Bull (25/50). Nur passende Treffer zählen mit ihrem Feldwert. Bei 0 passenden Treffern wird der Punktestand halbiert (aufgerundet). Die meisten Punkte gewinnen. Bei Gleichstand teilen sich die Besten den Sieg.':finish?'Drei erfolgreiche Finishes. Pro Versuch hast du drei Darts.':
    byId('drill').value==='clock'?'Triff 1 bis 20 der Reihe nach, danach 25 oder Bull. Jeder Ring zählt einmal.':
    'Schließe 15 bis 20 und Bull mit je drei Markierungen. Weitere Treffer punkten, solange das Feld bei anderen offen ist. Wer alles schließt und die meisten Punkte hat, gewinnt. Gleichstand reicht.';
};
function settings(){
  byId('bot').value=String(config.bot||0);
  byId('start').value=config.mode?501:config.start;
  byId('names').value=(config.bot?config.names.slice(0,-1):config.names).join('\n');
  byId('format').value=config.format||'first';
  byId('legs').value=config.format==='best'?config.legs*2-1:config.legs;
  renderFormat();
  byId('sets').value=config.sets;
  byId('in-rule').value=config.doubleIn?'double':'straight';
  byId('out-rule').value=config.doubleOut?'double':'straight';
  byId('bull-start').checked=!!config.bullStart;
  byId('bull-limit-enabled').checked=!!config.bullLimitEnabled;
  byId('bull-limit').value=config.bullLimit||45;
}
byId('settings').onsubmit=event=>{
  event.preventDefault();
  startConfiguredMatch();
};
function startConfiguredMatch(){
  const names=byId('names').value.split('\n').map(name=>name.trim().slice(0,30)).filter(Boolean);
  const setupStatus=byId('settings-status');
  const bot=Number(byId('bot').value)||0;
  if(bot){
    if(!names.length||names.length>3){setupStatus.textContent='Für ein Match mit Bot 1–3 Namen eintragen.';return;}
    names.push(['','Bot · Einstieg','Bot · Liga','Bot · Profi'][bot]);
  }
  setupStatus.textContent='';
  if(names.length<1 || names.length>4){setupStatus.textContent='Gib einen bis vier Spielernamen ein, jeweils in einer Zeile.';return;}
  if(names.length>2 && byId('format').value==='best'){
    setupStatus.textContent='Bei mehr als zwei Spielern „First to“ wählen.';
    byId('format').focus();
    return;
  }
  const format=byId('format').value, count=Number(byId('legs').value);
  const bullLimit=Number(byId('bull-limit').value)||45;
  if(byId('bull-limit-enabled').checked&&(!Number.isInteger(bullLimit)||bullLimit<3||bullLimit>300)){
    setupStatus.textContent='Dartlimit zwischen 3 und 300 wählen.';return;
  }
  const nextConfig={names,bot,bullStart:names.length>1&&!!byId('bull-start').checked,bullLimitEnabled:names.length>1&&!!byId('bull-limit-enabled').checked,bullLimit,start:Number(byId('start').value),format,legs:format==='best'?(count+1)/2:count,sets:Number(byId('sets').value),
    doubleIn:byId('in-rule').value==='double',doubleOut:byId('out-rule').value==='double'};
  startFresh(nextConfig);
}
function startFresh(nextConfig){
  const nextGame=DartGame.play(nextConfig,[]);
  config=nextConfig;game=nextGame;actions=[];undoStack=[];
  selected=null;missingDarts=false;revision++;
  const editor=byId('input-sheet');
  if(editor?.open)editor.close();
  byId('hit').value='';byId('shot-target').value='';
  for(const id of ['pending-feedback','knockout-feedback','entry-status','manual-clear-feedback','training-status','settings-status']){
    byId(id).textContent='';
  }
  byId('visit-flash').hidden=true;
  // Invalidate queued readings before the first render, even for an identical setup.
  const hub=window.DuoDarts;
  if(hub?.testing)hub.test(false);
  else hub?.reset();
  persist();
  render();
  publish('start');
  window.dispatchEvent(new CustomEvent('app-route',{detail:'match'}));
}
function publish(kind){
  window.dispatchEvent(new CustomEvent('score-render',{detail:kind}));
}
if(readOnly){document.body.classList.add('read-only');document.title='CRAZYFROG DARTS · Live-Score';}
window.Scoreboard={get botTurn(){return botTurn();},get game(){return game;},get actions(){return actions;},get revision(){return revision;},
  get missingDarts(){return missingDarts;},setMissingDarts,locked,add,addBull,knockouts,matchCameraShots,advance,repeatPractice,refreshPending};
settings();render();



