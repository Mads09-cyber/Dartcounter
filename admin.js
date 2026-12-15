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
 let seq=0,mutating=false,codeTimer,issuedID;
 function eraseInvite(){issuedID=null;clearTimeout(codeTimer);$('issued').hidden=true;$('new-code').textContent=''}
 function showDevices(devices){
  const list=$('devices');list.replaceChildren();
  if(!devices.length)list.append(el('p','Noch keine Geräte freigegeben.','muted'));
  for(const d of devices){
   const row=el('div','','device'),info=el('div',''),buttons=el('div','','actions');
   info.append(el('b',d.name+' · '+d.id.slice(0,6)));
   const online=Date.now()-Date.parse(d.seen)<50000;
   info.append(el('small',d.expires?'Code gültig bis '+time(d.expires):d.blocked?'Gesperrt':(online?'Online · ':'Zuletzt · ')+time(d.seen),d.blocked?'denied':online&&!d.expires?'online':''));
   function action(title,op,question){
    const button=el('button',title);button.type='button';
    button.onclick=()=>{if(!question||confirm(d.name+' · '+d.id.slice(0,6)+'\n'+question))manage(op,d.id)};
    buttons.append(button);
   }
   if(!d.expires){
    if(d.blocked)action('Freigeben','allow');
    else action('Sperren','block','Zugriff jetzt sperren? Die offene App wird bei der nächsten Prüfung geschlossen.');
   }
   action(d.expires?'Code löschen':'Entfernen','delete','Zugang dauerhaft entfernen? Danach ist ein neuer Code nötig.');
   row.append(info,buttons);list.append(row);
  }
 }
 async function manage(op='list',device=null,nickname=null){
   if(!token||mutating)return;
   const current=++seq,rev=generation;
   mutating=op!=='list';
   try{
     const data=await frogRequest('/rest/v1/rpc/frog_manage',{op,device,nickname},token);
     if(rev!==generation||current!==seq)return;
     showDevices(data.devices);
     $('device-msg').textContent=op==='block'?'Gesperrt.':op==='allow'?'Zugang wieder aktiv.':'';
     if(issuedID&&!data.devices.some(d=>d.id===issuedID&&d.expires))eraseInvite();
     if(data.code){
       eraseInvite();issuedID=data.issued_id;$('nickname').value='';$('issued').hidden=false;
       $('new-code').textContent=data.code.match(/.{4}/g).join('-');
       codeTimer=setTimeout(eraseInvite,600000);
     }
   }catch{if(generation===rev&&seq===current)$('device-msg').textContent='Geräte nicht aktualisiert. SQL-Update und Verbindung prüfen.'}
   finally{if(seq===current)mutating=false}
 }
 $('add-device').onsubmit=e=>{e.preventDefault();const value=$('nickname').value.trim();if(value)manage('invite',null,value)};
 $('copy-code').onclick=async()=>{try{await navigator.clipboard.writeText($('new-code').textContent);$('device-msg').textContent='Code kopiert.'}catch{$('device-msg').textContent='Code gedrückt halten und kopieren.'}};
 function clear(message=''){
  seq++;mutating=false;eraseInvite();$("devices").replaceChildren();$("nickname").value="";$("device-msg").textContent="";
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
   report=data;draw();manage();$('notice').textContent='';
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
