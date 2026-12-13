'use strict';
const byId=id=>document.getElementById(id);
const readOnly=new URLSearchParams(location.search).get('score')==='1';
const storageKey='dartcounter-match-v3';
const defaultConfig={names:['Spieler 1','Spieler 2'],start:501,legs:3,format:'first',sets:1,doubleIn:false,doubleOut:true};
let config=defaultConfig, actions=[], game=DartGame.play(config,actions), selected=null, undoStack=[];
let revision=0;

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
function commit(updated,message=''){
  try {
    const result=DartGame.play(config,updated);
    undoStack.push(actions);
    actions=updated;game=result;revision++;
    entryStatus(message);
    persist();render();
    return true;
  } catch(error) {
    entryStatus(error.message);
    return false;
  }
}
function locked(){
  return game.hits.length===3 || game.bust || game.legWinner!==null || game.winner!==null;
}
function add(label,source='manuell'){
  const hit=DartGame.parseHit(label);
  if(!hit){entryStatus('Gültig sind z. B. T20, D16, 20, 25, Bull oder 0.');return false;}
  if(locked()){entryStatus('Beende die Aufnahme oder tippe auf einen Dart, um ihn zu korrigieren.');return false;}
  return commit([...actions,{type:'hit',key:DartGame.key(game),label:hit.label,source,id:crypto.randomUUID()}]);
}
function advance(){
  if(!game.hits.length || game.winner!==null)return false;
  return commit([...actions,{type:'end',key:DartGame.key(game)}]);
}
function make(tag,content,className){
  const element=document.createElement(tag);
  if(content!==undefined)element.textContent=content;
  if(className)element.className=className;
  return element;
}
function selectHit(hit){
  selected=hit.id;
  const field=byId('hit');
  field.value=hit.label==='Bull'?'Bull':hit.label;
  entryStatus('');
  renderEntry();
  field.focus();
  field.select();
}
function renderEntry(){
  const target=actions.find(action=>action.id===selected);
  byId('hit-label').textContent=target?'Dart korrigieren · '+target.label:'Dart eingeben';
  byId('submit-hit').textContent=target?'Ersetzen':'Buchen';
  byId('cancel-edit').hidden=!target;
}
function chip(hit){
  const review=hit.source?.startsWith('Kamera · ');
  const style=review?'dart needs-review':'dart';
  if(readOnly)return make('span',hit.label,style);
  const button=make('button',hit.label,style);
  button.type='button';
  button.setAttribute('aria-label',hit.label+(review?', bitte prüfen':'')+' · korrigieren');
  button.title=hit.source || 'Treffer';
  button.onclick=()=>selectHit(hit);
  return button;
}
const number=value=>value.toFixed(2).replace('.',',');
function render(){
  const stats=DartGame.statistics(game);
  const legFormat=config.format==='best'?'Best of '+(config.legs*2-1)+' Legs':'First to '+config.legs+' Legs';
  const title=[config.start,config.doubleIn?'Double In':null,config.doubleOut?'Double Out':'Straight Out',
    config.sets===1?legFormat:legFormat+' pro Satz · First to '+config.sets+' Sätze'].filter(Boolean).join(' · ');
  byId('match').textContent=title+'  |  Leg '+(game.leg+1)+(config.sets>1?' · Satz '+(game.set+1):'');
  byId('players').replaceChildren(...config.names.map((name,i)=>{
    const active=i===game.player && game.winner===null;
    const card=make('article',undefined,active?'player active':'player');
    if(readOnly){
      card.append(make('h2',name),make('strong',game.rest[i]),make('span','Average '+number(stats[i].average),'meta'));
      if(active)card.setAttribute('aria-current','true');
      return card;
    }
    const label=make('span',active?'Am Wurf':'','active-label');
    const legs=config.sets>1?game.legs[i]+' Legs · '+game.sets[i]+' Sätze':game.legs[i]+' Legs';
    card.append(make('h2',name),label,make('strong',game.rest[i]),make('span',legs+' · Ø '+number(stats[i].average),'meta'));
    return card;
  }));
  if(readOnly)return;
  const shown=game.live || game.rows.at(-1);
  byId('visit-label').textContent=(game.live?'Aufnahme · ':shown?'Letzte Aufnahme · ':'Aufnahme')+(shown?config.names[shown.player]:'');
  const shownHits=shown?.hits||[];
  byId('review-status').hidden=readOnly||!shownHits.some(hit=>hit.source?.startsWith('Kamera · '));
  byId('darts').replaceChildren(...Array.from({length:3},(_,i)=>shownHits[i]?chip(shownHits[i]):make('span','–','dart empty')));
  byId('visit-total').textContent=shown?.points||0;
  let message=config.names[game.player]+' · Dart '+(game.hits.length+1)+' von 3';
  if(game.winner!==null) message=config.names[game.winner]+' gewinnt das Match.';
  else if(game.legWinner!==null) message=config.names[game.legWinner]+(game.setWinner!==null?' gewinnt den Satz.':' gewinnt das Leg.')+' Darts herausziehen oder weiter.';
  else if(game.bust) message='Bust · Aufnahme zählt 0. Darts herausziehen oder weiter.';
  else if(game.hits.length===3)message='Drei Darts gebucht. Prüfen, dann herausziehen oder „Aufnahme beenden“ tippen.';
  else if(game.entered[game.player]){
    const route=DartGame.checkout(game.rest[game.player],3-game.hits.length,config.doubleOut);
    if(route.length) message+=' · Checkout '+route.join(' → ');
  }
  byId('game-status').textContent=message;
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
    ['Checkoutquote',s=>s.chances?number(100*s.finishes/s.chances)+' % ('+s.finishes+'/'+s.chances+')':'–'],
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
    row.append(make('span','Leg '+(visit.leg+1)+' · '+config.names[visit.player]),...visit.hits.map(chip),make('strong',visit.bust?'Bust':visit.points));
    return row;
  });
  byId('history').replaceChildren(...(history.length?history:[make('p','Noch keine abgeschlossene Aufnahme.')]));
  byId('miss').disabled=locked();
  byId('undo').disabled=!undoStack.length&&!actions.length;
  byId('next').disabled=!game.hits.length||game.winner!==null;
  byId('next').textContent=game.legWinner!==null?'Nächstes Leg':'Aufnahme beenden';
  renderEntry();
}

