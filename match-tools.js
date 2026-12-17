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
  learn.checked=load(storage+'-enabled',false);
  learn.onchange=()=>save(storage+'-enabled',learn.checked);
  function refresh(){
    const count=load(storage,[]).length;
    info.textContent=count+' von 500 Beispielen · Feld, Position und Messwerte dieses Geräts';
    byId('learn-export').disabled=byId('learn-delete').disabled=!count;
  }
  window.DartLearning={
    record(action){
      const detection=action?.detection;
      if(!learn.checked||!detection?.readings?.length||detection.origin!=='camera')return;
      const samples=load(storage,[]).filter(row=>row.id!==action.id);
      samples.push({id:action.id,at:action.at,field:action.label,readings:detection.readings});
      if(save(storage,samples.slice(-500)))refresh();
    }
  };
  byId('learn-delete').onclick=()=>{
    if(confirm('Alle lokal gesammelten Beispiele löschen?')&&save(storage,[]))refresh();
  };
  byId('learn-export').onclick=()=>{
    const blob=new Blob([JSON.stringify(load(storage,[]),null,2)],{type:'application/json'});
    const a=make('a');
    a.download='CRAZYFROG-Korrekturen.json';
    a.href=URL.createObjectURL(blob);
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  refresh();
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
