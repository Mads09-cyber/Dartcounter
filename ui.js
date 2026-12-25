'use strict';
const appBack=byId('route-back'),appHome=byId('route-home');
if(readOnly||document.body.classList.contains('sender-mode')){
  const tools=appBack.parentElement;
  tools.classList.add('standalone-tools');
  document.body.prepend(tools);
  appHome.removeAttribute('data-route');
  appHome.href=location.pathname+'#home';
  appBack.onclick=()=>location.assign(location.pathname+(readOnly?'#match':'#camera'));
}
if(readOnly){
  document.body.dataset.view='match';
  document.querySelector('[data-screen="match"]').hidden=false;
}else{
  const views=new Map(Array.from(document.querySelectorAll('[data-screen]'),el=>[el.dataset.screen,el]));
  const archiveKey='crazyfrog-match-archive-v1';
  const motionKey='crazyfrog-motion';
  const profileName=/^(crazyfrog|luuk)$/i;
  const motion=byId('motion');
  const mediaMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const chipStatus=byId('header-status');
  const statusText=byId('camera-state');
  let view='home', focus=false, animationTimer, lastCompletedId=null;
  function storageGet(key){
    try{return localStorage.getItem(key);}catch{return null;}
  }
  function storageSet(key,value){
    try{localStorage.setItem(key,value);return true;}catch{return false;}
  }
  function getArchive(){
    try{
      const data=JSON.parse(storageGet(archiveKey)||'[]');
      return Array.isArray(data)?data:[];
    }catch{return [];}
  }
  let archive=getArchive();
  function saveArchive(){
    if(!storageSet(archiveKey,JSON.stringify(archive)))entryStatus('Das Matcharchiv konnte auf diesem Gerät nicht gespeichert werden.');
  }
  function matchRecord(){
    const match=window.Scoreboard.game;
    const id=window.Scoreboard.actions.find(action=>action.type==='hit')?.id;
    if(!id || match.winner===null)return null;
    const stored=archive.find(record=>record.id===id);
    return {id,savedAt:stored?.savedAt||new Date().toISOString(),names:[...match.config.names],winner:match.winner,
      goals:match.config.mode==='football'?[...match.rest]:undefined,recoveries:match.recoveries,
      halfScores:match.config.mode==='halfit'?[...match.rest]:undefined,winners:match.config.mode==='halfit'?[...match.winners]:undefined,
      config:match.config,actions:window.Scoreboard.actions,mode:match.config.mode||'x01',start:match.config.start,legs:[...match.totalLegs],sets:[...match.sets],stats:DartGame.statistics(match)};
  }
  function updateArchive(kind){
    if(kind==='start')lastCompletedId=null;
    const record=matchRecord();
    if(record){
      lastCompletedId=record.id;
      const previous=archive.find(item=>item.id===record.id);
      if(JSON.stringify(previous)!==JSON.stringify(record)){
        archive=[record,...archive.filter(item=>item.id!==record.id)];
        saveArchive();
      }
    }else if(lastCompletedId){
      archive=archive.filter(item=>item.id!==lastCompletedId);
      lastCompletedId=null;
      saveArchive();
    }
  }
  function setFocus(value){
    focus=value;
    document.body.classList.toggle('clean',focus);
    byId('mode').textContent=focus?'Fokus schließen':'Fokus';
    byId('mode').setAttribute('aria-pressed',String(focus));
  }
  // Keep the app's own route trail per history entry. Never leave the PWA on Back.
  const trail=()=>Array.isArray(history.state?.frogTrail)?history.state.frogTrail.filter(v=>views.has(v)):[];
  let openedMatch=false;
  if(!document.body.classList.contains("sender-mode"))appBack.onclick=()=>{
    if(focus){setFocus(false);return}
    const stack=trail();
    const previous=stack.pop()||'home';
    history.replaceState({frogTrail:stack},'','#'+previous);
    navigate(previous,false);
  };
  function navigate(target,write=true){
    if(!views.has(target))target='home';
    if(target==='result'&&window.Scoreboard.game.winner===null)target='match';
    if(target!=='match')setFocus(false);
    const changed=view!==target;
    if(target==='match')openedMatch=true;
    if(changed&&write){
      const stack=target==='home'?[]:[...trail(),view].slice(-40);
      try{history.pushState({frogTrail:stack},'','#'+target);}
      catch{location.hash=target;}
    }
    document.querySelectorAll('dialog[open]').forEach(d=>d.close());
    view=target;
    document.body.dataset.view=target;
    for(const [name,section] of views)section.hidden=name!==target;
    for(const link of document.querySelectorAll('.navigation [data-route]')){
      if(link.dataset.route===target)link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }

    if(changed)window.scrollTo(0,0);
    renderView();
  }
  document.addEventListener('click',event=>{
    const route=event.target.closest('a[data-route]');
    if(!route || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
    event.preventDefault();
    navigate(route.dataset.route);
  });
  const fromLocation=()=>navigate(location.hash.slice(1)||'home',false);
  window.addEventListener('popstate',fromLocation);
  window.addEventListener('hashchange',fromLocation);
  window.addEventListener('app-route',event=>navigate(event.detail));
  byId('mode').onclick=()=>setFocus(!focus);
  byId('arena-camera').onclick=()=>{
    const panel=byId('arena-camera-panel');
    panel.hidden=!panel.hidden;
    byId('arena-camera').setAttribute('aria-expanded',String(!panel.hidden));
  };

  document.addEventListener('keydown',event=>{if(event.key==='Escape' && focus)setFocus(false);});
  function preset(start){
    byId('start').value=String(start);
    navigate('setup');
    byId('start').focus();
  }
  document.querySelectorAll('[data-preset]').forEach(tile=>tile.onclick=()=>preset(tile.dataset.preset));
  const cameraLabels={idle:'Kamera einrichten',setup:'Kalibrierung',ready:'Kamera bereit',hit:'Dart erkannt',
    review:'Treffer prüfen',waiting:'Darts entfernen',checking:'Kamera prüft',error:'Verbindung prüfen'};
  function syncStatus(){
    const secondary=byId('b-camera-state');
    const both=window.dartCameraCount===2;
    const states=both?[statusText,secondary]:[statusText];
    const status=states.sort((a,b)=>{
      const order=['review','error','checking','waiting','hit','ready','setup','idle'];
      return (order.indexOf(a.dataset.state)+10)%10-(order.indexOf(b.dataset.state)+10)%10
    })[0];
    const state=status.dataset.state||'idle';
    chipStatus.dataset.state=state;
    const slot=status===secondary?'B':'A';
    const other=status===secondary?statusText:secondary;
    const otherReady=both&&['hit','ready'].includes(other.dataset.state);
    let label=cameraLabels[state]||cameraLabels.idle;
    if(state==='checking')label=/verbinden/i.test(status.textContent)?'Verbindet …':
      /position|kalibrier/i.test(status.textContent)?'Kalibrierung':'Scheibenprüfung';
    if(state==='error')label=/unterbrochen|Standbild|Verbindung|Analysebild/.test(status.textContent)?'Verbindung prüfen':'Kamera prüfen';
    if(both&&['checking','error'].includes(state))label=slot+' · '+label;
    if(otherReady&&state==='ready')label='A + B bereit';
    chipStatus.querySelector('b').textContent=label;
    chipStatus.title=both?'A · '+statusText.textContent+' / B · '+secondary.textContent:status.textContent;
  }
  new MutationObserver(syncStatus).observe(statusText,{attributes:true,childList:true,subtree:true,characterData:true});
  new MutationObserver(syncStatus).observe(byId('b-camera-state'),{attributes:true,childList:true});
  window.addEventListener('camera-count',syncStatus);
  syncStatus();
  motion.checked=storageGet(motionKey)!=='off';
  function syncMotion(){
    document.body.classList.toggle('no-motion',!motion.checked||mediaMotion.matches);
  }
  motion.onchange=()=>{storageSet(motionKey,motion.checked?'on':'off');syncMotion();};
  mediaMotion.addEventListener?.('change',syncMotion);
  syncMotion();

  function metric(label,value){
    const block=make('div',undefined,'metric');
    block.append(make('small',label),make('strong',value,'metric-value'));
    return block;
  }
  function matchList(element,records,limit=6){
    element.replaceChildren();
    if(!records.length){element.append(make('p','Abgeschlossene Matches erscheinen hier.','empty-state'));return;}
    const date=new Intl.DateTimeFormat('de-DE',{day:'numeric',month:'short',year:'numeric'});
    records.slice(0,limit).forEach(record=>{
      const row=make('div',undefined,'result-row'), info=make('span');
      info.append(make('b',record.names.join(' · ')),
        make('small',(DartGame.practiceNames[record.mode]||(record.mode==='segment'?'Segmenttraining':record.mode==='football'?'Fußball-Darts':record.start))+' · '+date.format(new Date(record.savedAt))));
      row.append(info,make('span',record.mode==='segment'?'Training abgeschlossen':record.winners?.length>1?'Gleichstand: '+record.winners.map(i=>record.names[i]).join(' & '):record.names[record.winner]+' gewinnt'));
      element.append(row);
    });
  }
  function renderHome(){
    const match=window.Scoreboard.game;
    const rounds=archive.filter(m=>!m.mode||m.mode==='x01')
      .map(m=>m.stats[m.names.findIndex(n=>profileName.test(n))]).filter(s=>s?.darts>0);
    const sum=k=>rounds.reduce((a,s)=>a+(Number(s[k])||0),0);
    const summary=byId('form-summary');
    summary.replaceChildren(metric('3-Dart-Average',rounds.length?number(3*sum('points')/sum('darts')):'–'),
      metric('Beste Aufnahme',rounds.length?rounds.reduce((n,s)=>Math.max(n,s.high||0),0):'–'),
      metric('Checkoutquote',sum('chances')?number(100*sum('finishes')/sum('chances'))+' %':'–'),
      metric('Matches',rounds.length));
    const series=rounds.slice(0,10).reverse();
    if(series.length>1){
      const trend=make('a',undefined,'trend');
      trend.href='#stats';trend.dataset.route='stats';
      trend.append(make('small','Ø der letzten '+series.length+' Matches'));
      const bars=make('span'),peak=Math.max(1,...series.map(s=>s.points/s.darts));
      for(const s of series){
        const b=make('i');b.style.height=Math.max(3,100*s.points/s.darts/peak)+'%';
        b.title=number(s.points*3/s.darts);bars.append(b);
      }
      trend.append(bars);summary.append(trend);
    }
    const resume=byId('resume-match');
    resume.hidden=!window.DuoDarts?.pending&&!openedMatch&&match.winner===null&&!window.Scoreboard.actions.length&&!match.config.mode;
    resume.textContent=match.winner===null?'Partie fortsetzen →':'Ergebnis ansehen →';
    resume.dataset.route=match.winner===null||match.config.mode==='segment'?'match':'result';
    resume.href='#'+resume.dataset.route;
    const area=byId('home-matches'), last=archive[0];
    area.replaceChildren();
    if(!last){area.append(make('p','Noch kein Spiel abgeschlossen.','muted'));return;}
    const link=make('button',undefined,'last');
    link.onclick=()=>{CrazyStats.focusSession(last.id);navigate('stats')};
    last.names.forEach((name,i)=>{
      const s=last.stats[i],row=make('span');
      row.append(make('b',name),make('strong',last.goals?.[i]??last.halfScores?.[i]??(last.mode&&last.mode!=='x01'?s.darts+' Darts':last.legs?.[i]??'–')),make('small',last.mode&&last.mode!=='x01'?last.mode==='football'?'Tore':last.mode==='halfit'?'Punkte':'Training':s.darts?number(s.average)+' AVG':'–'));
      if(last.winners?last.winners.includes(i):last.winner===i)row.className='won';
      link.append(row)
    });
    area.append(link);
  }
  function renderProfile(){
    const matches=archive.filter(item=>(!item.mode||item.mode==='x01')&&item.names.some(name=>profileName.test(name)));
    const portfolio=matches.map(item=>item.stats[item.names.findIndex(name=>profileName.test(name))]);
    const avg=portfolio.reduce((sum,item)=>sum+item.points,0)*3/(portfolio.reduce((sum,item)=>sum+item.darts,0)||1);
    const wins=matches.filter(item=>profileName.test(item.names[item.winner])).length;
    const best=Math.max(0,...portfolio.map(item=>item.high));
    const outs=portfolio.reduce((sum,item)=>sum+item.finishes,0), chances=portfolio.reduce((sum,item)=>sum+item.chances,0);
    byId('profile-metrics').replaceChildren(metric('Matches',matches.length),metric('Siege · Niederlagen',wins+' · '+(matches.length-wins)),
      metric('3-Dart-Average',portfolio.length?number(avg):'–'),metric('Beste Aufnahme',best||'–'),
      metric('Checkoutquote',chances?number(outs*100/chances)+' %':'–'));
    matchList(byId('profile-history'),matches,12);
  }
  function renderView(){
    if(view==='home')renderHome();
    if(view==='profile')renderProfile();
    if(view==='stats')window.CrazyStats?.render(archive);
  }
  function celebrate(kind){
    if(view!=='match'||focus||!motion.checked||mediaMotion.matches||window.Scoreboard.game.config.mode)return;
    const match=window.Scoreboard.game;
    if(kind==='hit'){
      const chips=byId('darts').children;
      chips[match.hits.length-1]?.classList.add('dart-pop');
    }
    if(kind!=='hit')return;
    let title='', major=false;
    if(cameraFinish()&&match.hits.some(awaitingReview))return;
    if(match.winner!==null){title='MATCH GEWONNEN';major=true;}
    else if(match.legWinner!==null){title=match.setWinner!==null?'SATZ GEWONNEN':'CHECKOUT · LEG GEWONNEN';major=true;}
    else if(match.hits.length===3 && !match.bust){
      const points=match.live.points;
      const name=match.config.names[match.player];
      const past=archive.flatMap(record=>record.stats.filter((_,i)=>record.names[i]===name));
      const priorBest=Math.max(0,...past.map(stat=>stat.high),...match.rows.filter(row=>row.player===match.player).map(row=>row.points));
      if(points===180){title='180';major=true;}
      else if(priorBest>0 && points>priorBest)title=points+' · NEUER REKORD';
      else if(points>=140)title=points+' · 140+';
      else if(points>=100)title=points+' · 100+';
    }
    if(match.live?.checkout>=100)title+=' · HIGH FINISH '+match.live.checkout;
    if(!title)return;
    const flash=byId('visit-flash');
    clearTimeout(animationTimer);
    flash.textContent=title;
    flash.classList.toggle('major',major);
    flash.hidden=false;
    animationTimer=setTimeout(()=>{flash.hidden=true;},1250);
  }
  window.addEventListener('score-render',event=>{
    if(event.detail!=='hit'&&event.detail!=='end'){
      clearTimeout(animationTimer);byId('visit-flash').hidden=true;
    }
    celebrate(event.detail);
    updateArchive(event.detail);
    renderView();
  });
  updateArchive('load');
  fromLocation();
}

