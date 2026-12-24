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
  const callers={bray:'Russ Bray',dartcall:'DartCall 2007'};
  for(const [id,title] of Object.entries(callers))caller.append(new Option(title,id));
  const pref=load('cf-caller-24',load('cf-caller-20','bray'));
  caller.value=pref===''?'':pref==='dartcall'?'dartcall':'bray';
  // Keep one browser media element activated by the Start gesture, including on iOS.
  const media=new Audio();
  media.setAttribute('playsinline','');
  let mediaURL='',fallbackCtx,releasePlayback;
  const preview=byId('test100');
  byId('game-status').before(byId('caller-retry'));
  function report(msg){
    note.textContent=msg;
    byId('caller-retry').hidden=!msg || !caller.value;
    byId('caller-retry').textContent=msg==='Bitte unter Match-Caller die Stimmen laden.'?'Stimmen laden':'Ton prüfen · 100 anhören';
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
  // The score recordings are imported on the scoring device, never sent to the server.
  // Sources: soudidier/AutodartsRussBray (6e8afcf) and mischkadb/lidarts
  // (b44a5ad), DartCall 2007 by Horst Girtew. The separate 180 and win clips stay as before.
  const packSize=7306203, packHash='fc3c211315d8e867e7915b0a0299a0da615c0ab3c5d89d1ea7622a5791e56f28';
  const file=byId('cf-pack-file'),pickFile=byId('cf-pack-open'),status=byId('cf-pack-status');
  const cacheName='crazyfrog-match-caller-24-1';
  const cacheKey='./cf-private-24-1.bin';
  let lookup=null;
  function sound(id){
    if(!audioCache.has(id)){
      const task=bytes(id);
      audioCache.set(id,task);
      task.catch(()=>audioCache.delete(id));
    }
    return audioCache.get(id);
  }
  async function parsePack(data){
    if(data.byteLength!==packSize)throw Error('size');
    if(window.crypto?.subtle){
      const hash=await crypto.subtle.digest('SHA-256',data);
      if(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!==packHash)throw Error('pack');
    }
    const head=4+new DataView(data).getUint32(0,true);
    if(head>16384)throw Error('header');
    const sizes=JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,head-4)));
    const offsets=new Map();
    const impossible=new Set([163,166,169,172,173,175,176,178,179]);
    let cursor=head;
    for(const id of Object.keys(callers)){
      const items=sizes[id];
      if(!Array.isArray(items)||items.length!==180)throw Error('index');
      offsets.set(id,items.map((size,n)=>{
        if(impossible.has(n)&&size===0)return null;
        if(!Number.isSafeInteger(size)||size<=0||impossible.has(n))throw Error('clip');
        const from=cursor;cursor+=size;
        return [from,cursor];
      }));
    }
    if(cursor!==data.byteLength)throw Error('length');
    return (id,n)=>{
      const range=offsets.get(id)?.[n];
      if(!range)throw Error('Ungültiges Ergebnis');
      return data.slice(...range);
    };
  }
  function showPack(message){
    pickFile.textContent=lookup?'Stimmen erneut laden':'Stimmen laden';
    status.textContent=message;
  }
  const restorePack=(async()=>{
    try{
      const cached=await (await window.caches.open(cacheName)).match(cacheKey);
      if(cached){
        lookup=await parsePack(await cached.arrayBuffer());
        showPack('Beide Stimmen sind auf diesem Gerät bereit.');
        return;
      }
    }catch{}
    showPack('Einmalig CRAZYFROG-Caller-24.1.bin auf diesem Gerät auswählen.');
  })();
  pickFile.onclick=()=>file.click();
  file.onchange=async()=>{
    const chosen=file.files?.[0];
    file.value='';
    if(!chosen)return;
    pickFile.disabled=true;
    await restorePack;
    try{
      if(chosen.size!==packSize)throw Error('wrong');
      const data=await chosen.arrayBuffer();
      const available=await parsePack(data);
      lookup=available;
      report('');
      try{
        const cache=await window.caches.open(cacheName);
        await cache.put(cacheKey,new Response(data,{headers:{'Content-Type':'application/octet-stream'}}));
        showPack('Beide Stimmen sind in diesem Browser gespeichert.');
      }catch{
        showPack('Stimmen für diese Sitzung bereit. Nach dem Neuladen bitte erneut auswählen.');
      }
    }catch{
      showPack('Bitte die vollständige Datei CRAZYFROG-Caller-24.1.bin auswählen.'+(lookup?' Die bisherigen Stimmen bleiben verfügbar.':''));
    }finally{pickFile.disabled=false;}
  };
  async function bank(){
    await restorePack;
    if(!lookup)throw Error('missing');
    return lookup;
  }
  function prepareCaller(){
    preview.disabled=!caller.value;
    report('');
    if(!caller.value)return;
    for(const key of [maxClip,winClip])sound(key).catch(()=>{});
  }
  async function play(id,n,token){
    const data=id===maxClip||id===winClip?await sound(id):(await bank())(id,n);
    if(token!==sequence||document.hidden)return;
    report('');
    if(mediaURL)URL.revokeObjectURL(mediaURL);
    mediaURL=URL.createObjectURL(new Blob([data],{type:'audio/mpeg'}));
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
    if(id!==maxClip)note.textContent='Ansage lädt …';
    play(id,n,token).catch(err=>{if(!final)throw err}).then(()=>{
      if(final&&sequence===token&&!document.hidden)return play(winClip,null,token);
    }).catch(err=>{
      if(token===sequence)report(err?.message==='missing'?'Bitte unter Match-Caller die Stimmen laden.':'Ton konnte nicht starten. Bitte erneut antippen.');
    });
  }
  const giftKey='cf-luuk-gift-24';
  function greeting(gift){
    welcome.classList.toggle('gift',gift);
    byId('welcome-name').innerHTML=gift?'Frohe Weihnachten,<br><span>LUUK!</span>':'Hallo <span>LUUK</span>';
    byId('gift-letter').hidden=!gift;
    byId('welcome-line').hidden=gift;
    byId('show-gift').hidden=gift;
    start.innerHTML=(gift?'Meine Arena betreten':'Jetzt starten')+' <span aria-hidden="true">→</span>';
  }
  greeting(!load(giftKey,false));
  byId('show-gift').onclick=()=>greeting(true);
  shell.inert=true;welcome.hidden=false;
  document.body.classList.add('at-start');
  start.onclick=()=>{
    if(welcome.classList.contains('gift'))save(giftKey,true);
    welcome.hidden=true;shell.inert=false;document.body.classList.remove('at-start');
    unlock();prepareCaller();window.dispatchEvent(new Event('cf-enter'));bot();
  };
  function sample(){
    unlock();prepareCaller();
    if(caller.value)call(100);
  }
  caller.onchange=()=>{
    stop();save('cf-caller-24',caller.value);
    sample();
  };
  preview.disabled=!caller.value;
  preview.onclick=sample;
  byId('caller-retry').onclick=()=>{
    if(!lookup&&note.textContent==='Bitte unter Match-Caller die Stimmen laden.'){file.click();return;}
    sample();
  };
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
  // Keep the existing game forms, validation and start handlers.
  const drill=byId('drill'),form=byId('drill-form');
  const cards=[...document.querySelectorAll('.training-modes .mode-tile')];
  function selectTile(id){
    for(const card of cards)card.classList.toggle('picked',card.id===id);
  }
  function reveal(panel){
    if(document.body.dataset.view==='training')panel.scrollIntoView?.({block:'nearest'});
  }
  for(const card of cards){
    if(card.dataset.drill){
      card.onclick=()=>{
        byId('football-config').hidden=byId('segment-config').hidden=true;
        form.hidden=false;drill.value=card.dataset.drill;drill.onchange();
        selectTile(card.id);reveal(form);
      };
    }else{
      card.addEventListener('click',()=>{
        form.hidden=true;selectTile(card.id);
        const box=byId(card.id==='choose-football'?'football-config':'segment-config');
        if(!box.hidden)reveal(box);
      });
    }
  }
  drill.addEventListener('change',()=>selectTile('choose-'+drill.value));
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
