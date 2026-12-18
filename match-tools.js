'use strict';
if(!readOnly&&!document.body.classList.contains('sender-mode'))(()=>{
  const storage='crazyfrog-samples-17';
  const info=byId('learn-info'),learn=byId('learn'),caller=byId('caller');
  function load(key,fallback){
    try{return JSON.parse(localStorage.getItem(key)??'null')??fallback;}
    catch{return fallback;}
  }
  function save(key,value){
    try{localStorage.setItem(key,JSON.stringify(value));return true;}
    catch{info.textContent='Lokaler Speicher ist voll oder gesperrt.';return false;}
  }
  const personal=byId('personal'),progress=byId('personal-info');
  const recent=new Map();
  let model=null,scheduled=0;
  const confirmVisit=make('button','Aufnahme fürs Lernen bestätigen');
  confirmVisit.type='button';
  confirmVisit.hidden=true;
  confirmVisit.id='learn-visit';
  byId('review-status').after(confirmVisit);
  function visibleVisit(){
    const visit=game.live||game.rows.at(-1);
    if(!visit||game.live&&!Scoreboard.locked()||DuoDarts.phase==='review')return [];
    return visit.hits.map(hit=>Scoreboard.actions.find(action=>action.id===hit.id))
      .filter(action=>action?.detection?.readings?.some(r=>recent.has(r.shotId))&&
        action.detection.reason!=='Herausgeworfen');
  }
  function showConfirm(){
    confirmVisit.hidden=true;
    if(!enabled())return;
    const targets=visibleVisit();
    if(!targets.length)return;
    const known=new Set(samples().map(row=>row.id));
    confirmVisit.hidden=targets.every(action=>known.has(action.id));
  }
  confirmVisit.onclick=()=>{
    if(!enabled())return;
    visibleVisit().forEach(record);
    showConfirm();
  };
  window.addEventListener('score-render',showConfirm);
  const samples=()=>{
    const rows=load(storage,[]);
    return Array.isArray(rows)?rows:[];
  };
  learn.checked=load(storage+'-enabled',false);
  personal.checked=learn.checked&&load(storage+'-personal',false);
  function enabled(){return learn.checked&&personal.checked;}
  function refresh(){
    const count=samples().length;
    info.textContent=count+' von 500 bestätigten Beispielen auf diesem Gerät';
    byId('learn-export').disabled=byId('learn-delete').disabled=!count;
    personal.disabled=!learn.checked;
    progress.hidden=!enabled();
    showConfirm();
  }
  function schedule(){
    clearTimeout(scheduled);
    if(!enabled())model=null;
    refresh();
    if(!enabled())return;
    progress.textContent='Auswertung in der nächsten Spielpause';
    function train(){
      if(!enabled())return;
      if(Scoreboard.game.hits.length&&!Scoreboard.locked()&&document.body.dataset.view==='match'){
        scheduled=setTimeout(train,1500);
        return;
      }
      model=FrogAdaptive.fit(samples());
      const status=model.active?'Persönliche Vorschläge aktiv':'Standardmodell aktiv';
      progress.textContent=status+' · '+model.count+' Bildpaare · '+(model.ready?
        'Prüfgruppe mit '+model.test+' Würfen. Persönlich richtig '+model.correct+', Standard '+model.baseline+'.':
        'Mindestens 8 Lernwürfe und 4 Prüfwürfe aus mehreren Aufnahmen nötig.');
    }
    scheduled=setTimeout(train,600);
  }
  function toggle(){
    if(!learn.checked)personal.checked=false;
    if(!enabled())recent.clear();
    schedule();
    save(storage+'-enabled',learn.checked);
    save(storage+'-personal',personal.checked);
  }
  learn.onchange=personal.onchange=toggle;
  function record(action){
    const detection=action?.detection;
    if(!learn.checked||!detection?.readings?.length||detection.origin!=='camera'||
      detection.reason==='Herausgeworfen'||detection.reason==='Abpraller')return;
    const rows=samples();
    const existing=rows.find(row=>row.id===action.id);
    const example={id:action.id,at:action.at,field:action.label,readings:detection.readings};
    const original=Scoreboard.actions.find(a=>a.key===action.key&&a.type==='hit');
    const query=enabled()&&detection.readings.map(r=>recent.get(r.shotId)).find(Boolean);
    if(query&&original)Object.assign(example,query,{visit:original.id});
    const updated=rows.slice();
    if(existing)updated[rows.indexOf(existing)]={...existing,...example};
    else updated.push(example);
    if(save(storage,updated.slice(-500)))schedule();
  }
  function prepare(reading){
    const patch=reading.patch;
    delete reading.patch;
    if(!enabled()||!FrogAdaptive.valid(patch)||!reading.shotId||!reading.position)return;
    const choices=[...new Set([reading.label,...(reading.odds||[]).map(option=>option.label)])];
    const query={patch,camera:reading.camera,position:reading.position,partial:!!reading.partial,
      base:reading.label,choices};
    recent.set(reading.shotId,query);
    if(recent.size>100)recent.delete(recent.keys().next().value);
    const suggestion=model?.predict(query);
    if(suggestion&&suggestion!==reading.label)reading.personal=suggestion;
  }
  window.DartLearning={get enabled(){return enabled();},prepare,record};
  window.addEventListener('learning-undo',event=>{
    const {before,after}=event.detail;
    const rows=samples();
    const updated=[];
    let changed=false;
    for(const row of rows){
      const previous=before.find(a=>a.id===row.id);
      if(!previous){updated.push(row);continue;}
      const restored=after.find(a=>a.id===row.id);
      if(previous===restored){updated.push(row);continue;}
      changed=true;
      if(['confirmed','corrected'].includes(restored?.detection?.decision))updated.push({...row,field:restored.label});
    }
    if(changed&&save(storage,updated))schedule();
  });
  byId('learn-delete').onclick=()=>{
    if(confirm('Alle Beispiele löschen und das persönliche Modell zurücksetzen?')&&save(storage,[])){
      recent.clear();
      model=null;
      schedule();
    }
  };
  byId('learn-export').onclick=()=>{
    const blob=new Blob([JSON.stringify(samples(),null,2)],{type:'application/json'});
    const a=make('a');
    a.download='CRAZYFROG-Korrekturen.json';
    a.href=URL.createObjectURL(blob);
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  schedule();
  caller.value=load('crazyfrog-caller','');
  caller.disabled=!window.speechSynthesis;
  function speak(text){
    if(caller.disabled||!caller.value)return;
    const voice=new SpeechSynthesisUtterance(text);
    voice.lang=caller.value;
    speechSynthesis.speak(voice);
  }
  caller.onchange=()=>{
    speechSynthesis.cancel();
    save('crazyfrog-caller',caller.value);
    speak(caller.value==='de-DE'?'Spiel bereit':'Game on');
  };
  function announce(kind){
    if(document.body.dataset.view!=='match'||!caller.value)return;
    const german=caller.value==='de-DE';
    const name=config.names[game.player];
    if(kind==='undo'||kind==='start'||kind==='change')window.speechSynthesis?.cancel();
    if(kind==='end'||kind==='start')speak(name+(german?' ist dran':' to throw'));
    if(kind!=='hit')return;
    if(game.winner!==null)speak(name+(german?' gewinnt':' wins'));
    else if(game.legWinner!==null)speak(german?'Leg für '+name:'Game shot, '+name);
    else if(game.bust)speak(german?'Überworfen':'Bust');
    else if(config.mode==='football'&&game.hits.at(-1)?.credit)speak(german?'Tor':'Goal');
    else if(!config.mode&&game.hits.length===3)speak(String(game.live.points));
  }
  let timer;
  function bot(){
    clearTimeout(timer);
    if(!Scoreboard.botTurn||document.body.dataset.view!=='match'||document.hidden)return;
    const revision=Scoreboard.revision;
    timer=setTimeout(()=>{
      if(revision!==Scoreboard.revision||!Scoreboard.botTurn||document.hidden||document.body.dataset.view!=='match')return;
      if(document.querySelector('dialog[open]'))return bot();
      if(Scoreboard.locked()){
        if(Scoreboard.advance())DuoDarts.reset();
      }else Scoreboard.add(DartGame.botShot(game),'Bot');
    },Scoreboard.locked()?1350:850);
  }
  window.addEventListener('score-render',e=>{announce(e.detail);bot();});
  document.addEventListener('visibilitychange',bot);
  new MutationObserver(bot).observe(document.body,{attributes:true,attributeFilter:['data-view']});
  bot();
})();
