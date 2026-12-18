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
  const welcome=byId('welcome'),shell=document.querySelector('.shell'),start=byId('enter-app');
  const synth=window.speechSynthesis,voices=byId('voice-select'),note=byId('voice-info');
  const supported=!!synth&&!!window.SpeechSynthesisUtterance;
  caller.value=load('crazyfrog-caller','de-DE');
  caller.disabled=!supported;
  const de=()=>caller.value==='de-DE';
  function refreshVoices(){
    const list=supported?synth.getVoices().filter(v=>v.lang.slice(0,2)===caller.value.slice(0,2)):[];
    voices.replaceChildren(new Option('Systemstimme',''),...list.map(v=>new Option(v.name+' · '+v.lang,v.voiceURI)));
    voices.value=load('cf-voice-'+caller.value,'');
    if(voices.selectedIndex<0)voices.selectedIndex=0;
    voices.disabled=!caller.value||!list.length;
    note.textContent=!supported?'Sprachausgabe in diesem Browser nicht verfügbar.':!caller.value?'Ansagen ausgeschaltet.':'Stimmen dieses Geräts · '+list.length+' verfügbar';
    byId('preview-voice').disabled=!supported||!caller.value;
  }
  refreshVoices();
  synth?.addEventListener?.('voiceschanged',refreshVoices);
  function speak(text,lang=caller.value){
    if(!supported||!caller.value||!text)return;
    try{
      const u=new SpeechSynthesisUtterance(text);
      u.lang=lang;
      const v=synth.getVoices().find(v=>v.voiceURI===voices.value&&lang===caller.value);
      if(v)u.voice=v;
      u.rate=.97;
      u.onerror=e=>{if(!['interrupted','canceled'].includes(e.error))note.textContent='Audio nicht verfügbar. Prüfe Geräte-Stimme und Lautstärke.'};
      synth.speak(u);
    }catch{note.textContent='Sprachausgabe fehlgeschlagen.'}
  }
  const scoreText=n=>n===0?(de()?'Keine Punkte':'No score'):n===180?(de()?'Einhundertachtzig!':'One hundred and eighty!'):String(n);
  function preview(n){synth?.cancel();speak(scoreText(n))}
  caller.onchange=()=>{synth?.cancel();save('crazyfrog-caller',caller.value);refreshVoices();preview(180)};
  voices.onchange=()=>{save('cf-voice-'+caller.value,voices.value);preview(180)};
  byId('preview-voice').onclick=()=>preview(180);
  byId('stop-voice').onclick=()=>synth?.cancel();
  const pad=byId('voice-pad');
  const singles=Array.from({length:21},(_,i)=>i);
  const darts=new Set([25,50,...singles,...singles.map(n=>2*n),...singles.map(n=>3*n)]);
  const scores=new Set();
  for(const a of darts)for(const b of darts)for(const c of darts)scores.add(a+b+c);
  for(const n of [...scores].sort((a,b)=>a-b)){
    const b=make('button',String(n));b.type='button';
    b.onclick=()=>{if(!caller.value){caller.focus();return}preview(n)};
    pad.append(b);
  }
  shell.inert=true;welcome.hidden=false;
  document.body.classList.add('at-start');
  start.onclick=()=>{
    welcome.hidden=true;shell.inert=false;document.body.classList.remove('at-start');
    speak('Hallo Luuk!','de-DE');
    window.dispatchEvent(new Event('cf-enter'));
    bot();
  };
  let said='';
  function announce(kind){
    if(!welcome.hidden||!caller.value||document.hidden)return;
    const german=de(),name=config.names[game.player];
    const x01=!config.mode||config.mode==='x01';
    if(['undo','start','change'].includes(kind)){synth?.cancel();said=''}
    function result(row){
      if(!row)return;
      const key=row.hits.map(h=>h.id).join(',')+'|'+row.points+'|'+row.bust;
      if(said===key)return;
      said=key;
      speak(row.bust?(german?'Überworfen':'Bust'):scoreText(row.points));
    }
    if(kind==='start'||kind==='end'){
      if(kind==='end'&&x01)result(game.rows.at(-1));
      const left=game.rest[game.player];
      const out=x01&&left<=170&&DartGame.checkout(left,3,config.doubleOut).length;
      speak(name+(out?(german?', noch ':', you require ')+left:(german?' ist dran.':' to throw.')));
      return;
    }
    if(kind!=='hit'&&kind!=='change')return;
    if(x01&&game.live&&locked())result(game.live);
    if(game.winner!==null)speak(name+(german?' gewinnt das Match!':' wins the match!'));
    else if(game.legWinner!=null)speak(name+(game.setWinner!=null?(german?' gewinnt den Satz!':' wins the set!'):(german?' gewinnt das Leg!':' wins the leg!')));
    else if(config.mode==='football'&&game.hits.at(-1)?.credit)speak(german?'Tor!':'Goal!');
  }
  let timer;
  function bot(){
    clearTimeout(timer);
    if(!welcome.hidden||!Scoreboard.botTurn||document.body.dataset.view!=='match'||document.hidden)return;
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
