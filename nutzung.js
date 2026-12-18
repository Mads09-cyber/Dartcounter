(()=>{
 if(readOnly||document.body.classList.contains('sender-mode')||!window.frogRequest)return;
 const key='frog-opt-v1',dialog=byId('consent'),settings=byId('usage-choice');
 let sid=null,pending=[],timer,pulse,choice;
 try{choice=localStorage.getItem(key)}catch{}
 function flush(leaving=false){
   clearTimeout(timer);
   if(!sid||(!pending.length&&document.hidden))return;
   const events=pending.splice(0,40);
   window.sendUsage(sid,events,leaving).catch(()=>{});
 }
 function enable(value){
   clearInterval(pulse);clearTimeout(timer);pending=[];sid=null;
   settings.textContent='Nutzungsstatistik · '+(value==='yes'?'Aktiv':'Aus');
   if(value!=='yes')return;
   sid=crypto.randomUUID();pending.push('open');flush();
   pulse=setInterval(()=>flush(),60000);
 }
 function decide(value){
   try{localStorage.setItem(key,value)}catch{}
   dialog.close();enable(value);
 }
 byId('usage-on').onclick=()=>decide('yes');
 byId('usage-off').onclick=()=>decide('no');
 settings.hidden=false;settings.onclick=()=>dialog.showModal();
 window.addEventListener('storage',e=>{if(e.key===key||!e.key)enable(e.newValue)});
 enable(choice);
 if(!choice){
   if(document.getElementById('welcome')?.hidden===false)window.addEventListener('cf-enter',()=>dialog.showModal(),{once:true});
   else dialog.showModal();
 }
 window.addEventListener('score-render',({detail})=>{
   if(!sid)return;
   if(detail==='start')pending.push(['football','segment'].includes(config.mode)?config.mode:'x01');
   else if(detail==='hit'){
     const meta=actions.at(-1)?.detection;
     pending.push('dart',meta?.origin==='camera'?(meta.readings?.length>1?'duo':'solo'):'manual');
     if(game.winner!==null&&!config.mode)pending.push('finish');
   }else return;
   if(pending.length>=36)flush();else {clearTimeout(timer);timer=setTimeout(()=>flush(),1200)}
 });
 document.addEventListener('visibilitychange',()=>flush(document.hidden));
 window.addEventListener('pagehide',()=>{if(pending.length)flush(true)});
})();
