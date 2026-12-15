(()=>{
 const $=id=>document.getElementById(id);
 const storage='frog-device-v15',gate=$('gate'),form=$('unlock');
 let running=false,busy=false,last=0,secret='',pending='',ending=false;
 try{secret=localStorage.getItem(storage)||''}catch{}
 const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
 function show(msg,entry=true){
   $('gate-msg').textContent=msg;form.hidden=!entry;$('retry').hidden=false;
 }
 function end(){
   if(ending)return;
   ending=true;
   document.querySelectorAll('dialog[open]').forEach(d=>d.close());
   document.documentElement.classList.add('locked');
   document.querySelectorAll('video').forEach(v=>v.srcObject?.getTracks?.().forEach(t=>t.stop()));
   location.reload();
 }
 function run(){
   running=true;
   window.sendUsage=(sid,events,leaving)=>frogRequest('/rest/v1/rpc/frog_device_send',{secret,sid,events},null,leaving);
   const scripts=[...document.querySelectorAll('script[data-app]')];
   let failed=false;
   for(const [i,source] of scripts.entries()){
     const script=document.createElement('script');
     script.async=false;script.src=source.dataset.app;
     script.onerror=()=>{failed=true;show('Laden fehlgeschlagen. Bitte neu laden.',false);$('retry').onclick=()=>location.reload()};
     if(i===scripts.length-1)script.onload=()=>{if(!failed&&!ending)document.documentElement.classList.remove('locked')};
     document.head.append(script);
   }
 }
 async function check(invitation=null){
   if(busy||ending)return;
   if(!secret&&!invitation&&!pending){show('Gib den Einmalcode aus dem Adminbereich ein.');return}
   busy=true;form.querySelector('button').disabled=true;
   const candidate=invitation||pending?(pending||=random()):secret;
   try{
     if(invitation){localStorage.setItem(storage+'-test','1');localStorage.removeItem(storage+'-test')}
     const state=await frogRequest('/rest/v1/rpc/frog_access',{secret:candidate,invitation});
     if(state!=='ok'){
       if(running)return end();
       pending='';
       show(state==='blocked'?'Zugriff gesperrt. Bitte beim Admin melden.':invitation?'Code ungültig, abgelaufen oder bereits verwendet.':'Neue Freigabe erforderlich.');
       return;
     }
     if(candidate!==secret){localStorage.setItem(storage,candidate);secret=candidate;pending=''}
     last=Date.now();
     if(!running)run();
     else document.documentElement.classList.remove('verifying');
   }catch{
     if(!running)show('Zugriff nicht geprüft. Verbindung, Browserspeicher und Einrichtung prüfen.');
     else if(Date.now()-last>=60000)end();
   }finally{busy=false;form.querySelector('button').disabled=false}
 }
 form.onsubmit=e=>{
   e.preventDefault();const code=$('invite').value.replace(/[ -]/g,'').toUpperCase();
   if(!/^[A-F0-9]{12}$/.test(code))return show('Der Code hat zwölf Zeichen.');
   check(code)
 };
 $('retry').onclick=()=>check();
 setInterval(()=>{if(running&&!document.hidden)check()},20000);
 setInterval(()=>{if(running&&Date.now()-last>=60000)end()},3000);
 function resume(){
   if(!running||document.hidden)return;
   if(Date.now()-last>20000)document.documentElement.classList.add('verifying');
   check()
 }
 window.addEventListener('pageshow',resume);
 document.addEventListener('visibilitychange',resume);
 window.addEventListener('storage',e=>{if(e.key===storage||e.key===null)location.reload()});
 check();
})();
