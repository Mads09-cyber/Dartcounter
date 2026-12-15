(()=>{
 const $=id=>document.getElementById(id);
 let token,report,days=7,interval,expiry,generation=0;
 const el=(tag,text,cls='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e};
 const fmt=n=>n.toLocaleString('de-DE');
 const date=d=>d.split('-').reverse().slice(0,2).join('.');
 const time=t=>new Date(t).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
 function draw(){
  if(!report)return;
  const data=report.days.slice(-days),sum=k=>data.reduce((s,d)=>s+(d.totals[k]||0),0);
  document.querySelectorAll('[data-days]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.days===days));
  $('overview').replaceChildren(...[['Aktiv · jetzt',report.active],['Aufrufe',sum('open')],['Matches beendet',sum('finish')],['Darts gebucht',sum('dart')]].map(([label,n])=>{
   const box=el('div','','panel');box.append(el('small',label),el('strong',fmt(n)));return box
  }));
  function list(id,items){
   $(id).replaceChildren(...items.map(([name,key])=>{const r=el('div','','row');r.append(el('span',name),el('b',fmt(sum(key))));return r}))
  }
  list('modes',[['X01','x01'],['Fußball-Darts','football'],['Segmenttraining','segment']]);
  list('sources',[['Manuell','manual'],['Eine Kameramessung','solo'],['Zwei Kameramessungen','duo']]);
  const peak=Math.max(1,...data.map(d=>d.totals.open||0));
  $('graph').replaceChildren(...data.map((d,i)=>{
   const count=d.totals.open||0,bar=el('div',''),fill=el('i','');
   bar.title=date(d.day)+' · '+count;bar.ariaLabel=bar.title;
   fill.style.height=(count?Math.max(3,120*count/peak):1)+'px';
   bar.append(el('span',days<=7?fmt(count):''),fill,el('small',days<=7?date(d.day):i%7===0?date(d.day).slice(0,2):''));return bar
  }));
  const last=data.filter(d=>d.last_seen).at(-1);
  $('latest').textContent=last?'Letztes Ereignis · '+time(last.last_seen)+' Uhr':'Keine Meldungen im Zeitraum';
  $('rows').replaceChildren(...data.slice().reverse().map(({day,totals:t})=>{
    const row=el('tr','');[date(day),t.open||0,(t.x01||0)+(t.segment||0)+(t.football||0),t.dart||0].forEach(v=>row.append(el('td',v)));return row
  }));
 }
 function clear(message=''){
  generation++;clearInterval(interval);clearTimeout(expiry);
  const old=token;token=null;report=null;
  $('dashboard').hidden=true;$('signin').hidden=false;$('notice').textContent=message;
  $('login').reset();$('login').querySelector('button').disabled=false;
  for(const id of ['overview','graph','modes','sources','rows','stamp','latest'])$(id).replaceChildren();
  if(old)frogRequest('/auth/v1/logout?scope=local',{},old,true).catch(()=>{});
 }
 async function refresh(){
  const rev=generation;if(!token)return;
  try{
   const data=await frogRequest('/rest/v1/rpc/frog_report',{},token);
   if(rev!==generation)return;
   report=data;draw();$('notice').textContent='';
   $('dashboard').hidden=false;$('signin').hidden=true;$('stamp').textContent='Stand · '+time(Date.now())+' Uhr · Berlin';
  }catch(e){
   if(rev!==generation)return;
   if(!report||['401','403'].includes(e.message))clear('Kein Zugriff. Anmeldung, Admin-UID und SQL-Einrichtung prüfen.');
   else $('notice').textContent='Aktualisierung fehlgeschlagen. Letzter Stand bleibt sichtbar.';
  }
 }
 if(!window.frogRequest)return;
 $('login').hidden=false;$('setup').hidden=true;
 $('login').onsubmit=async e=>{
  e.preventDefault();const rev=++generation;
  $('notice').textContent='Anmeldung läuft …';$('login').querySelector('button').disabled=true;
  const body={email:$('email').value.trim(),password:$('password').value};$('password').value='';
  try{
   const session=await frogRequest('/auth/v1/token?grant_type=password',body);
   if(rev!==generation)return;
   token=session.access_token;if(!token)throw Error();
   await refresh();if(rev!==generation)return;
   interval=setInterval(()=>{if(!document.hidden)refresh()},60000);
   expiry=setTimeout(()=>clear('Sitzung beendet. Bitte erneut anmelden.'),Math.min(1800,session.expires_in||1800)*1000);
  }catch{if(rev===generation)clear('Anmeldung fehlgeschlagen. E-Mail, Passwort und Verbindung prüfen.')}
 };
 $('logout').onclick=()=>clear();$('refresh').onclick=refresh;
 window.addEventListener('pagehide',()=>clear());
 document.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>{days=+b.dataset.days;draw()});
})();
