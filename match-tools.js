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
      progress.textContent=status+' · '+model.throws+' Würfe, '+model.count+' Bildpaare · '+(model.ready?
        'Prüfgruppe mit '+model.test+' Ansichten. Persönlich richtig '+model.correct+', Standard '+model.baseline+'.':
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
    const views=enabled()?detection.readings.map(r=>recent.get(r.shotId)).filter(Boolean):[];
    if(views.length&&original)Object.assign(example,{views,visit:original.id});
    const updated=rows.slice();
    if(existing)updated[rows.indexOf(existing)]={...existing,...example};
    else updated.push(example);
    if(save(storage,updated.slice(-500))){model=null;schedule();}
  }
  function prepare(reading){
    const patch=reading.patch;
    delete reading.patch;
    if(!enabled()||!FrogAdaptive.valid(patch)||!reading.shotId||!reading.position)return;
    const choices=[...new Set([reading.label,...(reading.odds||[]).map(option=>option.label)])];
    const query={patch,camera:reading.camera,position:reading.position,partial:!!reading.partial,
      base:reading.label,choices,cover:reading.cloud?.cover,near:!!reading.evidence?.near,
      odds:reading.odds?.slice(0,3).map(({label,share})=>({label,share}))};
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
    if(changed&&save(storage,updated)){model=null;schedule();}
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
  const note=byId('voice-info'),audioCache=new Map();
  let active,sequence=0,visit='';
  caller.append(new Option('Russ Bray','russ'));
  caller.value=load('cf-caller-20','russ')===''?'':'russ';
  save('cf-caller-20',caller.value);
  // Keep one browser media element activated by the Start gesture, including on iOS.
  const media=new Audio();
  media.setAttribute('playsinline','');
  let mediaURL='',fallbackCtx,releasePlayback;
  const preview=byId('test100');
  byId('game-status').before(byId('caller-retry'));
  function report(msg){
    note.textContent=msg;
    byId('caller-retry').hidden=!msg || !caller.value;
  }
  function stop(){
    ++sequence;
    if(note.textContent==='Ansage lädt …')report('');
    if(active){try{active.stop()}catch{}active=null}
    releasePlayback?.();releasePlayback=null;
    media.onended=media.onerror=null;
    media.pause();
    if(mediaURL){URL.revokeObjectURL(mediaURL);mediaURL=''}
  }
  function unlock(){
    try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}
    try{
      fallbackCtx??=new (window.AudioContext||window.webkitAudioContext)();
      if(fallbackCtx.state!=='running')fallbackCtx.resume().catch(()=>{});
    }catch{}
    if(!media.getAttribute('src')){
      media.src='data:audio/wav;base64,UklGRtQEAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YbAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
      media.play().catch(()=>{});
    }
  }
  async function bytes(url){
    const res=await fetch(url);
    if(!res.ok)throw Error(url);
    return res.arrayBuffer();
  }
  const maxClip='russ_bray_180.mp3',winClip='darts_180_music.mp3';
  // Dani2502/autodarts-caller-russ-bray. Cuts in ms refer to this exact revision.
  const source='https://raw.githubusercontent.com/Dani2502/autodarts-caller-russ-bray/92f4d70e9c1b65224ad84e9c39f1e50644b15fa5/';
  function sound(id){
    if(!audioCache.has(id)){
      const task=bytes(typeof id==='number'?source+id+'.wav':id);
      audioCache.set(id,task);
      task.catch(()=>audioCache.delete(id));
    }
    return audioCache.get(id);
  }
  function parts(n){
    if(n<10||(n>=16&&n<=31)||[174,177].includes(n))return [[n,0,1800]];
    if(n===100)return [[174,0,646]];
    if(n>100)return [[174,0,873],...parts(n-100)];
    if(n===10)return [[16,560,630],[20,230,442]];
    // No recording of eleven or twelve. Read the digits separately.
    if(n===11||n===12)return [[1,0,625],[n-10,0,930]];
    const tens=Math.floor(n/10),units=n%10;
    const fif=[[5,52,174],[6,315,386],[5,34,182]];
    if(n<16)return [...(n===13?[[30,48,468]]:n===14?[[4,64,495]]:fif),[16,553,1190]];
    const stem={3:[[30,55,472]],4:[[4,60,509]],5:fif,6:[[16,40,511]],8:[[18,0,300]],9:[[19,50,454]]};
    const prefix=tens===7?[[174,970,1650]]:[...stem[tens],[30,490,units?810:1100]];
    return units?[...prefix,[units,0,1100]]:prefix;
  }
  async function scoreAudio(n){
    const cuts=parts(n);
    const files=await Promise.all(cuts.map(([num])=>sound(num)));
    const chunks=files.map((file,i)=>{
      const [,start,end]=cuts[i];
      const header=new DataView(file);
      if(header.getUint32(24,true)!==22050||header.getUint32(36)!==0x64617461)throw Error('WAV');
      return new Int16Array(file,44).slice(Math.round(start*22.05),Math.round(end*22.05));
    });
    const length=chunks.reduce((total,x)=>total+x.length,0);
    const data=new ArrayBuffer(44+length*2),view=new DataView(data);
    new Uint8Array(data).set(new Uint8Array(files[0],0,44));
    view.setUint32(4,data.byteLength-8,true);
    view.setUint32(40,length*2,true);
    const out=new Int16Array(data,44);
    let at=0;
    for(const chunk of chunks){
      for(let j=0;j<chunk.length;j++){
        out[at++]=chunk[j]*Math.min(1,j/100,(chunk.length-j-1)/180);
      }
    }
    return data;
  }
  function prepareCaller(){
    const id=caller.value;
    preview.disabled=!id;
    report('');
    if(!id)return;
    note.textContent='Stimme lädt …';
    sound(174).then(()=>{if(caller.value===id&&note.textContent==='Stimme lädt …')report('')},
      ()=>{if(caller.value===id)report('Stimme konnte nicht geladen werden.')});
    for(const key of [maxClip,winClip,30,16,6,5,4,20,19,18,1,2,3,7,8,9,0,17,21,22,23,24,25,26,27,28,29,31,177])sound(key).catch(()=>{});
  }
  async function play(id,n,token){
    const data=id==='russ'?await scoreAudio(n):await sound(id);
    if(token!==sequence||document.hidden)return;
    report('');
    if(mediaURL)URL.revokeObjectURL(mediaURL);
    mediaURL=URL.createObjectURL(new Blob([data],{type:id==='russ'?'audio/wav':'audio/mpeg'}));
    media.src=mediaURL;
    try{
      await new Promise((resolve,reject)=>{
        releasePlayback=resolve;media.onended=resolve;media.onerror=reject;
        media.play().catch(reject);
      });
    }catch(err){
      if(token!==sequence)return;
      if(!fallbackCtx||fallbackCtx.state!=='running')throw err;
      const buf=await fallbackCtx.decodeAudioData(data.slice(0));
      if(token!==sequence||document.hidden)return;
      await new Promise(resolve=>{
        const src=fallbackCtx.createBufferSource();active=src;src.buffer=buf;
        src.connect(fallbackCtx.destination);
        src.onended=()=>{src.disconnect();if(active===src)active=null;resolve()};
        src.start();
      });
    }
  }
  function call(n,final=false){
    if(!caller.value)return;
    stop();const token=sequence;
    const id=n===180?maxClip:caller.value;
    report('');
    if(id==='russ')note.textContent='Ansage lädt …';
    play(id,n,token).catch(err=>{if(!final)throw err}).then(()=>{
      if(final&&sequence===token&&!document.hidden)return play(winClip,null,token);
    }).catch(()=>{if(token===sequence)report('Ton konnte nicht starten. Bitte erneut antippen.')});
  }
  shell.inert=true;welcome.hidden=false;
  document.body.classList.add('at-start');
  start.onclick=()=>{
    welcome.hidden=true;shell.inert=false;document.body.classList.remove('at-start');
    unlock();prepareCaller();window.dispatchEvent(new Event('cf-enter'));bot();
  };
  function sample(){
    unlock();prepareCaller();
    if(caller.value)call(100);
  }
  caller.onchange=()=>{
    stop();save('cf-caller-20',caller.value);
    sample();
  };
  preview.onclick=sample;
  byId('caller-retry').onclick=sample;
  byId('manual').addEventListener('submit',unlock,true);
  document.addEventListener('click',()=>{if(welcome.hidden&&caller.value&&fallbackCtx?.state!=='running')unlock()},true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
  function announce(kind){
    if(kind==='start'){stop();visit='';return}
    if(kind==='change'||kind==='undo'){stop();return}
    if(!welcome.hidden||!caller.value||document.hidden||!['hit','end'].includes(kind))return;
    if(config.mode&&config.mode!=='x01'){
      if(kind==='hit'&&game.winner!=null&&config.mode!=='segment'){
        stop();play(winClip,null,sequence).catch(()=>{});
      }
      return;
    }
    const row=kind==='end'?game.rows.at(-1):game.live;
    if(!row||!row.hits.length||(kind==='hit'&&!locked()))return;
    const key=row.hits[0].id;
    if(!key||key===visit)return;
    visit=key;
    if(row.hits.some(h=>h.source==='korrigiert'))return;
    call(row.bust?0:row.points,game.winner!==null);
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
