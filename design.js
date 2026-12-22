'use strict';
if(!readOnly&&!document.body.classList.contains('sender-mode'))(()=>{
 const $=byId,q=s=>document.querySelector(s),route=detail=>window.dispatchEvent(new CustomEvent('app-route',{detail}));
 const paths={
 home:'M3 10L12 3L21 10V21H15V14H9V21H3Z',
 arrow:'M5 19L19 5M5 5h14v14',camera:'M3 7h12v12H3zM15 11l6-3v10l-6-3',play:'M6 3L21 12L6 21Z',gear:'M10 2h4l1 3 3-1 3 4-2 2v4l2 2-3 4-3-1-1 3h-4l-1-3-3 1-3-4 2-2v-4L3 8l3-4 3 1z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 target:'M21 12a9 9 0 1 1-9-9 M16 12a4 4 0 1 1-4-4 M12 12L22 2M17 7V3M17 7h4',
 chart:'M4 20v-6m8 6V4m8 16V9',undo:'M8 5L3 10l5 5M3 10h11q7 0 7 9',
 pen:'M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4',more:'M4 12h1m6.5 0h1m6.5 0h1',
 cup:'M6 3h12v5q0 7-6 7T6 8zM6 5H2q0 7 5 7m11-7h4q0 7-5 7M12 15v6m-5 0h10',
 expand:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',ball:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 7l5 4-2 5H9l-2-5zM12 7V2M7 11L3 9m14 2 4-2M9 16l-3 4m9-4 3 4'
 };
 function icon(type){const el=make('span',undefined,'icon');el.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(type==='more'?3.5:1.75)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[type]+'"/></svg>';return el}
 document.querySelectorAll('[data-icon]').forEach(el=>el.append(icon(el.dataset.icon)));
 document.querySelectorAll('.launch i').forEach(el=>el.replaceChildren(icon('arrow')));
 $('choose-football').prepend(icon('ball'));$('choose-segment').prepend(icon('target'));
 const btn=(title,fn,cls)=>{const b=make('button',title,cls);b.type='button';b.onclick=fn;return b};
 function sheet(title,id){
   const el=make('dialog');el.id=id;
   const h=make('div',undefined,'screen-heading');h.append(make('h2',title),btn('Schließen',()=>el.close()));
   el.append(h);document.body.append(el);return el
 }
 const more=sheet('Matchoptionen','options'),input=sheet('Manuelle Eingabe','input-sheet'),zoom=sheet('Dartscheibe','zoom');
 const arena=q('.arena'),score=q('.scoreboard'),bar=make('div',undefined,'bar'),right=make('section',undefined,'live'),stage=make('div',undefined,'stage');
 const enlarge=btn('',()=>{zoom.showModal();paint()},'enlarge');enlarge.append(icon('expand'));enlarge.ariaLabel='Scheibe vergrößern';
 const board=make('div',undefined,'face');
 $("training-board-wrap").replaceChildren($("training-board"));
 stage.append($('cricket-marks'),board,$('training-board-wrap'),enlarge);
 const clearActions=make('div',undefined,'actions review-controls');
 clearActions.append($('all-thrown'),$('manual-clear'));
 right.append(q('.visit'),$('review-status'),$('pending-dart'),$('knockout'),$('missing-visit'),$('previous-review'),stage,$('ball-status'),$('game-status'),clearActions,$('manual-clear-feedback'));
 const manual=btn('Manuelle Eingabe',()=>window.openEntry()),options=btn('',()=>more.showModal());
 options.ariaLabel='Weitere Optionen';options.append(icon('more'));manual.prepend(icon('pen'));$('undo').prepend(icon('undo'));
 bar.append($('undo'),manual,$('next'),options);
 score.append(right);arena.append(bar);
 more.append(q('.screen-actions'),$('arena-camera-panel'),q('.entry'),$('stats-panel'),$('history-panel'),btn('Statistiken',()=>route('stats')),btn('Neues Spiel',()=>route('setup')));
 $('mode').addEventListener('click',()=>more.close());
 arena.append(btn('Fokus schließen',()=>$('mode').click(),'exit-focus'));
 input.append($('manual'),$('cancel-edit'),$('miss'),$('entry-status'));
 let multi='';
 const pad=make('div',undefined,'dart-keypad');
 const multipliers=make('div',undefined,'pad-multipliers');
 const fields=make('div',undefined,'pad-fields');
 const special=make('div',undefined,'pad-special');
 function chooseMultiplier(value){
   multi=value==='S'?'':value;
   [...multipliers.children].forEach(el=>el.setAttribute('aria-pressed',String(el.textContent.startsWith(value+' '))));
 }
 for(const [code,label] of [['S','Single'],['D','Double'],['T','Triple']]){
   const b=btn(code+' · '+label,()=>chooseMultiplier(code));
   b.setAttribute('aria-label',label);multipliers.append(b);
 }
 function book(value){$('hit').value=value;$('manual').requestSubmit();}
 for(let n=1;n<=20;n++)fields.append(btn(String(n),()=>book(multi+n)));
 special.append(btn('25',()=>book('25')),btn('Bull',()=>book('Bull')),$('miss'));
 $('miss').textContent='0 · Fehlwurf';$('miss').type='button';$('miss').onclick=()=>book('0');
 pad.append(multipliers,fields,special);input.append(pad);
 chooseMultiplier('S');
 window.openEntry=()=>{
   const hub=window.DuoDarts;
   if(!selected&&hub?.hasUnresolved&&!hub.reviewReady){
     $('manual-clear-feedback').textContent='Offene Kameratreffer werden erst nach der Aufnahme geprüft.';
     return;
   }
   more.close();renderEntry();chooseMultiplier('S');
   // The dialog contains no writable field. Focus stays on its own keypad.
   if(!input.open)input.showModal();
   multipliers.firstChild.focus({preventScroll:true});
 };
 $('cancel-edit').addEventListener('click',()=>input.close());
 input.onclose=()=>{$('cancel-edit').click();chooseMultiplier('S')};
 function paint(){
   const hits=game.hits.map(h=>({...h,position:actions.find(a=>a.id===h.id)?.position}));
   const targetBoard=config.mode==='segment'||config.mode==='football';
   board.hidden=targetBoard||config.mode==='cricket';
   enlarge.hidden=config.mode==='cricket';
   if(!board.hidden)board.replaceChildren(CrazyStats.live(hits));
   if(zoom.open){
    zoom.querySelector('canvas')?.remove();
    const src=targetBoard?$('training-board'):board.firstChild,c=src.cloneNode();
    c.getContext('2d').drawImage(src,0,0);zoom.append(c)
   }
 }
 function summary(){
   const box=$('final');box.replaceChildren();
   if(game.winner===null){box.append(make('h2','Partie läuft'));return}
   if(DartGame.practiceNames[config.mode]){
     box.append(make('p',DartGame.practiceNames[config.mode],'eyebrow'),make('h2',config.names[game.winner]+' gewinnt','won'));
     DartGame.statistics(game).forEach((stat,i)=>{
       const score=config.mode==='cricket'?game.rest[i]+' Punkte':config.mode==='clock'?Math.min(21,game.rest[i]-1)+' Ziele':game.finishes+' Finishes';
       box.append(make('p',config.names[i]+' · '+score+' · '+stat.darts+' Darts'));
     });
     return;
   }
   const foot=config.mode==='football',scores=foot?game.rest:config.sets>1?game.sets:game.totalLegs;
   const podium=make('div',undefined,'podium'),stats=DartGame.statistics(game),count=config.names.length;
   box.append(make('p',$('match').textContent.split('  |')[0],'eyebrow'),podium);
   config.names.forEach((name,i)=>{
    const player=make('div',undefined,i===game.winner?'won':'');
    player.append(make('span',name.slice(0,2).toUpperCase(),'avatar'),make('b',name));
    if(i===game.winner)player.append(icon('cup'));
    if(count!==2)player.append(make('strong',scores[i]));
    podium.append(player);
    if(count===2&&!i)podium.append(make('strong',scores.join(' : ')));
    const legs={};
    for(const row of [...game.rows,game.live].filter(r=>r?.player===i)){
     legs[row.leg]=(legs[row.leg]||0)+row.hits.length;
     if(row.checkout)stats[i].best=Math.min(stats[i].best||Infinity,legs[row.leg]);
    }
   });
   function line(label,fn,format=String,low=false){
    const row=make('div',undefined,'comparison'),values=stats.map(fn),valid=values.filter(x=>x!=null);
    const top=(low?Math.min:Math.max)(...valid);
    if(count!==2)row.append(make('small',label));
    values.forEach((v,i)=>{
      if(count===2&&i===1)row.append(make('small',label));
      row.append(make('b',v==null?'–':format(v),v===top&&new Set(valid).size>1?'won':''));
    });box.append(row)
   }
   if(!foot){
    line('3-Dart-Average',s=>s.darts?s.average:null,number);line('First 9',s=>s.firstDarts?s.firstNine:null,number);
    line('Checkoutquote',s=>s.chances?s.finishes*100/s.chances:null,v=>number(v)+' %');
    line('Höchstes Finish',s=>s.bestOut||null);line('Höchste Aufnahme',s=>s.darts?s.high:null);
    line('Bestes Leg',s=>s.best,String,true)
   }else{line('Tore',(_,i)=>scores[i]);line('Darts',s=>s.darts,String,true)}
 }
 $('analysis').onclick=()=>{focusResult();route('stats')};
 $('rematch').onclick=()=>{ $('shot-target').value='';Scoreboard.repeatPractice({...config}) };
 function sync(kind){
   $('players').dataset.n=config.names.length;
   $('players').classList.toggle('many',config.names.length>2);
   manual.disabled=Scoreboard.locked()||Scoreboard.botTurn;
   $('players').classList.toggle('long',config.names.some(n=>n.length>12));
   paint();summary();
   if(game.winner!==null&&!cameraFinish()&&config.mode!=='segment'&&['hit','change'].includes(kind))route('result');
 }
 window.addEventListener('score-render',e=>sync(e.detail));
 window.addEventListener('camera-match-cleared',()=>{if(config.mode!=='segment'&&document.body.dataset.view==='match')route('result');});
 sync();
 const filters=$('stat-filters'),extra=make('div',undefined,'stat-filters extra'),toggle=btn('Weitere Filter',()=>{extra.hidden=!extra.hidden;toggle.textContent=extra.hidden?'Weitere Filter':'Weniger Filter'});
 extra.hidden=true;filters.after(extra);
 extra.append($('stat-mode').parentElement,$('stat-session').parentElement,$('stat-legs').parentElement,$('stat-shot-controls'));filters.append(toggle);
 const wizard=make('div',undefined,'steps'),cams=q('.camera-view'),slots=make('div',undefined,'actions slots');
 const pairing=$('pairing-panel'),pair=make('details',undefined,'pair');
 pair.append(make('summary','Handy koppeln'),pairing);
 q('.duo-previews').before(wizard,slots,pair);
 let step=0;
 const counts=make('div',undefined,'actions'), shortcuts=make('div',undefined,'actions');
 wizard.before(counts);slots.after(shortcuts);
 const hint=pairing.querySelector('p.muted'),dualHint=hint.textContent;
 function setCount(n){
   const changed=window.dartCameraCount!==n;
   window.dartCameraCount=n;
   try{localStorage.setItem('cf-camera-count',String(n))}catch{}
   counts.querySelectorAll('button').forEach((el,k)=>el.setAttribute('aria-pressed',String(n===k+1)));
   slots.hidden=n===1; shortcuts.children[1].hidden=n===1;
   hint.textContent=n===1?'Kamera A auf die freie Scheibe richten. Eine Kamera genügt.':dualHint;
   if(n===1)slot(0);
   if(changed){
     window.dispatchEvent(new Event('camera-count'));
     if(n===1)window.DartCameras.B.disableSlot();
     choose(0);pair.open=true;
   }
 }
 for(const n of [1,2])counts.append(btn(n===1?'1 Kamera':'2 Kameras',()=>setCount(n)));
 for(const i of [0,1])shortcuts.append(btn('Kamera '+(i?'B':'A')+' kalibrieren',()=>{
   slot(i);choose(2);
   $(i?'b-camera-panel':'camera-panel').scrollIntoView({block:'nearest'});
 },'primary'));
 function choose(i){
   cams.dataset.step=step=i;
   if(i===3)startTest();else stopTest();
   [...wizard.children].forEach((el,k)=>el.setAttribute('aria-pressed',k===i));
   pair.hidden=i!==0;
   next.textContent=i===3?'Zum Match':'Weiter →';
   next.hidden=i===3;
 }
 function slot(i){
   if(window.dartCameraCount===1)i=0;
   $('camera-panel').hidden=i===1;$('b-camera-panel').hidden=!i;
   [...slots.children].forEach((el,k)=>el.setAttribute('aria-pressed',k===i))
 }
 const next=btn('Weiter →',()=>step===3?route('match'):choose(step+1),'primary');
 ['Verbinden','Ausrichten','Kalibrieren','Erkennung testen'].forEach((name,i)=>wizard.append(btn((i+1)+'   '+name,()=>choose(i))));
 ['','b-'].forEach((prefix,i)=>{
   slots.append(btn(i?'Kamera B':'Kamera A',()=>slot(i)));
   const panel=$(prefix+'camera-panel'),expert=make('details'),diag=$(prefix+'slot-caption').nextElementSibling;
   expert.append(make('summary','Diagnose & Experteneinstellungen'),diag,...panel.querySelectorAll('.camera-guide label'));
   panel.append(expert);
   expert.append($(prefix+'arm'));
   const cameraGuide=panel.querySelector('.camera-guide');
   const cal=$(prefix+'calibrate');
   const auto=$(prefix+'auto-calibrate');
   const anchor=$(prefix+'anchor');
   [...anchor.options].forEach((opt,n)=>opt.textContent=n===8?'9 · Bull':(n+1)+' · '+(n<4?'Doppel ':'Triple ')+opt.textContent.split('zwischen ').pop().replace(' und ',' / '));
   const options=$(prefix+'calibration-options');
   const controls=make('div',undefined,'cal-live');
   controls.append($(prefix+'calibration-note'),$(prefix+'calibration-count'),$(prefix+'save-calibration'),$(prefix+'freeze-calibration'));
   controls.append($(prefix+'edit-board'),$(prefix+'retry-board'));
   controls.insertBefore($(prefix+'auto-review'),$(prefix+'save-calibration'));
   cameraGuide.prepend(controls);
   const monitor=()=>{
     controls.hidden=options.hidden;cal.hidden=auto.hidden=!options.hidden;
     controls.dataset.mode=options.dataset.mode||'manual';
     if(!options.hidden&&options.querySelector('label')){
       controls.prepend($(prefix+'calibration-note'),options.querySelector('label'),$(prefix+'anchor'),$(prefix+'anchor-zoom'),options.querySelector('.actions'));
     }
   };
   new MutationObserver(monitor).observe(options,{attributes:true,attributeFilter:['hidden','data-mode']});monitor();
   const msg=$(prefix+'status'),initial=msg.textContent;
   const update=()=>msg.toggleAttribute('data-initial',msg.textContent===initial);
   new MutationObserver(update).observe(msg,{childList:true});update();
   const idle=make('div',undefined,'idle-video');
   idle.append(icon('camera'),make('span','Kamera '+(i?'B':'A')+' verbinden'));
   panel.querySelector('.camera-image').append(idle);
   const video=$(prefix+'video');
   const refresh=()=>idle.hidden=!!video.srcObject&&video.readyState>=2;
   ['loadeddata','playing','emptied'].forEach(event=>video.addEventListener(event,refresh));refresh();
   panel.querySelector('.camera-image').append(make('p','Die gesamte Scheibe muss sichtbar sein.','align-tip'));
 });
 const output=make('p','','test-result');
 output.setAttribute('role','status');
 const test=btn('Test ohne Wertung starten',()=>DuoDarts.testing?stopTest():startTest());
 function startTest(){
   if(!DuoDarts.testing&&!DuoDarts.test(true)){
     output.textContent='Erst den aktuellen Treffer prüfen.';return;
   }
   test.textContent='Test beenden';
   output.textContent='Test ohne Wertung · bei „Erkennung bereit“ werfen.';
 }
 function stopTest(){
   if(DuoDarts.testing)DuoDarts.test(false);
   output.textContent='';test.textContent='Test ohne Wertung starten';
 }
 const testArea=make('div',undefined,'test-area');testArea.append(test,output);
 window.addEventListener('board-calibrated',e=>{
   if(e.detail==='B'&&window.dartCameraCount===1)return;
   slot(e.detail==='B'?1:0);choose(3);
   wizard.scrollIntoView({block:'nearest'});
 });
 window.addEventListener('camera-trial',e=>{
   if(DuoDarts.testing)output.textContent='Probewurf · '+e.detail;
 });
 new MutationObserver(()=>{
   if(document.body.dataset.view!=='camera')stopTest();
   else if(step===3)startTest();
 }).observe(document.body,{attributes:true,attributeFilter:['data-view']});
 slots.after(testArea);cams.append(next);choose(0);slot(0);setCount(window.dartCameraCount||2);
})();



