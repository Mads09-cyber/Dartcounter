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
   const status=$('gate-msg');
   status.textContent='Gerät freigegeben. App wird geladen …';
   form.hidden=true;$('retry').hidden=true;
   // Fetch in parallel, execute in dependency order. Retry only failed downloads.
   for(const source of scripts){
     const link=document.createElement('link');
     link.rel='preload';link.as='script';link.href=source.dataset.app;
     document.head.append(link);
   }
   const mode=new URLSearchParams(location.search);
   const screen=mode.get('score')!=='1'&&mode.get('camera')!=='1';
   const checks={
     'game.js':()=>typeof window.DartGame?.play==='function',
     'score.js':()=>typeof window.Scoreboard?.locked==='function',
     'fusion.js':()=>typeof window.DartFusion==='function',
     'duo.js':()=>!screen||typeof window.DuoDarts?.disconnect==='function',
     'phone.js':()=>typeof window.FrogPhone?.receiver==='function',
     'camera.js':()=>mode.get('score')==='1'||(screen?
       ['A','B'].every(id=>typeof window.DartCameras?.[id]?.setStream==='function'):
       typeof window.makePhoneCamera==='function')
   };
   const recoveryKey='cf-start-retry-23.3';
   let recovery=false;
   try{recovery=Date.now()-Number(sessionStorage.getItem(recoveryKey))<60000}catch{}
   function failedStart(file){
     if(!recovery){
       try{
         sessionStorage.setItem(recoveryKey,String(Date.now()));
         if(sessionStorage.getItem(recoveryKey)){location.reload();return}
       }catch{}
     }
     $('gate').querySelector('h1').textContent='Start unvollständig';
     show('Fehler beim Start von '+file+' · v23.3. Bitte die App neu laden.',false);
     $('retry').textContent='App neu laden';
     $('retry').onclick=()=>location.reload();
   }
   function load(i,retry=false){
     if(ending)return;
     if(i===scripts.length){try{sessionStorage.removeItem(recoveryKey)}catch{}document.documentElement.classList.remove('locked');return}
     const url=new URL(scripts[i].dataset.app,document.baseURI);
     const file=url.pathname.split('/').pop();
     if(retry||recovery)url.searchParams.set('retry',Date.now());
     const script=document.createElement('script');
     script.async=false;script.src=url.href;
     script.onload=()=>{
       if(ending)return;
       if(checks[file]&&!checks[file]()){
         // Only retry modules that can be evaluated twice without re-declaring globals.
         if(!retry&&['duo.js','fusion.js','phone.js','game.js'].includes(file)){
           setTimeout(()=>load(i,true),350);return;
         }
         failedStart(file);return;
       }
       load(i+1);
     };
     script.onerror=()=>{
       script.remove();
       if(ending)return;
       if(!retry){setTimeout(()=>load(i,true),450);return}
       $('gate').querySelector('h1').textContent='App konnte nicht starten';
       show('Gerät freigegeben. Datei '+file+' konnte nicht geladen werden. Prüfe die Verbindung und ob die Datei neben index.html liegt. · v18.1',false);
       $('retry').textContent='App neu laden';
       $('retry').onclick=()=>location.reload();
     };
     document.head.append(script);
   }
   load(0);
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

