'use strict';
// This channel is scoped to the already paired WebRTC connection. Render
// only handles signalling. The display is the sole authority for the score.
window.FrogPhone=(()=>{
 const label='crazyfrog-sensor-16';
 const validField=value=>typeof value==='string'&&/^(?:0|25|Bull|[DT]?(?:20|1[0-9]|[1-9]))$/.test(value);
 const validShotId=value=>typeof value==='string'&&/^[0-9a-f-]{36}$/.test(value);
 const now=()=>performance.now();
 function send(dc,value){
   if(dc?.readyState!=='open'||dc.bufferedAmount>131072)return false;
   try{dc.send(JSON.stringify(value));return true;}catch{return false;}
 }
 function listen(dc,fn){
   dc.onmessage=event=>{
     if(typeof event.data!=='string'||event.data.length>65000)return;
     let data;try{data=JSON.parse(event.data);}catch{return;}
     if(data&&typeof data.type==='string')fn(data);
   };
 }
 function sender(preview){
   const note=document.getElementById('phone-analysis');
   let channel=null,run=null,ctx={},lastControl=0,seq=0,engine=null,lastNotice='',sentAt=0;
   let lastAnalysis=-Infinity,feedAt=-Infinity,feedReady=false,lastWake=-Infinity;
   const controlled=()=>!!run&&channel?.readyState==='open'&&now()-lastControl<2000;
   let captureBusy=false,lastPreview=-Infinity;
   const mini=document.createElement('canvas'),pen=mini.getContext('2d');
   function post(type,props={}){
     if(!run||now()-lastControl>2000)return false;
     return send(channel,{type,run,turn:ctx.turn,stamp:ctx.stamp,seq:++seq,...props});
   }
   function closeRun(){
     run=null;engine?.stop();lastNotice='';lastAnalysis=feedAt=-Infinity;feedReady=false;note.textContent='Handykamera · Version 23.8.4';
   }
   const hub={
     get videoTipModel(){return window.FrogVideoModel?.validModel(ctx.videoTipModel)?ctx.videoTipModel:null;},
     get learning(){return ctx.learning===true;},get running(){return controlled();},get testing(){return ctx.test;},
     get watchClear(){return !!(ctx.watchClear??ctx.locked);},get hold(){return !!ctx.hold;},
     locked:()=>!!ctx.locked,turn:()=>ctx.turn,
     hit(_,hit){
       if(hit.bounce){
         return post('bounce',{shotId:hit.shotId,point:hit.point,elapsed:Math.max(0,now()-hit.start)});
       }
       return post('hit',{cloud:hit.cloud,patch:ctx.learning?hit.patch:undefined,evidence:hit.evidence,shotId:hit.shotId,point:hit.point,error:hit.error,partial:hit.partial,review:hit.review,modelLabel:hit.modelLabel,
         confirmation:hit.confirmation,odds:hit.odds,
         elapsed:Math.max(0,now()-hit.start)});
     },
     knock(_,event){return post('knock',event);},
     clear(_,removed,turn){post('clear',{removed,turn});},occupied(){post('occupied');},
     feed(_,ready){
       lastAnalysis=now();
       if(ready===feedReady&&lastAnalysis-feedAt<320)return;
       if(post('feed',{ready})){feedAt=lastAnalysis;feedReady=ready;}
     },
     disconnect(){feedReady=false;feedAt=-Infinity;post('feed',{ready:false});},
     notice(message,state){
       if(!run)return;
       const text=message.slice(0,160);
       if(lastNotice===text&&now()-sentAt<900)return;
       lastNotice=text;sentAt=now;
       note.textContent='Erkennung am Handy · '+text;
       post('status',{text,state});
     },
     // Only requested when the display needs an independent preview.
     sample(){
       if(!ctx.preview||captureBusy||now()-lastPreview<(run?500:250)||channel?.bufferedAmount>4096||
          !preview.videoWidth||!preview.videoHeight||now()-lastControl>1800)return;
       const ratio=Math.min(1,(run?384:576)/Math.max(preview.videoWidth,preview.videoHeight));
       const w=Math.round(preview.videoWidth*ratio),h=Math.round(preview.videoHeight*ratio);
       if(mini.width!==w||mini.height!==h){mini.width=w;mini.height=h;}
       const target=channel,when=ctx.stamp;
       lastPreview=now();captureBusy=true;
       try{
         pen.drawImage(preview,0,0,w,h);
         mini.toBlob(blob=>{
           if(!blob||blob.size>44000||target!==channel){captureBusy=false;return;}
           const read=new FileReader();
           read.onloadend=()=>{
             captureBusy=false;
             if(target===channel&&channel.readyState==='open'&&channel.bufferedAmount<16000&&read.result)
               send(channel,{type:'image',url:read.result,stamp:when});
           };
           read.readAsDataURL(blob);
         },'image/jpeg',.52);
       }catch{captureBusy=false;}
     }
   };
   function accept(dc){
     if(dc.label!==label)return;
     if(!engine)engine=window.makePhoneCamera(hub);
     closeRun();channel=dc;
     dc.onclose=()=>{if(channel===dc){channel=null;closeRun();}};
     listen(dc,m=>{
       if(dc!==channel)return;
       if(m.type==='sync'){
         const paused=run&&!controlled();
         lastControl=now();ctx=m;
         send(dc,{type:'hello',stamp:m.stamp,w:preview.videoWidth,h:preview.videoHeight,session:run});
         if(run){
           engine.options(ctx);
           if(paused){engine.resume?.();feedAt=-Infinity;}
           if(preview.paused&&preview.srcObject&&!document.hidden&&now()-lastWake>1500){
             lastWake=now();preview.play().catch(()=>{});
           }
         }
         return;
       }
       if(m.type==='stop'){if(m.run===run)closeRun();return;}
       if(m.type==='start'&&m.run&&m.run!==run){
         closeRun();ctx=m;lastControl=now();run=m.run;seq=0;
         try{engine.start(m);}catch(e){post('failed',{text:e.message});closeRun();}
       }
       if(m.run!==run||!run)return;
       if(m.type==='advance'){if(m.fresh)engine.newMatch();else engine.advance();}
       if(m.type==='resume-analysis'){
         // The existing run has accepted darts and an empty reference.
         // Resume that run instead of taking a fresh mid-visit reference.
         engine.resume?.();feedAt=-Infinity;
         if(preview.paused&&preview.srcObject&&!document.hidden)preview.play().catch(()=>{});
       }
       if(m.type==='clear-check')engine.check();
       if(m.type==='manual-clear')engine.confirmManualClear();
     });
   }
   // During a brief gap keep the calibration and tracked darts, but do
   // not analyse or submit throws until a fresh control message arrives.
   setInterval(()=>{if(run&&channel?.readyState==='closed')closeRun();},900);
   return {accept,stop(){channel=null;closeRun();},
     get analysing(){return controlled()&&now()-lastAnalysis<2500;}
   };
 }
 function receiver(id,api){
   const hub=()=>window.FleetInput||window.DuoDarts;
   let channel=null,run=null,active=false,lastSignal=-Infinity,lastFeed=-Infinity;
   let serial=0,ready=false,dimensions=null,pendingImage=false,error=false;
   let lastStart=-Infinity,calibration=null,lastResume=-Infinity;
   const canArm=()=>!hub().watchClear&&!hub().hold&&(!!window.FleetInput||(!Scoreboard.locked()&&!Scoreboard.game.hits.length));
   const settings=()=>({turn:hub().turn(),locked:window.FleetInput?.hold??Scoreboard.locked(),test:hub().testing,
     watchClear:hub().watchClear,hold:hub().hold,learning:hub().learning,
     videoTipModel:window.FrogVideoLab?.activeModel(id)||null,
     stamp:now(),preview:api.needPreview(),...api.options()});
   function sync(){
     if(channel?.readyState!=='open')return;
     const s=settings();
     // Preview requests and game state have priority over an optional model.
     if(s.videoTipModel&&JSON.stringify(s).length>60000)s.videoTipModel=null;
     send(channel,{type:'sync',...s});
   }
   function stop(){
     if(run){
       send(channel,{type:'stop',run});
       hub().disconnect(id);
     }
     run=null;serial=0;ready=false;error=false;lastFeed=lastResume=-Infinity;calibration=null;
   }
   function detach(){
     stop();channel=null;active=false;dimensions=null;lastSignal=-Infinity;api.link(false);
   }
   function start(cal){
     if(!active||channel?.readyState!=='open'||!cal)return false;
     stop();
     run=crypto.randomUUID();lastFeed=lastStart=now();calibration=cal;
     const request={type:'start',run,...settings(),...cal};
     if(request.videoTipModel&&JSON.stringify(request).length>60000)request.videoTipModel=null;
     if(!send(channel,request)){stop();return false;}
     return true;
   }
   function message(m){
     const age=now()-m.stamp;
     if(!Number.isFinite(age)||age<0||age>2000)return;
     if(m.type==='hello'){
       if(!Number.isInteger(m.w)||!Number.isInteger(m.h)||m.w<=0||m.h<=0||m.w>16384||m.h>16384)return;
       lastSignal=now();dimensions=[m.w,m.h];
       if(!active){active=true;api.link(true);}
       // A peer can still answer pings after its analysis engine has stopped.
       // Only re-arm on a free board, and ignore pings sent before start.
       if(run&&m.session===null&&m.stamp>lastStart&&now()-lastStart>3500&&calibration&&canArm()){
         start(calibration);
       }
       return;
     }
     if(m.type==='image'&&!pendingImage&&active&&api.needPreview()&&typeof m.url==='string'&&m.url.startsWith('data:image/jpeg;base64,')){
       const img=new Image(),dc=channel;
       pendingImage=true;
       img.onload=()=>{
         pendingImage=false;
         if(channel===dc&&active&&api.needPreview()&&now()-m.stamp<1800)api.paint(img,dimensions);
       };
       img.onerror=()=>{pendingImage=false;};img.src=m.url;
       return;
     }
     if(!run||m.run!==run||!Number.isSafeInteger(m.seq)||m.seq<=serial)return;
     serial=m.seq;
     if(m.type==='failed'){stop();api.failed(String(m.text).slice(0,140));return;}
     if(m.type==='status'){
       if(m.turn!==hub().turn())return;
       if(typeof m.text!=='string')return;
       const currentStatus=m.text.slice(0,160);
       api.state(currentStatus,['setup','ready','review','checking','error','hit','waiting','idle'].includes(m.state)?m.state:'idle');
       return;
     }
     if(m.type==='feed'){
       const wasLost=error;
       lastFeed=lastSignal=now();ready=m.ready===true;error=false;
       hub().feed(id,ready);
       api.heartbeat(ready,wasLost);
       return;
     }
     if(m.turn!==hub().turn()||now()-lastFeed>1500)return;
     if(m.type==='occupied'){hub().occupied(id);return;}
     if(m.type==='clear'){if(ready){hub().clear(id,m.removed===true,m.turn);api.mark(null);}return;}
     if(m.type==='knock'){
       if(ready&&Array.isArray(m.shotIds)&&m.shotIds.length>=1&&m.shotIds.length<=2&&
         new Set(m.shotIds).size===m.shotIds.length&&m.shotIds.every(validShotId)){
         hub().knock?.(id,{turn:m.turn,shotIds:m.shotIds,automatic:m.automatic===true});
         api.mark(null);sync();
       }
       return;
     }
     if(m.type==='bounce'){
       if(!ready||!validShotId(m.shotId)||!Array.isArray(m.point)||m.point.length!==2||
          !m.point.every(Number.isFinite)||Math.hypot(...m.point)>172||!Number.isFinite(m.elapsed)||
          m.elapsed<0||m.elapsed>1200)return;
       hub().hit(id,{turn:m.turn,shotId:m.shotId,start:now()-m.elapsed,bounce:true,label:'0',
         point:m.point,error:3,review:'Abpraller',confirmation:false,odds:[]});
       api.mark(null);sync();return;
     }
     if(m.type!=='hit'||!ready||!Array.isArray(m.point)||m.point.length!==2||
       !m.point.every(Number.isFinite)||Math.hypot(...m.point)>190||!Number.isFinite(m.error)||!Number.isFinite(m.elapsed))return;
     const hit=Darts.score(...m.point);
     const label=hit[0]===0?'0':hit[0]===25?'25':hit[1];
     const odds=Array.isArray(m.odds)?m.odds.slice(0,3).filter(option=>option&&validField(option.label)&&
       Number.isFinite(option.share)&&option.share>0&&option.share<=1)
       .map(({label,share})=>({label,share})):[];
     const ev=m.evidence;
     const evidence=ev&&[0,1,2].includes(ev.bin)&&[ev.length,ev.width,ev.scatter].every(Number.isFinite)?
       {bin:ev.bin,near:!!ev.near,partial:!!ev.partial,length:ev.length,width:ev.width,scatter:ev.scatter}:undefined;
     const patch=hub().learning&&window.FrogAdaptive?.valid(m.patch)?{pose:m.patch.pose,image:m.patch.image}:undefined;
     hub().hit(id,{turn:m.turn,evidence,patch,cloud:window.FrogPrecision?.clean(m.cloud),shotId:validShotId(m.shotId)?m.shotId:undefined,
       start:now()-Math.min(4000,Math.max(0,m.elapsed)),point:m.point,position:m.point,
       label,error:Math.max(1,Math.min(20,m.error)),partial:m.partial===true,
       confirmation:m.confirmation===true,odds,modelLabel:validField(m.modelLabel)?m.modelLabel:undefined,
       review:typeof m.review==='string'?m.review.slice(0,90):''});
     api.mark(m.point);sync();
   }
   function attach(dc){
     detach();if(!dc)return;
     channel=dc;
     listen(dc,m=>{if(channel===dc)message(m);});
     dc.onopen=()=>{if(channel===dc)sync();};
     dc.onclose=()=>{if(channel===dc){const wasOn=!!run;detach();if(wasOn)api.lost();}};
     sync();
   }
   setInterval(()=>{
     if(!channel)return;
     sync();
     if(run&&now()-lastFeed>3600&&now()-lastSignal<1800&&now()-lastResume>4500){
       lastResume=now();send(channel,{type:'resume-analysis',run});
     }
     if(run&&now()-lastFeed>3600&&!error){
       error=true;ready=false;hub().disconnect(id);
       api.state('Kein neues Analysebild vom Handy','error');
     }
     // Heartbeat latency is independent of preview decoding. Keep the
     // existing channel through short stalls, especially on the second phone.
     if(active&&now()-lastSignal>12000){const wasOn=!!run;detach();if(wasOn)api.lost();}
     else if(run&&now()-lastFeed>10000&&now()-lastSignal<1800&&calibration&&canArm()){
       start(calibration);
     }
   },400);
   window.addEventListener('score-render',e=>{
     if(e.detail!=='start'){queueMicrotask(sync);return;}
     sync();
     if(run)send(channel,{type:'advance',run,fresh:true});
   });
   window.addEventListener('camera-test-change',sync);
   window.addEventListener('camera-turn-advanced',sync);
   window.addEventListener('manual-advance',()=>{sync();if(run)send(channel,{type:'advance',run});});
   window.addEventListener('camera-manual-clear',()=>{sync();if(run)send(channel,{type:'manual-clear',run});});
   return {attach,detach,start,stop,sync,check(){if(run)send(channel,{type:'clear-check',run});},
     get running(){return !!run;},get active(){return active;},get fresh(){return !!run&&now()-lastFeed<3600;},get linked(){return active&&now()-lastSignal<12000;}};
 }
 return {label,sender,receiver};
})();


