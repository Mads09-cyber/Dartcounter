'use strict';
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
      start:match.config.start,legs:[...match.totalLegs],sets:[...match.sets],stats:DartGame.statistics(match)};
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
  function navigate(target,write=true){
    if(!views.has(target))target='home';
    if(target!=='match')setFocus(false);
    const changed=view!==target;
    view=target;
    document.body.dataset.view=target;
    for(const [name,section] of views)section.hidden=name!==target;
    for(const link of document.querySelectorAll('.navigation [data-route]')){
      if(link.dataset.route===target)link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    if(write && location.hash!=='#'+target)window.history.pushState(null,'','#'+target);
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
  byId('quick-start').onclick=()=>{
    byId('start').value='501';
    navigate('setup');
    byId('settings').requestSubmit();
  };
  document.querySelectorAll('[data-preset]').forEach(tile=>tile.onclick=()=>preset(tile.dataset.preset));
  const cameraLabels={idle:'Kamera einrichten',setup:'Kalibrierung',ready:'Erkennung bereit',hit:'Dart erkannt',
    review:'Treffer prüfen',waiting:'Darts entfernen',checking:'Trefferprüfung',error:'Kamera prüfen'};
  function syncStatus(){
    const state=statusText.dataset.state||'idle';
    chipStatus.dataset.state=state;
    chipStatus.querySelector('b').textContent=cameraLabels[state]||cameraLabels.idle;
    chipStatus.title=statusText.textContent;
  }
  new MutationObserver(syncStatus).observe(statusText,{attributes:true,childList:true,subtree:true,characterData:true});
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
        make('small',record.start+' · '+date.format(new Date(record.savedAt))));
      row.append(info,make('span',record.names[record.winner]+' gewinnt'));
      element.append(row);
    });
  }
  function renderHome(){
    const match=window.Scoreboard.game;
    byId('resume-match').textContent=window.Scoreboard.actions.length&&match.winner===null?'Match fortsetzen':'Match öffnen';
    matchList(byId('home-matches'),archive,3);
    const portfolio=archive.flatMap(item=>item.stats.filter((_,i)=>profileName.test(item.names[i])));
    const index=match.config.names.findIndex(name=>profileName.test(name));
    if(index>=0){
      const live=DartGame.statistics(match)[index];
      if(live.darts)portfolio.push(live);
    }
    const card=byId('home-record');
    const record=Math.max(0,...portfolio.map(entry=>entry.high));
    card.replaceChildren(record?make('strong',record):make('p','Noch keine Aufnahme für Crazyfrog.','empty-state'));
    if(record)card.append(make('small','Höchste Aufnahme · Crazyfrog'));
  }
  function renderProfile(){
    const matches=archive.filter(item=>item.names.some(name=>profileName.test(name)));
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
  function graph(parent,w,h,className,label){
    const canvas=make('canvas',undefined,className);
    canvas.width=w*2;canvas.height=h*2;
    canvas.setAttribute('role','img');canvas.setAttribute('aria-label',label);
    parent.replaceChildren(canvas);
    const ctx=canvas.getContext('2d');
    ctx.scale(2,2);
    return ctx;
  }
  function drawAverage(visits){
    const target=byId('average-chart');
    if(!visits.length){target.replaceChildren(make('p','Nach der ersten abgeschlossenen Aufnahme erscheint hier der Verlauf.','empty-state'));return;}
    const points=visits.map(visit=>visit.points*3/visit.hits.length);
    const width=460,height=195,pad=30;
    const ctx=graph(target,width,height,'chart','3-Dart-Average je Aufnahme: '+points.map(number).join(', '));
    const ceiling=Math.max(60,Math.ceil(Math.max(...points)/30)*30);
    ctx.font='11px system-ui';ctx.textBaseline='middle';
    for(let i=0;i<4;i++){
      const y=15+i*49;
      ctx.fillStyle='#a0aec0';ctx.fillText(String(Math.round(ceiling*(1-i/3))),0,y);
      ctx.strokeStyle='#293446';ctx.beginPath();ctx.moveTo(pad,y);ctx.lineTo(width-12,y);ctx.stroke();
    }
    const positions=points.map((value,i)=>[points.length===1?width/2:pad+i*(width-pad-12)/(points.length-1),162-value*147/ceiling]);
    ctx.strokeStyle='#bef264';ctx.lineWidth=2;ctx.beginPath();
    positions.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
    ctx.stroke();
    ctx.fillStyle='#bef264';
    positions.forEach(([x,y])=>{ctx.beginPath();ctx.arc(x,y,3.2,0,Math.PI*2);ctx.fill();});
    ctx.fillStyle='#a0aec0';ctx.fillText('Aufnahme 1',pad,182);
    if(points.length>1){ctx.textAlign='right';ctx.fillText('Aufnahme '+points.length,width-12,182);}
  }
  function drawBoard(hits){
    const target=byId('hit-chart');
    const indexed=new Map(window.Scoreboard.actions.filter(action=>action.position).map(action=>[action.id,action.position]));
    const hitsOnMap=hits.filter(hit=>indexed.has(hit.id)).map(hit=>indexed.get(hit.id));
    if(!hitsOnMap.length){target.replaceChildren(make('p','Sobald die Kamera Treffer mit Position bucht, erscheinen sie hier.','empty-state'));return;}
    const ctx=graph(target,260,260,'chart board-chart',hitsOnMap.length+' Kameratreffer auf der Dartscheibe');
    ctx.translate(130,130);
    ctx.scale(.62,.62);
    for(let i=0;i<20;i++){
      const angle=(i-.5)*Math.PI/10-Math.PI/2;
      ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,170,angle,angle+Math.PI/10);ctx.closePath();
      ctx.fillStyle=i%2?'#253144':'#17202f';ctx.fill();
      ctx.strokeStyle='#435369';ctx.lineWidth=1;ctx.stroke();
    }
    for(const ring of [6.35,15.9,99,107,162,170]){
      ctx.beginPath();ctx.arc(0,0,ring,0,2*Math.PI);ctx.stroke();
    }
    const sectors=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
    ctx.font='12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#a0aec0';
    sectors.forEach((value,i)=>ctx.fillText(value,184*Math.sin(i*Math.PI/10),-184*Math.cos(i*Math.PI/10)));
    for(const [x,y] of hitsOnMap){
      const glow=ctx.createRadialGradient(x,y,0,x,y,17);
      glow.addColorStop(0,'#bef2649d');glow.addColorStop(1,'#bef26400');
      ctx.fillStyle=glow;ctx.beginPath();ctx.arc(x,y,17,0,2*Math.PI);ctx.fill();
      ctx.fillStyle='#e7ffbd';ctx.beginPath();ctx.arc(x,y,2,0,2*Math.PI);ctx.fill();
    }
    target.append(make('p',hitsOnMap.length+' Kameratreffer mit Position','muted chart-caption'));
  }
  function breakdown(hits){
    const target=byId('field-breakdown'), counts=new Map();
    for(const hit of hits)counts.set(hit.label,(counts.get(hit.label)||0)+1);
    target.replaceChildren(make('h2','Trefferverteilung'));
    if(!hits.length){target.append(make('p','Gebuchte Darts erscheinen hier.','empty-state'));return;}
    const ranked=[...counts].sort((a,b)=>b[1]-a[1]);
    for(const [label,count] of ranked.slice(0,10)){
      const row=make('div',undefined,'bar-row'), track=make('span',undefined,'bar-track'), fill=make('i');
      fill.style.width=(100*count/ranked[0][1])+'%';
      track.append(fill);row.append(make('span',label==='0'?'Fehlwurf':label),track,make('b',count));target.append(row);
    }
  }
  function renderStats(){
    const match=window.Scoreboard.game, user=byId('stats-player');
    const prior=user.value||'0';
    user.replaceChildren(...match.config.names.map((name,i)=>new Option(name,String(i))));
    user.value=Number(prior)<match.config.names.length?prior:'0';
    const index=Number(user.value);
    const player=DartGame.statistics(match)[index];
    const visits=match.rows.filter(visit=>visit.player===index);
    const current=match.live?.player===index?[match.live]:[];
    const hits=[...visits,...current].flatMap(visit=>visit.hits);
    byId('stats-highlights').replaceChildren(metric('3-Dart-Average',player.darts?number(player.average):'–'),
      metric('First 9',player.firstDarts?number(player.firstNine):'–'),metric('Höchste Aufnahme',player.high||'–'),
      metric('Höchstes Checkout',player.bestOut||'–'));
    drawAverage(visits);drawBoard(hits);breakdown(hits);
    matchList(byId('archive-matches'),archive,12);
  }
  byId('stats-player').onchange=renderStats;
  function renderView(){
    if(view==='home')renderHome();
    if(view==='profile')renderProfile();
    if(view==='stats')renderStats();
  }
  function celebrate(kind){
    if(view!=='match'||focus||!motion.checked||mediaMotion.matches)return;
    const match=window.Scoreboard.game;
    if(kind==='hit'){
      const chips=byId('darts').children;
      chips[match.hits.length-1]?.classList.add('dart-pop');
    }
    if(kind!=='hit')return;
    let title='', major=false;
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
    if(!title)return;
    const flash=byId('visit-flash');
    clearTimeout(animationTimer);
    flash.textContent=title;
    flash.classList.toggle('major',major);
    flash.hidden=false;
    animationTimer=setTimeout(()=>{flash.hidden=true;},1250);
  }
  window.addEventListener('score-render',event=>{
    if(event.detail!=='hit'){
      clearTimeout(animationTimer);byId('visit-flash').hidden=true;
    }
    celebrate(event.detail);
    updateArchive(event.detail);
    renderView();
  });
  updateArchive('load');
  fromLocation();
}