byId('manual').onsubmit=event=>{
  event.preventDefault();
  const field=byId('hit'), hit=DartGame.parseHit(field.value);
  if(!hit){entryStatus('Gültig sind z. B. T20, D16, 20, 25, Bull oder 0.');return;}
  if(selected){
    const corrected=actions.map(action=>action.id===selected?{...action,label:hit.label,source:'korrigiert'}:action);
    if(!commit(corrected,'Treffer korrigiert. Punkte und Statistiken wurden neu berechnet.'))return;
    selected=null;
  }else if(!add(hit.label))return;
  field.value='';
  renderEntry();
};
byId('cancel-edit').onclick=()=>{selected=null;byId('hit').value='';renderEntry();entryStatus('');};
byId('miss').onclick=()=>add('0');
byId('undo').onclick=()=>{
  const updated=undoStack.pop() || actions.slice(0,-1);
  try{
    game=DartGame.play(config,updated);
    actions=updated;selected=null;byId('hit').value='';revision++;
    entryStatus('Letzten Schritt rückgängig gemacht.');
    persist();render();
  } catch(error) {entryStatus(error.message);}
};
byId('next').onclick=()=>{
  if(advance())window.dispatchEvent(new Event('manual-advance'));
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
function settings(){
  byId('start').value=config.start;
  byId('names').value=config.names.join('\n');
  byId('format').value=config.format||'first';
  byId('legs').value=config.format==='best'?config.legs*2-1:config.legs;
  renderFormat();
  byId('sets').value=config.sets;
  byId('in-rule').value=config.doubleIn?'double':'straight';
  byId('out-rule').value=config.doubleOut?'double':'straight';
}
byId('settings').onsubmit=event=>{
  event.preventDefault();
  const names=byId('names').value.split('\n').map(name=>name.trim().slice(0,30)).filter(Boolean);
  if(names.length<1 || names.length>4){entryStatus('Gib einen bis vier Spielernamen ein, jeweils in einer Zeile.');return;}
  if(actions.length && !confirm('Laufendes Match zurücksetzen und neu starten?'))return;
  const format=byId('format').value, count=Number(byId('legs').value);
  config={names,start:Number(byId('start').value),format,legs:format==='best'?(count+1)/2:count,sets:Number(byId('sets').value),
    doubleIn:byId('in-rule').value==='double',doubleOut:byId('out-rule').value==='double'};
  actions=[];undoStack=[];selected=null;byId('hit').value='';game=DartGame.play(config,actions);revision++;
  entryStatus('Neues Match gestartet.');
  persist();render();
  window.dispatchEvent(new Event('manual-advance'));
  byId('settings-panel').open=false;
};
byId('mode').onclick=()=>{
  const clean=document.body.classList.toggle('clean');
  byId('mode').textContent=clean?'Kamera und Einstellungen':'Nur Spielstand';
};
if(readOnly){document.body.classList.add('read-only');document.title='Dartcounter · Live-Score';}
window.Scoreboard={get game(){return game;},get revision(){return revision;},locked,add,advance};
settings();render();
