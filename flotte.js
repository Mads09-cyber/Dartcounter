// CRAZYFROG • Schiffe versenken. A private game, separate from the match log.
(()=>{
'use strict';
const ring=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
const sizes=[3,2,1], colors=['Blau','Rot'], ships=['Kreuzer','Zerstörer','U-Boot'];
const pick=list=>list[Math.floor(Math.random()*list.length)];
const span=(n,k)=>Array.from({length:k},(_,i)=>ring[(ring.indexOf(n)+i)%20]);
const fits=(fleet,part)=>part.every(n=>!fleet.flat().includes(n));
function randomFleet(){
 const result=[];
 for(const k of sizes)result.push(pick(ring.map(n=>span(n,k)).filter(part=>fits(result,part))));
 return result;
}
const field=label=>{
 const s=window.DartGame.parseHit(label)?.label;
 return !s?null:s==='Bull'||s==='25'?25:Number(s.replace(/^[DT]/,''));
};
function resolveShot(target,seen,n,seed){
 if(n===null)return {kind:'unknown',text:'Feld unklar'};
 if(n===0)return {kind:'miss',text:'Fehlwurf'};
 if(n===25){
   const hidden=target.flat().filter(x=>!seen.has(x));
   const possible=ring.map(x=>span(x,3)).filter(zone=>zone.some(x=>hidden.includes(x)));
   return {kind:'radar',text:'Radar aktiviert',zone:possible[Math.floor(seed*possible.length)]};
 }
 if(seen.has(n))return {kind:'repeat',text:'Schon beschossen'};
 seen.add(n);
 const i=target.findIndex(part=>part.includes(n));
 if(i<0)return {kind:'water',text:'Wasser'};
 return target[i].every(x=>seen.has(x))?{kind:'sunk',text:ships[i]+' versenkt'}:{kind:'hit',text:'Schiff getroffen'};
}
// Replay keeps corrections, radar hints and undo deterministic.
function play(fleets,visits){
 const seen=[new Set(),new Set()],radar=[null,null],events=[];
 let winner=null;
 for(const [j,shots] of visits.entries()){
   const p=j%2,target=fleets[1-p],results=[];
   events.push(results);
   for(const shot of shots){
     const result=resolveShot(target,seen[p],shot.n,shot.seed);
     results.push({...shot,...result});
     if(result.zone)radar[p]=result.zone;
     if(radar[p]&&!radar[p].some(x=>target.flat().includes(x)&&!seen[p].has(x)))radar[p]=null;
     if(target.flat().every(n=>seen[p].has(n))){winner=p;break;}
   }
   if(winner!==null)break;
 }
 return {seen,radar,winner,events};
}
if(typeof module!=='undefined'){module.exports={play,randomFleet,field,span,ring,fits};return;}
const anchor=document.getElementById('choose-segment');
if(!anchor||!window.DuoDarts||document.getElementById('choose-fleet'))return;
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const emblem='<svg viewBox="0 0 32 32" width="36" height="36" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round"><path d="M4 16l12-5 12 5-4 8-8-3-8 3zM16 12v9M9 13V7h14v6M16 7V3h5M3 28q4 2 7 0t6 0 6 0 7 0"/></svg>';
anchor.insertAdjacentHTML('afterend','<button id="choose-fleet" type="button" class="mode-tile" style="grid-column:1/-1;min-height:0"><span class="icon">'+emblem+'</span><span class="mode-title">Schiffe versenken</span><span class="mode-caption">2 Spieler · 3 Schiffe · Bull aktiviert das Radar</span></button>');
const dlg=document.createElement('dialog');
dlg.id='cf-fleet';dlg.setAttribute('aria-label','Schiffe versenken');
document.body.append(dlg);
const $=s=>dlg.querySelector(s);
let names=['Mads','Luuk'],fleets,visits,phase,placer,editing,overlay,auto,epoch=0,timer;
let audio=true,spoken=null,soundHint='';
function stopVoice(){
 if(spoken){spoken=null;window.speechSynthesis?.cancel();}
}
function say(text){
 if(!audio||!dlg.open)return;
 const failed=()=>{soundHint='Deutsche Sprachausgabe nicht verfügbar. Ansagen erscheinen als Text.';if($('.soundhint'))$('.soundhint').textContent=soundHint;};
 try{
   const synth=window.speechSynthesis;
   if(!synth||!window.SpeechSynthesisUtterance)return failed();
   stopVoice();
   const line=new SpeechSynthesisUtterance(text);
   const voices=synth.getVoices().filter(v=>/^de[-_]/i.test(v.lang));
   const voice=voices.find(v=>v.localService&&/stefan|martin|conrad|markus|yannick|hans/i.test(v.name))||voices.find(v=>v.localService)||voices[0];
   if(voice)line.voice=voice;
   line.lang='de-DE';line.rate=.99;line.pitch=.84;
   line.onend=()=>{if(spoken===line)spoken=null;};
   line.onerror=()=>{if(spoken===line){spoken=null;failed();}};
   spoken=line;synth.speak(line);
 }catch{failed();}
}
const turn=()=>'flotte-'+epoch;
const current=()=>visits.at(-1),player=()=>(visits.length-1)%2;
const state=()=>play(fleets,visits);
const pending=()=>current().findIndex(s=>s.n===null);
const full=()=>current().length===3;
const canShoot=()=>phase==='play'&&!overlay&&editing<0&&!full();
const cams=new Map(),clears=new Set();
const enabled=id=>id==='A'||(id==='B'&&window.dartCameraCount!==1);
const live=()=>[...cams].filter(([id,t])=>enabled(id)&&performance.now()-t<1800).map(([id])=>id).sort();
function sync(){window.dispatchEvent(new Event('camera-test-change'));}
function invalidate(){epoch++;fusion.reset();clears.clear();}
function shot(n,camera=false,ids=[]){
 if(phase!=='play'||overlay)return false;
 const correction=editing>=0;
 if(correction){
   current()[editing]={...current()[editing],n};
   editing=-1;invalidate();
 }else{
   if(!canShoot())return false;
   current().push({n,seed:Math.random(),camera,ids});
   clears.clear();
 }
 const s=state(),last=s.events.at(-1).at(-1);
 if(s.winner!==null){
   current().length=s.events.at(-1).length;
   phase='win';
 }else if(full()&&pending()>=0)editing=pending();
 render();
 if(correction)stopVoice();
 if(!correction&&last.kind!=='unknown')say(phase==='win'?'Schiff versenkt! '+colors[player()]+' gewinnt!':last.text+'!');
 return true;
}
function next(manual){
 if(phase!=='play'||!full()||pending()>=0||editing>=0||overlay)return;
 const used=auto&&current().some(x=>x.camera);
 visits.push([]);invalidate();render();
 if(used&&manual)window.dispatchEvent(new Event('camera-manual-clear'));
}
const fusion=window.DartFusion({turn,resolve:window.FrogPrecision?.resolve,commit(label,source,pos,detail){
 if(!canShoot()||detail.turn!==turn()||!auto)return false;
 const {picked,readings}=detail;
 const odds=new Map();
 for(const o of picked.odds||[]){
   const n=field(o.label);
   if(n!==null&&Number.isFinite(o.share))odds.set(n,(odds.get(n)||0)+o.share);
 }
 const top=[...odds].sort((a,b)=>b[1]-a[1])[0];
 const conflict=readings.length>1&&!picked.joint&&field(readings[0].label)!==field(readings[1].label);
 const n=conflict?null:top?(top[1]>.5?top[0]:null):picked.confirmation||picked.certainty<=.5?null:field(label);
 return shot(n,true,readings.map(r=>r.shotId));
}});
const input={
 turn,testing:false,learning:false,
 get hold(){return !auto||!canShoot();},
 get watchClear(){return phase==='play'&&auto&&current().length>0;},
 feed(id,ready){if(ready&&enabled(id))cams.set(id,performance.now());else{cams.delete(id);clears.delete(id);}},
 disconnect(id){cams.delete(id);clears.delete(id);fusion.disconnect(id);},
 hit(id,h){
   if(h.turn!==turn()||this.hold||!enabled(id)||!live().includes(id))return;
   fusion.setActive(live());fusion.submit({...h,camera:id},performance.now());
 },
 knock(id,event){
   if(event.turn!==turn()||this.hold||!enabled(id))return false;
   let changed=false;
   for(const s of current())if(s.camera&&s.ids.some(k=>k&&event.shotIds.includes(k))){s.n=event.automatic?0:null;changed=true;}
   if(changed)render();
   return changed;
 },
 occupied(id){clears.delete(id);},
 clear(id,removed,token){
   if(!auto||phase!=='play'||token!==turn()||!enabled(id)||!full()||!removed)return;
   clears.add(id);
   const ids=live();
   if(ids.length&&ids.every(k=>clears.has(k))&&current().some(s=>s.camera))next(false);
 }
};
function camLabel(){
 const ids=live();
 return !auto?'Manuelle Eingabe':ids.length?'Kamera '+ids.join(' + '):'Keine Kamera bereit · Felder antippen';
}
function tick(){
 if(!dlg.open)return;
 fusion.setActive(live());fusion.flush(performance.now());
 const el=$('.cameras');
 if(el&&el.textContent!==camLabel())el.textContent=camLabel();
}

const btn=(a,t,cls='',disabled=false)=>'<button type="button" class="'+cls+'" data-act="'+a+'" '+(disabled?'disabled':'')+'>'+t+'</button>';
const color=p=>p?'#ff7b82':'#67caff';
const label=p=>'<strong style="color:'+color(p)+'">'+esc(names[p])+'</strong>';
const polar=(i,r)=>[200+r*Math.sin(i*Math.PI/10),200-r*Math.cos(i*Math.PI/10)].map(v=>v.toFixed(2)).join(' ');
function wedge(i,r,R){
 return 'M'+polar(i-.5,r)+'L'+polar(i-.5,R)+'A'+R+' '+R+' 0 0 1 '+polar(i+.5,R)+'L'+polar(i+.5,r)+'A'+r+' '+r+' 0 0 0 '+polar(i-.5,r)+'Z';
}
// One native button handles the entire board. Use viewport coordinates on both
// sides so scrolling, zooming and devicePixelRatio do not change the sector.
function sectorAt(el,x,y){
 const rect=el.getBoundingClientRect();
 const edge=Math.min(rect.width,rect.height);
 if(!(edge>0)||!Number.isFinite(x)||!Number.isFinite(y))return null;
 const dx=(x-rect.left-rect.width/2)*400/edge;
 const dy=(y-rect.top-rect.height/2)*400/edge;
 const r=Math.hypot(dx,dy);
 if(r>200)return null;
 if(r<=27)return 25;
 return ring[(Math.round(Math.atan2(dx,-dy)*10/Math.PI)+20)%20];
}
let keypad=false;
function board(placed,seen=new Set(),zone=[],setup=false,locked=false){
 const parts=placed.flat();
 const keys=[];
 const svg='<svg class="sea" viewBox="0 0 400 400" aria-hidden="true" focusable="false"><circle cx="200" cy="200" r="199" fill="#11171c"/>'+
 ring.map((n,i)=>{
   const known=setup?parts.includes(n):seen.has(n),hot=zone?.includes(n)&&!known;
   const hit=known&&parts.includes(n);
   const desc=known?(setup?'platziert':hit?'Treffer':'Wasser'):hot?'Radar':'offen';
   const fill=known?(setup?color(placer):hit?'#ff9651':'#359ee6'):hot?'#bdf856':i%2?'#ced5ce':'#252c30';
   const mark=known?(setup?'●':hit?'×':'≈'):hot?'?':'';
   const p=polar(i,178).split(' '),m=polar(i,74).split(' ');
   const keyState=known?(setup?'placed':hit?'hit':'water'):hot?'radar':'';
   keys[n]='<button type="button" class="'+keyState+'" data-n="'+n+'" aria-label="'+n+' · '+desc+'" '+(locked?'disabled':'')+'>'+n+'</button>';
   return '<g><path d="'+wedge(i,27,156)+'" fill="'+fill+'" stroke="#0c1419" stroke-width="1.5"/>'+
    [92,146].map(r=>'<path d="'+wedge(i,r,r+10)+'" fill="'+(known||hot?'#0c182244':i%2?'#2a9e77':'#d45651')+'"/>').join('')+
    '<text x="'+p[0]+'" y="'+p[1]+'" fill="'+(known||hot?fill:'#fff')+'">'+n+'</text><text x="'+m[0]+'" y="'+m[1]+'" fill="#0c1519">'+mark+'</text></g>';
 }).join('')+'<circle cx="200" cy="200" r="27" fill="#278561" stroke="#111"/><circle cx="200" cy="200" r="12" fill="#e05b53"/></svg>';
 const pad='<div class="fleetkeys" role="group" aria-label="Zahlenfeld">'+keys.join('')+'</div>';
 const disc=locked?'<div class="fleetdisc">'+svg+'</div>':
   '<button type="button" class="fleetdisc" data-act="aim" aria-label="Dartscheibe · Feld antippen oder mit Enter zum Zahlenfeld">'+svg+'</button>';
 return '<div class="fleetpicker">'+(keypad?pad:disc)+btn('picker',keypad?'Scheibe anzeigen':'Zahlenfeld anzeigen','ghost')+'</div>';
}
function fleetCard(p,s){
 const seen=s.seen[1-p],active=p===player();
 return '<div class="fleetCard" style="--team:'+color(p)+';border-color:'+(active?color(p):'var(--line)')+'"><div>'+label(p)+'<small>'+colors[p]+'</small></div><div class="boats">'+fleets[p].map((ship,i)=>{
   const health=ship.filter(n=>!seen.has(n)).length;
   return '<span aria-label="'+ships[i]+' · '+health+' von '+ship.length+'" style="opacity:'+(health?1:.53)+'"><svg viewBox="0 0 52 22" width="46" height="19" aria-hidden="true" fill="currentColor"><path d="'+['M1 12H51L43 20H8ZM9 11V7H16V2H24V7H34V9H46V11Z','M5 12H47L39 20H11ZM15 11V5H30V8H38V11Z','M9 10Q2 14 9 19H37Q49 15 37 10H27V4H32V1H23V10Z'][i]+'"/></svg><span>'+ship.map((_,j)=>'<i class="'+(j<health?'intact':'broken')+'"></i>').join('')+'</span></span>';
 }).join('')+'</div></div>';
}
const rules='<details><summary>So spielt ihr</summary><p>Versteckt nacheinander einen Kreuzer, einen Zerstörer und ein U-Boot. Tippt die erste Zahl an. Die weiteren Felder folgen im Uhrzeigersinn. Schiffe dürfen sich berühren, aber nicht überschneiden.</p><p>Blau beginnt. Werft abwechselnd je drei Darts. Die Scheibe zeigt eure bisherigen Schüsse auf den Gegner. Einfach, Doppel und Triple zählen gleich. Wasser, Wiederholungen und Fehlwürfe verbrauchen jeweils einen Dart.</p><p>25 und Bull zeigen drei grüne Felder mit mindestens einem ungetroffenen Schiffsteil. Der Hinweis verschwindet nach einem Treffer auf den letzten dort versteckten Teil oder wird beim nächsten Radar ersetzt. Wer alle sechs gegnerischen Felder trifft, gewinnt sofort.</p><p>Tippt direkt auf die Scheibe oder öffnet das Zahlenfeld. Die Kamera ist optional. Ein Fragezeichen klärt ihr nach dem dritten Dart. Zum Korrigieren einen Wurf und dann das richtige Feld antippen.</p></details>';
function setupPage(){
 return '<div class="intro"><div class="badge">'+emblem+'</div><h2>Flotten aufstellen</h2><p>Versteckt eure Schiffe und trefft alle sechs gegnerischen Felder.</p><div class="pair">'+names.map((name,i)=>'<label style="color:'+color(i)+'">Flotte '+colors[i]+'<input id="cap'+i+'" maxlength="24" autocomplete="off" value="'+esc(name)+'"></label>').join('')+'</div><label class="check"><input type="checkbox" id="auto" '+(auto?'checked':'')+'> Kalibrierte Kameras verwenden</label><small class="cameras">'+camLabel()+'</small><div class="row">'+btn('place','Geheim platzieren','primary')+btn('random','Zufällig starten')+'</div>'+btn('preview','Ansager anhören','ghost')+rules+'</div>';
}
function placePage(){
 const f=fleets[placer],i=f.length;
 return '<div class="layout">'+board(f,undefined,[],true,i===3)+'<div class="side"><h2>'+label(placer)+' · '+colors[placer]+'</h2><p>'+(i<3?'Tippe das erste Feld an. Weiter geht es im Uhrzeigersinn.':'Alle Schiffe platziert.')+'</p>'+
 sizes.map((k,j)=>'<div class="unit '+(j===i?'focus':'')+'">'+ships[j]+'<b>'+(f[j]?f[j].join(' · '):k+(k===1?' Feld':' Felder'))+'</b></div>').join('')+'<small role="alert" class="notice"></small><div class="row">'+btn('back','Zurück','',!i)+btn('shuffle','Mischen')+'</div>'+btn('save','Flotte verstecken','primary',i!==3)+'</div></div>';
}
function matchPage(){
 const s=state(),p=player(),shots=s.events.at(-1),last=shots.at(-1),done=phase==='win',fix=editing>=0;
 const message=done?label(p)+' gewinnt!':fix?'Dart '+(editing+1)+' · Feld wählen':last?last.text:'Feld antippen';
 const hint=done?'Alle drei Schiffe versenkt.':fix?'Feld oder Fehlwurf antippen.':full()?'Darts entfernen · danach wirft '+esc(names[1-p]):'Dart '+(shots.length+1)+' von 3 · '+label(p)+' wirft';
 const zone=s.radar[p];
 return '<div class="layout">'+board(fleets[1-p],s.seen[p],zone,false,done||(!fix&&full()))+'<div class="side"><div class="pair">'+fleetCard(0,s)+fleetCard(1,s)+'</div><div class="feedback" aria-live="polite"><small>Runde '+Math.ceil(visits.length/2)+' · Ziel ist Flotte '+colors[1-p]+'</small><h2 class="'+(last?.kind||'')+'">'+message+'</h2><p>'+hint+'</p></div>'+
 '<div class="row">'+sizes.map((_,i)=>{const a=shots[i];return btn('edit'+i,a?((a.n===25?'Bull':a.n??'?')+'<small>'+({unknown:'Prüfen',hit:'Treffer',sunk:'Versenkt',water:'Wasser',miss:'Daneben',repeat:'Doppelt',radar:'Radar'}[a.kind])+'</small>'):'–','slot '+(a?.kind||'')+(i===editing?' focus':''),!a||done);}).join('')+'</div>'+
 (zone?'<p class="radar">Radar · '+zone.join(' / ')+'</p>':'')+
 (done?'<div class="row">'+btn('undo','Rückgängig')+btn('again','Revanche','primary')+'</div>':
 '<div class="row">'+btn('undo','Rückgängig','',!shots.length&&visits.length===1)+
 (fix||!full()?btn('miss','Fehlwurf'):btn('next',auto&&shots.some(x=>x.camera)?'Darts entfernt':'Weiter','primary'))+'</div>'+
 (fix?btn('drop','Kein Wurf')+(pending()<0?btn('cancel','Abbrechen'):''):btn('radar','25 / Bull · Radar','ghost',full()))+
 '<small class="cameras">'+camLabel()+'</small>')+'</div></div>';
}
function render(){
 let page='';
 if(overlay)page='<div class="intro"><h2>Spiel beenden?</h2><p>Diese Seeschlacht wird nicht gespeichert.</p><div class="row">'+btn('resume','Weiterspielen','primary')+btn('quit','Beenden')+'</div></div>';
 else if(phase==='setup')page=setupPage();
 else if(phase==='handover')page='<div class="intro"><div class="badge">'+emblem+'</div><h2>Tablet an '+label(placer)+' geben</h2><p>Nur '+esc(names[placer])+' darf die nächste Ansicht sehen.</p>'+btn('ready','Ich bin bereit','primary')+'</div>';
 else if(phase==='place')page=placePage();
 else if(phase==='start')page='<div class="intro"><div class="badge">'+emblem+'</div><h2>Beide Flotten versteckt</h2><p>Die Scheibe muss leer sein. '+label(0)+' beginnt.</p>'+btn('start','Spiel starten','primary')+'</div>';
 else page=matchPage();
 dlg.innerHTML='<div class="barfleet"><b>'+emblem+' Schiffe versenken</b>'+btn('voice',audio?'Ton an':'Ton aus')+btn('exit','Schließen')+'</div>'+page+'<small class="soundhint" role="status">'+soundHint+'</small>';
 sync();
}

function reset(){
 invalidate();fleets=[[],[]];visits=[[]];placer=0;editing=-1;overlay=false;phase='setup';stopVoice();
}
function exit(){
 if(phase==='setup'||phase==='win'||overlay){dlg.close();cleanup();return;}
 overlay=true;stopVoice();invalidate();render();
}
function cleanup(){
 if(window.FleetInput!==input)return;
 clearInterval(timer);stopVoice();invalidate();cams.clear();delete window.FleetInput;
 dlg.replaceChildren();sync();
}
document.getElementById('choose-fleet').onclick=()=>{
 if(dlg.open||window.DuoDarts.testing)return;
 reset();keypad=false;auto=true;window.FleetInput=input;
 render();dlg.showModal();timer=setInterval(tick,100);
};
dlg.addEventListener('close',()=>{if(!dlg.open)cleanup();});
dlg.addEventListener('cancel',e=>{e.preventDefault();if(overlay){overlay=false;render();}else exit();});
dlg.addEventListener('input',e=>{
 if(e.target.id==='auto'){auto=e.target.checked;tick();}
});
dlg.addEventListener('click',e=>{
 const el=e.target.closest('button');
 if(!el||el.disabled)return;
 const a=el.dataset.act;
 let n=Number(el.dataset.n);
 if(a==='picker'||(a==='aim'&&e.detail===0&&!e.clientX&&!e.clientY)){
   keypad=!keypad;render();
   if(e.detail===0)($('.fleetkeys button:not(:disabled)')||$('button.fleetdisc')||$('[data-act="picker"]'))?.focus();
   return;
 }
 if(a==='aim'){
   n=sectorAt(el,e.clientX,e.clientY);
   if(n===null||(phase==='place'&&n===25))return;
 }
 if(a==='voice'){
   audio=!audio;el.textContent=audio?'Ton an':'Ton aus';
   if(!audio)stopVoice();else if(phase==='setup')say('Schiff getroffen!');
   return;
 }
 if(a==='exit'||a==='quit')return exit();
 if(a==='resume'){overlay=false;render();return;}
 if(a==='preview'){audio=true;$('[data-act="voice"]').textContent='Ton an';say('Schiff getroffen!');return;}
 if(a==='place'||a==='random'){
   names=colors.map((c,i)=>$('#cap'+i).value.trim()||c);
   if(names[0]===names[1])names=names.map((name,i)=>name+' · '+colors[i]);
   if(a==='random'){fleets=[randomFleet(),randomFleet()];phase='start';}
   else phase='handover';
 }else if(a==='ready')phase='place';
 else if(phase==='place'){
   const f=fleets[placer];
   if(a==='shuffle')fleets[placer]=randomFleet();
   else if(a==='back')f.pop();
   else if(a==='save'&&f.length===3){
     if(placer===0){placer=1;phase='handover';}else phase='start';
   }else if(ring.includes(n)&&f.length<3){
     const piece=span(n,sizes[f.length]);
     if(!fits(f,piece)){$('.notice').textContent='Hier liegt schon ein Schiff.';return;}
     f.push(piece);
   }
 }else if(a==='start'&&phase==='start'){
   phase='play';invalidate();say('Flotte Blau beginnt!');
 }else if(a==='again')reset();
 else if(a==='undo'){
   if(!current().length&&visits.length>1)visits.pop();
   current().pop();phase='play';editing=full()?pending():-1;stopVoice();invalidate();
 }else if(a==='next')return next(true);
 else if(a?.startsWith('edit')){editing=Number(a.slice(4));invalidate();}
 else if(a==='drop'){current().splice(editing,1);editing=-1;invalidate();stopVoice();}
 else if(a==='cancel'){editing=-1;invalidate();}
 else if(a==='miss'||a==='radar'||Number.isFinite(n)){
   if(editing<0&&fusion.waiting())return;
   return shot(a==='miss'?0:a==='radar'?25:n);
 }else return;
 render();
});
const style=document.createElement('style');
style.textContent=`
#cf-fleet{width:min(1080px,99vw);max-width:100vw;max-height:99dvh;background:#0d1114;color:#f5f7f7;padding:clamp(10px,2vw,24px);margin:auto;border-radius:20px;overscroll-behavior:contain}
#cf-fleet::backdrop{background:#05080af7}
#cf-fleet>*{margin:0}
#cf-fleet .barfleet,#cf-fleet .barfleet b,#cf-fleet .row,#cf-fleet .unit,#cf-fleet .boats,#cf-fleet .fleetCard>div,#cf-fleet .check{display:flex;align-items:center;gap:8px}
#cf-fleet .barfleet{border-bottom:1px solid #293237;padding-bottom:10px;margin-bottom:12px}
#cf-fleet .barfleet b{margin-right:auto;font-size:clamp(16px,2.4vw,25px);line-height:1.05}
#cf-fleet .barfleet svg,#cf-fleet .badge,#cf-fleet .focus,#cf-fleet .radar{color:var(--lime)}
#cf-fleet .intro,#cf-fleet .side{display:grid;gap:clamp(7px,1.3dvh,15px);align-content:center}
#cf-fleet .intro{max-width:610px;margin:3dvh auto;text-align:center;gap:17px}
#cf-fleet .badge{border-radius:50%;background:#c9f64911;border:1px solid #c9f64950;width:72px;height:72px;display:grid;place-items:center;margin:auto}
#cf-fleet h2{font-size:clamp(22px,3.8vw,40px);line-height:1.1;letter-spacing:-.03em}
#cf-fleet .layout{display:grid;grid-template-columns: minmax(0,1.15fr) minmax(310px,1fr);align-items:center;gap:2vw}
#cf-fleet .pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
#cf-fleet .pair label,#cf-fleet details{text-align:left}
#cf-fleet input:not([type=checkbox]){width:100%;margin-top:5px;color:white}
#cf-fleet input[type=checkbox]{width:21px;height:21px;min-height:0;accent-color:var(--lime)}
#cf-fleet .check{flex-direction:row;justify-content:center}
#cf-fleet .fleetpicker{display:grid;grid-template-columns:minmax(0,1fr);align-content:center;justify-items:center;gap:6px;min-width:0}
#cf-fleet .fleetpicker .fleetdisc{display:block;width:100%;max-width:calc(96dvh - 146px);aspect-ratio:1;padding:0;border:0;border-radius:50%;background:transparent;touch-action:manipulation;user-select:none;-webkit-user-select:none;transform:none;transition:none;-webkit-tap-highlight-color:transparent}
#cf-fleet .sea{display:block;width:100%;height:auto;pointer-events:none}
#cf-fleet .sea *{pointer-events:none}
#cf-fleet .sea text{text-anchor:middle;dominant-baseline:central;font:700 22px system-ui}
#cf-fleet .fleetkeys{width:100%;max-width:460px;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}
#cf-fleet .fleetkeys button{min-height:clamp(44px,9dvh,80px);padding:4px;font-size:clamp(19px,3vw,30px)}
#cf-fleet .fleetkeys .placed{color:var(--lime);box-shadow:inset 0 0 0 2px var(--lime)}
#cf-fleet .fleetkeys button:disabled{opacity:.85}
#cf-fleet .row>button{flex:1}
#cf-fleet button{padding:9px 12px;line-height:1.15;touch-action:manipulation}
#cf-fleet button.primary{background:var(--lime);color:#101510}
#cf-fleet .ghost{background:transparent;border:1px solid #394349}
#cf-fleet .unit,#cf-fleet .fleetCard,#cf-fleet .feedback{border:1px solid #30393d;border-radius:13px;background:#171d21;padding:12px}
#cf-fleet .unit,#cf-fleet .fleetCard>div{justify-content:space-between}
#cf-fleet .fleetCard{padding:9px}
#cf-fleet .fleetCard strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#cf-fleet .boats{margin-top:6px;color:var(--team);gap:3px}
#cf-fleet .boats>span{display:grid;justify-items:center;flex:1}
#cf-fleet .boats svg{max-width:100%}
#cf-fleet .boats i{display:inline-block;width:10px;height:6px;border-radius:2px;margin:0 1px;background:currentColor}
#cf-fleet .boats i.broken{background:#ff993b}
#cf-fleet .feedback{text-align:center}
#cf-fleet .feedback h2{margin:6px 0}
#cf-fleet small{color:#b4c1c9;font-size:13px;display:block;text-align:center}
#cf-fleet small:empty{display:none}
#cf-fleet .slot{font-size:21px}
#cf-fleet .focus{box-shadow:inset 0 0 0 2px var(--lime)}
#cf-fleet .notice,#cf-fleet .hit,#cf-fleet .sunk,#cf-fleet .unknown{color:#ffb063}
#cf-fleet .water{color:#67caff}
#cf-fleet p{line-height:1.35}
@media(max-width:680px){
 #cf-fleet .layout{grid-template-columns:1fr;gap:9px}
 #cf-fleet .fleetpicker .fleetdisc{max-width:min(43dvh,400px)}
 #cf-fleet .barfleet b svg{display:none}
 #cf-fleet button{font-size:14px;padding:8px}
 #cf-fleet .barfleet button{flex-shrink:0}
 #cf-fleet .feedback{padding:6px}
 #cf-fleet .intro{gap:12px}
}
@media(max-height:650px){
 #cf-fleet .side{gap:6px}
 #cf-fleet .feedback,#cf-fleet .fleetCard{padding:6px}
 #cf-fleet .feedback h2{font-size:24px;margin:3px 0}
 #cf-fleet button{padding:6px 9px}
 #cf-fleet .barfleet{padding-bottom:5px;margin-bottom:6px}
}
`;
document.head.append(style);
})();
