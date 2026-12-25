'use strict';
if(!readOnly){
// One lazy local D2 runner per page. The preview and manual game never depend on it.
const deepDarts=(()=>{
  let worker=null,ready=false,serial=0,job=null,retryAfter=0,initTimer;
  function reset(reason){
    clearTimeout(initTimer);ready=false;worker?.terminate();worker=null;
    retryAfter=Date.now()+60000;
    if(job){clearTimeout(job.timer);job.finish(null);job=null}
    console.warn('DeepDarts D2 – bisherige Erkennung aktiv',reason);
  }
  function start(){
    if(worker||!window.Worker||!window.WebAssembly||Date.now()<retryAfter)return;
    try{
      const current=worker=new Worker('worker.js?v=23.0');
      current.onerror=e=>{if(worker===current)reset(e.message)};
      current.onmessage=({data})=>{
        if(current!==worker)return;
        if(data.error){reset(data.error);return}
        if(data.ready){clearTimeout(initTimer);ready=true;return}
        if(job&&data.id===job.id){
          clearTimeout(job.timer);job.finish(data.found);job=null;
        }
      };
      initTimer=setTimeout(()=>reset('Ladezeit überschritten'),90000);
      current.postMessage({init:true});
    }catch(e){reset(e)}
  }
  function predict(image,w,h,project){
    start();
    if(!ready||job)return null;
    return new Promise(finish=>{
      try{
        const id=++serial, grid=new Float32Array(3362);
        for(let j=0,k=0;j<=40;j++)for(let i=0;i<=40;i++){
          const xy=project((i-20)*34/3,(j-20)*34/3);
          grid[k++]=xy[0];grid[k++]=xy[1];
        }
        job={finish,id,timer:setTimeout(()=>reset('Zeitlimit'),5500)};
        const pixels=image.slice();
        worker.postMessage({id,grid,image:pixels,w,h},[pixels.buffer,grid.buffer]);
      }catch(e){reset(e);finish(null)}
    });
  }
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function match(found,measured,old){
    if(!Array.isArray(found))return null;
    const anchors=[null,[-26.59,-167.91],[26.59,167.91],[-167.91,26.59],[167.91,-26.59]];
    const aligned=found.filter(p=>p.cls>0&&p.cls<=4&&p.conf>=.35&&distance(p.point,anchors[p.cls])<10);
    if(aligned.length<2)return null;
    const tips=found.filter(p=>p.cls===0&&p.conf>=.55&&Math.hypot(...p.point)<=190&&
      distance(p.point,measured)<=8&&!old.some(t=>distance(p.point,t.boardPoint)<5));
    return tips.length===1?tips[0]:null;
  }
  return {start,predict,match,get state(){return ready?'DeepDarts bereit':worker?'DeepDarts lädt':'DeepDarts nicht bereit · Geometrie aktiv'}};
})();

window.DartCameras={};
function createDartCamera(id,phone=null){
const first=id==='A';
const byId=name=>document.getElementById((first?'':'b-')+name);
const hub=()=>phone||window.FleetInput||window.DuoDarts;
const turnLocked=()=>phone?phone.locked():window.FleetInput?.hold??window.Scoreboard.locked();
const caption=byId('slot-caption');
const diagnostics=document.createElement('p');
diagnostics.className='muted';
caption.after(diagnostics);
let stabilize=null,analysisCost=0,workerRetry=0;
let retryObservation=false,wasHeld=false;
let sampleStart=0,frames=0,boardInfo='';
let lastNeuralState='';
function updateDiagnostics(now){
  frames++;
  if(sampleStart&&now-sampleStart<1200)return;
  const rate=sampleStart?' · '+Math.round(frames*1000/(now-sampleStart))+' Analysen/s':'';
  sampleStart=now;
  frames=0;
  diagnostics.textContent='Empfang '+video.videoWidth+' × '+video.videoHeight+
    ' · Analyse '+raw.width+' × '+raw.height+rate+boardInfo+' · '+deepDarts.state;
  if(phone&&lastNeuralState!==deepDarts.state){lastNeuralState=deepDarts.state;phone.notice?.(cameraState.textContent+' · '+deepDarts.state,cameraState.dataset.state||'idle');}
}
function describeBoard(){
  const diameters=[];
  let cropped=false;
  for(let i=0;i<36;i++){
    const angle=Math.PI*i/36;
    const dx=Math.cos(angle)*170,dy=Math.sin(angle)*170;
    const a=fit.project(dx,dy), b=fit.project(-dx,-dy);
    diameters.push(Math.hypot(a[0]-b[0],a[1]-b[1]));
    for(const [x,y] of [a,b]){
      if(x<0||x>=raw.width||y<0||y>=raw.height)cropped=true;
    }
  }
  const span=Math.round(Math.min(...diameters));
  const largest=Math.max(...fit.residuals);
  const tip=cropped?'Doppelring angeschnitten · Kamera neu ausrichten':
    largest>2?'Markierungen nachprüfen':span<400?'Wenn möglich, Scheibe größer abbilden':'';
  return ' · Doppelring mind. '+span+' px breit · größte Punktabweichung '+
    largest.toFixed(1)+' mm'+(tip?' · '+tip:'');
}
let deviceKey=null, loadedCalibration=false, preferences={}, onset=0, shotTurn=null;
function saved(){
  try{return deviceKey?JSON.parse(localStorage.getItem('crazyfrog-cal-'+deviceKey)||'{}'):{};}catch{return {};}
}
function save(){
  if(!deviceKey||!transform)return;
  try{localStorage.setItem('crazyfrog-cal-'+deviceKey,JSON.stringify({points,geometry,w:raw.width,h:raw.height,
    autoRms,direction:byId('direction').value,sensitivity:sensitivity.value}));}catch{}
}

const video=phone?document.getElementById('sender-preview'):byId('video'), canvas=byId('board'), context=canvas.getContext('2d');
const nativeFeed=byId('native-feed'), nativeLabel=byId('native-label');
function nativeState(active,frozen=false){
  nativeFeed.hidden=!active;
  nativeFeed.dataset.stalled=String(frozen);
  nativeLabel.textContent=id+(frozen?' !':'');
  nativeFeed.title=frozen?'Kein neuer Videoframe':'Direktes Kamera-Livebild '+id;
}
const raw=document.createElement('canvas'), pixels=raw.getContext('2d',{willReadFrequently:true});
const {fitBoard,wireDistance,score,readBoardColors,checkHitColor,fieldLikelihoods}=Darts;
const sectors=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
const ray=(index,r)=>[r*Math.sin((index+.5)*Math.PI/10),-r*Math.cos((index+.5)*Math.PI/10)];
const anchors=[...['Äußerer Doppeldraht','Äußerer Tripledraht'].flatMap((ring,k)=>[0,5,10,15].map(i=>({
  label:ring+' zwischen '+sectors[i]+' und '+sectors[i+1],
  board:ray(i,k?107:170)
}))),{label:'Mitte des Bulls',board:[0,0]}];
const calibrationOptions=byId('calibration-options'), anchorSelect=byId('anchor');
anchors.forEach((anchor,i)=>anchorSelect.add(new Option((i+1)+'. '+anchor.label,i)));
let frozen=null,fit=null,drag=null,uncertainty=0,holdStill=false;
const freezeButton=byId('freeze-calibration');
freezeButton.onclick=()=>{
  holdStill=!holdStill;
  freezeButton.textContent=holdStill?'Livebild fortsetzen':'Bild zum Markieren anhalten';
  detectStatus(holdStill?'Markierung · Bild angehalten':'Kalibrierung · Livebild','setup');
};
const zoom=byId('anchor-zoom'), zoomContext=zoom.getContext('2d');
const pairingNotice=document.createElement('p');
pairingNotice.setAttribute('role','status');
pairingNotice.style.fontWeight='600';
byId('accept').after(pairingNotice);
const pairingStatus=message=>{pairingNotice.textContent=message; status(message);};
const sensitivity=document.createElement('select');
sensitivity.id=first?'sensitivity':'b-sensitivity';
sensitivity.add(new Option('Normal','normal'));
sensitivity.add(new Option('Hoch','high'));
sensitivity.add(new Option('Robust (ruhiger)','robust'));
const sensitivityLabel=document.createElement('label');
sensitivityLabel.htmlFor=sensitivity.id;
sensitivityLabel.append('Empfindlichkeit ',sensitivity);
byId('direction').parentElement.after(sensitivityLabel);
const detection=document.createElement('p');
detection.setAttribute('role','status');
byId('status').after(detection);
const cameraState=byId('camera-state'), rearmButton=byId('board-cleared'), recoverButton=byId('recover-video');
const liveControls=document.createElement('div');liveControls.className='actions live-check-controls';
const liveCheck=document.createElement('button');liveCheck.type='button';liveCheck.textContent='Nur Livebild testen';
const restartLive=document.createElement('button');restartLive.type='button';restartLive.textContent='Livebild neu starten';
const liveInfo=document.createElement('small');liveInfo.className='muted';
liveControls.append(liveCheck,restartLive);byId('status').after(liveInfo,liveControls);
liveControls.hidden=true;liveInfo.hidden=true;
let analysisPaused=false, armPending=false, armedVerify=false, armRequestedAt=0;
let presentedCount=0, analysedCount=0, liveInfoAt=0;
let noiseFloor=0, samples=[], armRequested=false;
let phoneImages=0,lastJPEG=-Infinity,latestJPEG=null;
const thumb=document.createElement('canvas');
thumb.width=128;thumb.height=88;thumb.className='backup-thumb';thumb.hidden=true;
nativeFeed.insertBefore(thumb,nativeLabel);
const phoneMode=document.createElement('label'),usePhone=document.createElement('input');
usePhone.type='checkbox';usePhone.checked=true;
phoneMode.className='phone-mode';phoneMode.append(usePhone,' Am Handy auswerten');
const alternate=document.createElement('button');alternate.type='button';alternate.textContent='Ersatzbild vom Handy';
alternate.setAttribute('aria-pressed','false');
phoneMode.hidden=alternate.hidden=true;
diagnostics.after(phoneMode,alternate);
let manualPreview=false,resumeOnConnect=false,joinAfterVisit=false;
const visitActive=()=>!phone&&(hub().watchClear||hub().hold||(!window.FleetInput&&window.Scoreboard.game.hits.length>0));
function waitForVisit(){
  joinAfterVisit=true;
  armRequested=false;
  resetArm();endSearch();hub().disconnect(id);
  detectStatus('Kamera '+id+' wartet auf die nächste freie Scheibe','setup');
}
function rejoin(){
  if(!joinAfterVisit||!transform||analysisPaused||marking||!video.srcObject||visitActive())return;
  joinAfterVisit=false;
  beginReference();
}
alternate.onclick=()=>{
  manualPreview=!manualPreview;alternate.setAttribute('aria-pressed',String(manualPreview));
  alternate.textContent=manualPreview?'Zur Videovorschau':'Ersatzbild vom Handy';
  remote?.sync();
};
const phoneOptions=()=>({direction:byId('direction').value,sensitivity:sensitivity.value});
const remote=phone?null:window.FrogPhone.receiver(id,{
  options:phoneOptions,
  needPreview(){
    const visible=document.body.dataset.view==='camera'&&!byId('camera-panel').hidden;
    return visible&&(manualPreview||performance.now()-lastFresh>1800);
  },
  link(on){
    phoneMode.hidden=alternate.hidden=!on;
    if(!on){manualPreview=false;latestJPEG=null;thumb.hidden=true;lastJPEG=-Infinity;alternate.setAttribute('aria-pressed','false');alternate.textContent='Ersatzbild vom Handy';}
    else if(transform&&!marking&&!analysisPaused&&usePhone.checked){
      // Do not change the source in the middle of a visit, or baseline the darts.
      if(joinAfterVisit){rejoin();return;}
      if(tracked.length||awaitingClear||visitActive()){
        if(!empty)waitForVisit();else usePhone.checked=false;
      }
      else beginReference();
    }
  },
  paint(img,dims){
    lastJPEG=performance.now();latestJPEG=img;
    thumb.hidden=false;
    const tc=thumb.getContext('2d'),k=Math.min(thumb.width/img.width,thumb.height/img.height);
    tc.fillStyle='#0D1210';tc.fillRect(0,0,thumb.width,thumb.height);
    tc.drawImage(img,(thumb.width-k*img.width)/2,(thumb.height-k*img.height)/2,k*img.width,k*img.height);
    if(!canvas.width||!firstFrame&&!transform&&!marking){
      const size=Math.min(1,1920/Math.max(...dims));
      canvas.width=raw.width=Math.round(dims[0]*size);
      canvas.height=raw.height=Math.round(dims[1]*size);
    }
    byId('board').parentElement.querySelector('.idle-video')?.setAttribute('hidden','');
    if(marking){
      if(!holdStill&&frozen){frozen.getContext('2d').drawImage(img,0,0,frozen.width,frozen.height);paintCalibration();}
    }else{
      context.drawImage(img,0,0,canvas.width,canvas.height);drawCalibration();drawPoint();mirrorMatchPreview();
    }
    if(!remote.running)liveInfo.textContent='Ersatzbild direkt vom Handy · Version 25.4';
  },
  heartbeat(ready,recovered){
    phoneImages++;
    if(ready){
      rearmButton.hidden=false;
      if(recovered||['setup','error','checking'].includes(cameraState.dataset.state))detectStatus('Erkennung bereit','ready');
      status('Handy-Erkennung aktiv');
    }
    liveInfo.textContent='Handy-Erkennung · '+phoneImages+' Rückmeldungen'+(performance.now()-lastJPEG<900?' · Ersatzbild':'');
  },
  state(text,state){
    if(state==='error')status(text);
    rearmButton.textContent=text===referenceMismatch?'Leere Scheibe als Referenz setzen':defaultRearmLabel();
    detectStatus(text,state);
  },
  mark(point){lastPoint=point&&inverse?inverse(...point):null;},
  lost(){
    if(!transform||analysisPaused||marking)return;
    // A data channel can close while the video is still usable. Only
    // restart the failed slot if the preview is also unavailable.
    if(video.srcObject&&performance.now()-lastFresh<2500){
      usePhone.checked=false;
      status('Handy-Auswertung unterbrochen · Auswertung auf der Anzeige.');
      if(visitActive())waitForVisit();else beginReference();
      return;
    }
    resumeOnConnect=true;
    detectStatus('Kamera '+id+' · Verbindung wird wiederhergestellt','error');
    if(deviceKey?.startsWith('paired-')&&!reconnectSent){
      reconnectSent=true;
      window.dispatchEvent(new CustomEvent('camera-stalled',{detail:id}));
    }
  },
  failed(reason){
    usePhone.checked=false;
    detectStatus(reason,'error');status('Handy nicht verfügbar · Erkennung auf diesem Gerät.');
    if(transform&&!analysisPaused){if(visitActive())waitForVisit();else beginReference();}
  }
});
usePhone.onchange=()=>{
  if(transform&&!analysisPaused&&!marking)beginReference();
};
const armButton=byId('arm');
function resetArm(){
  armPending=false;armedVerify=false;armRequestedAt=0;samples=[];
  byId('arm').disabled=false;
}
function updateLiveInfo(now){
  if(remote?.running)return;
  if(now-liveInfoAt<850)return;
  liveInfoAt=now;
  liveInfo.textContent='Livebild '+presentedCount+' · analysiert '+analysedCount+
    ' · Video '+(video.paused?'pausiert':'aktiv')+' · '+Math.round(video.currentTime)+' s';
}
liveCheck.onclick=()=>{
  resumeOnConnect=joinAfterVisit=false;
  remote?.stop();analysisPaused=!analysisPaused;
  analysisEpoch++;disposeWorker();resetArm();hub().disconnect(id);
  candidate=null;motionWindow=0;previous=null;
  empty=reference=null;tracked=[];geometry=null;quiet=0;
  liveCheck.textContent=analysisPaused?'Erkennung wieder einschalten':'Nur Livebild testen';
  if(analysisPaused)detectStatus('Nur Livebild · Trefferanalyse aus','setup');
  else if(transform)beginReference();
  else detectStatus('Scheibe kalibrieren','setup');
  video.play().catch(()=>{});
};
restartLive.onclick=()=>recoverButton.click();
function detectStatus(message,state='idle'){
  phone?.notice(message,state);
  caption.dataset.signal=state;
  caption.textContent=message;
  if(cameraState.dataset.state!==state)cameraState.dataset.state=state;
  if(detection.textContent!==message)detection.textContent=message;
  if(!first){
    const liveStatus=document.getElementById('secondary-status');
    liveStatus.hidden=!video.srcObject&&state!=='error'&&state!=='checking';
    if(liveStatus.textContent!=='B · '+message)liveStatus.textContent='B · '+message;
  }
  if(cameraState.textContent!==message)cameraState.textContent=message;
}
detectStatus('Treffererkennung wartet auf Kamera und leere Referenz.');
let movingFrames=0, clearFrames=0, clearSince=0, motionWindow=0, measuredPixels=[], searchPixels=[], inverse=null;
let localStream, peer, points=[], transform, marking=false;
let empty, reference, boardColors, previous, quiet=0, candidate, lastPoint;
let lastTime=-1, awaitingClear=false, rearmRequested=null, canSetEmptyReference=false, tracked=[];
let fallHistory=[],loss=null,recentHand=-Infinity,lastFallFrame=-Infinity;
let clearTurn=null, clearConfirmed=false, removedThisTurn=false, lastClearReport=-Infinity;
let referenceClear=false,clearCandidate=null;
const referenceMismatch='Referenz passt nicht · wenn die Scheibe leer ist, bestätige das neue Bild';
const defaultRearmLabel=()=>first?'Scheibe erneut prüfen':'Scheibe B erneut prüfen';
let recoveryChannel, outgoingSender, captureRequest=null, outgoingRecoveryAt=-Infinity;
let geometry=null, driftFrames=0, verifyFrames=0;
let changed,novel;
let analysisBusy=false,analysisEpoch=0,analysisError=false,analysisAt=-Infinity;
let analysisTask=0,analysisRetryAt=0,analysisFailures=0;
let visionWorker=null,workerRequest=0,workerPending=null,workerFallbackUntil=0;
const fallbackSearch=Darts.createFrameSearch();
function disposeWorker(){
  const old=visionWorker;visionWorker=null;
  old?.terminate();
  if(workerPending){const pending=workerPending;workerPending=null;clearTimeout(pending.timer);pending.reject(Error('Analyse zurückgesetzt'));}
}
function searchDart(change,w,h,threshold,direction,options){
  if(performance.now()<workerFallbackUntil){
    return Promise.resolve(fallbackSearch(change,w,h,threshold,direction,options));
  }
  if(!visionWorker){
    const current=visionWorker=new Worker('vision-worker.js?v=25.4');
    current.onmessage=({data})=>{
      if(current!==visionWorker)return;
      const pending=workerPending;
      if(!pending||data.request!==pending.request)return;
      workerPending=null;clearTimeout(pending.timer);
      if(data.error)pending.reject(Error(data.error));else pending.resolve(data);
    };
    current.onerror=()=>{if(current===visionWorker)disposeWorker();};
    current.onmessageerror=current.onerror;
  }
  return new Promise((resolve,reject)=>{
    const request=++workerRequest;
    const timer=setTimeout(()=>{if(workerPending?.request===request)disposeWorker();},3500);
    workerPending={request,resolve,reject,timer};
    try{visionWorker.postMessage({request,change,width:w,height:h,threshold,direction,options},
      [change.buffer,options.novel.buffer]);}
    catch(error){clearTimeout(timer);workerPending=null;reject(error);}
  });
}
// An analysis failure is recoverable. Keep calibration, accepted darts and the
// last trusted reference; never manufacture a new empty board mid-visit.
function analysisFailed(error){
  analysisEpoch++;analysisTask++;analysisBusy=false;
  disposeWorker();changed=novel=null;endSearch();
  analysisError=true;
  analysisRetryAt=performance.now()+Math.min(4000,300*2**Math.min(4,analysisFailures++));
  retryObservation=!!empty;
  hub().feed(id,false);
  previous=null;quiet=0;clearFrames=0;clearConfirmed=false;loss=null;
  if(!empty&&transform&&!marking&&!joinAfterVisit&&!analysisPaused){
    armPending=true;armedVerify=false;samples=[];armButton.disabled=true;
    armRequestedAt=performance.now();
  }else if(armPending){samples=[];armRequestedAt=performance.now();}
  status('Trefferanalyse wird automatisch wiederhergestellt.');
  detectStatus('Analyse wird neu gestartet','checking');
  diagnostics.textContent='Analysefehler (automatischer Neustart): '+String(error?.message||error);
  console.warn('Kamera '+id+' Analyse:',error);
}
function resumeAnalysis(now){
  if(!analysisError)return true;
  if(now<analysisRetryAt)return false;
  analysisError=false;analysisAt=-Infinity;
  return true;
}
function signature(image){
  // Local differences around the calibrated wires ignore global brightness offsets.
  return points.map(([x,y])=>{
    const values=[];
    const width=raw.width;
    for(let dy=-9;dy<=9;dy+=3){
      for(let dx=-9;dx<=9;dx+=3){
        const px=Math.round(x)+dx,py=Math.round(y)+dy;
        if(px<0||py<0||px+2>=width||py+2>=raw.height)continue;
        const i=(py*width+px)*4+1;
        values.push(image[i]-image[i+8],image[i]-image[i+8*width]);
      }
    }
    return values;
  });
}
function geometryMatches(image){
  if(!geometry)return true;
  const patches=signature(image);
  let usable=0, shifted=0;
  patches.forEach((current,i)=>{
    const original=geometry[i];
    let dot=0,a=0,b=0;
    for(let k=0;k<original.length;k++){
      dot+=original[k]*current[k];
      a+=original[k]**2;
      b+=current[k]**2;
    }
    if(!original.length||a<original.length*100)return;
    usable++;
    if(dot<.48*Math.sqrt(a*b)||!b)shifted++;
  });
  return shifted<Math.max(4,Math.ceil(usable*.6));
}
function verifyGeometry(image){
  if(!geometryMatches(image)){
    driftFrames++;
    if(driftFrames===3)detectStatus('Kameraposition wird geprüft','checking');
    candidate=null;
    clearFrames=0;endSearch();previous=null;
    clearConfirmed=false;
    if(driftFrames>=3)hub().feed(id,false);
    if(driftFrames===8){
      detectStatus('Kamera verschoben oder verdeckt · Wertung pausiert','error');
      status('Scheibe freihalten. Falls die Schablone verrutscht ist, automatisch neu kalibrieren.');
    }
    return false;
  }
  if(driftFrames>=8)status('Kameraposition wiederhergestellt.');
  if(driftFrames>=3&&!armPending&&!armedVerify)detectStatus(empty?'Kameraposition geprüft':'Kamera wird vorbereitet …',empty?'ready':'setup');
  driftFrames=0;
  if(verifyFrames){
    verifyFrames--;
    hub().feed(id,false);
    if(!verifyFrames&&!armPending&&!armedVerify)detectStatus(empty?'Livebild geprüft · Scheibe kontrollieren':'Kamera wird vorbereitet …',empty?'ready':'setup');
    return false;
  }
  return true;
}
let lastFresh=0, lastRecovery=0, stalled=false, firstFrame=false, reconnectSent=false;
const status=message=>{if(byId('status').textContent!==message)byId('status').textContent=message;};

function confirmManualClear(){
  if(!empty||!transform||analysisPaused)return;
  analysisEpoch++;disposeWorker();deepAttempt=null;
  awaitingClear=true;rearmRequested='capture';canSetEmptyReference=false;
  clearFrames=0;clearConfirmed=false;candidate=null;motionWindow=0;quiet=0;
  loss=null;fallHistory=[];previous=null;
  // Wait for a new, stationary image after the human confirmation.
  detectStatus('Freie Scheibe bestätigt · neues Livebild wird geprüft','checking');
}
if(!phone)window.addEventListener('camera-manual-clear',()=>{
  if(!remote?.running)confirmManualClear();
});
function newMatch(){
  analysisEpoch++;disposeWorker();deepAttempt=null;
  lastPoint=null;candidate=null;tracked=[];previous=null;shotTurn=null;
  clearTurn=null;clearConfirmed=false;removedThisTurn=false;lastClearReport=-Infinity;
  motionWindow=quiet=movingFrames=clearFrames=0;
  loss=null;fallHistory=[];recentHand=lastFallFrame=-Infinity;
  rearmRequested=null;canSetEmptyReference=false;
  if(!empty||marking)return;
  reference=empty;referenceClear=false;clearCandidate=null;awaitingClear=true;
  if(!remote?.running)detectStatus('Neue Partie · freie Scheibe wird geprüft','checking');
}
if(!phone)window.addEventListener('score-render',e=>{if(e.detail==='start')newMatch();});
function prepareAdvance(){
  if(!empty)return;
  endSearch();clearFrames=0;clearConfirmed=false;clearCandidate=null;
  if(referenceClear&&!tracked.length&&!rearmRequested){
    awaitingClear=false;retryObservation=true;
    detectStatus('Erkennung bereit','ready');
  }else{
    awaitingClear=true;
    detectStatus('Darts entfernen · Scheibe wird geprüft','waiting');
  }
}
window.addEventListener('manual-advance',prepareAdvance);
rearmButton.onclick=()=>{
  if(remote?.running){remote.check();return;}
  if(!empty)return;
  if(rearmRequested==='capture')return;
  rearmRequested=canSetEmptyReference?'capture':'check';
  clearFrames=0;clearConfirmed=false;
  candidate=null;
  rearmButton.textContent=defaultRearmLabel();
  detectStatus(rearmRequested==='capture'?'Leere Referenz wird aufgenommen · Scheibe freihalten':
    'Leere Scheibe wird geprüft','checking');
};

function resetVision() {
  joinAfterVisit=false;stopMeasure();automatic=null;autoRms=0;
  remote?.stop();
  resetArm();armRequested=false;analysisPaused=false;liveCheck.textContent='Nur Livebild testen';
  analysisEpoch++;analysisError=false;analysisFailures=0;workerRetry=0;retryObservation=false;analysisTask++;analysisBusy=false;disposeWorker();
  hub().disconnect(id);
  diagnostics.textContent=boardInfo='';
  frames=sampleStart=0;
  geometry=null;
  driftFrames=verifyFrames=0;
  hub().feed(id,false);
  points=[];transform=null;marking=false;empty=null;reference=null;previous=null;
  frozen=null;fit=null;drag=null;uncertainty=0;calibrationOptions.hidden=true;
  lastPoint=null;candidate=null;lastTime=-1;measuredPixels=[];searchPixels=[];inverse=null;movingFrames=0;clearFrames=0;motionWindow=0;
  tracked=[];referenceClear=false;clearCandidate=null;awaitingClear=false;rearmRequested=null;canSetEmptyReference=false;quiet=0;
  clearTurn=null;clearConfirmed=false;removedThisTurn=false;
  rearmButton.textContent=defaultRearmLabel();
  rearmButton.hidden=true;
  detectStatus('Treffererkennung wartet auf Kamera und leere Referenz.');
}
async function show(stream,keepCalibration=false,channel=null) {
  remote?.detach();
  analysisEpoch++;analysisError=false;analysisFailures=0;workerRetry=0;retryObservation=false;analysisTask++;analysisBusy=false;disposeWorker();
  hub().disconnect(id);
  if(!keepCalibration){resetVision();loadedCalibration=false;}
  else verifyFrames=4;
  hub().feed(id,false);
  lastTime=-1;
  lastFresh=performance.now();
  lastRecovery=0;
  stalled=false;firstFrame=false;reconnectSent=false;
  recoverButton.hidden=true;
  previous=null;candidate=null;motionWindow=0;
  nativeState(true);
  liveControls.hidden=false;liveInfo.hidden=false;
  presentedCount=analysedCount=0;liveInfoAt=0;
  resetArm();armRequested=!!(transform&&!empty);
  joinAfterVisit=!!(keepCalibration&&!empty&&visitActive());
  if(joinAfterVisit)waitForVisit();
  lastDecoded=null;
  video.srcObject=stream;
  if(channel){
    if(resumeOnConnect){
      analysisPaused=false;
      liveCheck.textContent='Nur Livebild testen';
    }
    resumeOnConnect=false;
    usePhone.checked=true;
    remote?.attach(channel);
  }
  for(const track of stream.getVideoTracks()){
    track.addEventListener('unmute',()=>{if(video.srcObject===stream)video.play().catch(()=>{})});
  }
  try{await video.play();}catch(error){
    if(video.srcObject!==stream)return;
    recoverButton.hidden=false;
    detectStatus('Livebild starten · tippe auf Livebild neu starten','error');
    return;
  }
  if(video.srcObject!==stream)return;
  status(keepCalibration?'Kamera läuft wieder.':'Kamera verbunden. Kalibriere die Scheibe.');
  if(!keepCalibration&&!transform)detectStatus('Kamera verbunden · Kalibrierung erforderlich','setup');
}
function acquireCamera(){
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Kamera benötigt HTTPS oder localhost.');
  const deviceId=byId('devices').value;
  const config={width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:24,max:30}};
  if(deviceId)config.deviceId={exact:deviceId};
  else config.facingMode={ideal:'environment'};
  return navigator.mediaDevices.getUserMedia({video:config,audio:false});
}
async function startCapture(keepCalibration=false) {
  if(!captureRequest)captureRequest=(async()=>{
    const old=localStream;
    const sender=outgoingSender;
    const stream=await acquireCamera();
    const track=stream.getVideoTracks()[0];
    try{
      if(sender && sender===outgoingSender)await sender.replaceTrack(track);
    }catch(error){
      stream.getTracks().forEach(item=>item.stop());
      throw error;
    }
    localStream=stream;
    old?.getTracks().forEach(item=>item.stop());
    deviceKey='local-'+id+'-'+(track.getSettings().deviceId||'default');
    await show(stream,keepCalibration);
  })().finally(()=>{captureRequest=null;});
  await captureRequest;
}
byId('local').onclick=async()=>{
  try{
    await startCapture(Boolean(outgoingSender && video.srcObject===localStream));
    const devices=await navigator.mediaDevices.enumerateDevices();
    byId('devices').replaceChildren(new Option('Rückkamera / Standard',''));
    for(const device of devices.filter(device=>device.kind==='videoinput'))
      byId('devices').add(new Option(device.label || 'Kamera',device.deviceId));
    byId('devices').value=localStream.getVideoTracks()[0].getSettings().deviceId || '';
  }catch(error){status(error.message);detectStatus('Kamera nicht verfügbar','error');}
};
function installChannel(channel,connection){
  if(channel.label!=='dartcounter-video')return;
  recoveryChannel=channel;
  channel.onmessage=event=>{
    if(event.data!=='resume-video' || peer!==connection || !outgoingSender || document.hidden)return;
    const now=performance.now();
    if(now-outgoingRecoveryAt<6000)return;
    outgoingRecoveryAt=now;
    startCapture(true).then(()=>pairingStatus('Kameraübertragung neu gestartet.'))
      .catch(error=>pairingStatus('Kamera neu starten: '+error.message));
  };
}
async function recoverVideo(force){
  const stream=video.srcObject;
  if(!stream)return;
  if(force && stream===localStream){await startCapture(true);return;}
  if(force){
    video.srcObject=null;
    video.srcObject=stream;
    lastTime=-1;
  }
  video.play().catch(()=>{});
  if(recoveryChannel?.readyState==='open' && stream!==localStream && peer?.connectionState==='connected')
    recoveryChannel.send('resume-video');
}
recoverButton.onclick=()=>{
  detectStatus('Livebild wird wieder aufgenommen …');
  lastRecovery=performance.now();
  recoverVideo(true).catch(error=>detectStatus('Kamera konnte nicht neu starten: '+error.message));
  if(deviceKey?.startsWith('paired-')&&stalled&&!reconnectSent){
    reconnectSent=true;
    window.dispatchEvent(new CustomEvent('camera-stalled',{detail:id}));
  }
};
video.addEventListener('pause',()=>{
  if(video.srcObject&&!document.hidden&&!phone)video.play().catch(()=>{});
});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden && video.srcObject){
    video.play().catch(()=>{});
    if(outgoingSender && localStream?.getVideoTracks()[0]?.readyState==='ended')
      startCapture(true).catch(error=>pairingStatus(error.message));
  }
});
function newPeer(temporaryCamera) {
  stopPairing();
  const connection=new RTCPeerConnection({iceServers:[]});
  peer=connection;
  recoveryChannel=null;outgoingSender=null;
  connection.ondatachannel=event=>installChannel(event.channel,connection);
  let timeout;
  function releaseCamera() {
    temporaryCamera?.getTracks().forEach(track=>track.stop());
    temporaryCamera=null;
  }
  stopPairing=()=>{
    clearTimeout(timeout);
    releaseCamera();
    connection.close();
    if(peer===connection){recoveryChannel=null;outgoingSender=null;}
  };
  connection.onconnectionstatechange=()=>{
    if(peer!==connection) return;
    if(connection.connectionState==='connected') {
      clearTimeout(timeout);
      releaseCamera();
      pairingStatus('Kameras verbunden.');
    }
    if(connection.connectionState==='disconnected') {pairingStatus('Kameraverbindung unterbrochen.');detectStatus('Kameraverbindung unterbrochen','error');}
    if(connection.connectionState==='failed') {
      stopPairing();
      pairingStatus('Die Geräte erreichen sich nicht. Prüfe, ob beide im selben WLAN sind und das WLAN Geräteverbindungen erlaubt.');
    }
  };
  connection.ontrack=event=>{
    if(peer===connection) {deviceKey=null;show(event.streams[0] || new MediaStream([event.track])).catch(error=>pairingStatus(error.message));}
  };
  timeout=setTimeout(()=>{
    if(peer===connection && connection.connectionState!=='connected'){
      stopPairing();
      pairingStatus('Kopplung abgelaufen. Erzeuge auf dem Anzeigegerät einen neuen Empfangscode.');
    }
  },180000);
  return connection;
}
let stopPairing=()=>{};
function description(type) {
  const hint='Bitte den vollständigen '+(type==='offer'?'Empfangscode':'Antwortcode')+' einfügen.';
  let value;
  try { value=JSON.parse(byId('input').value); } catch { throw Error(hint); }
  if(value?.type!==type || typeof value.sdp!=='string') throw Error(hint);
  if(!/^a=candidate:/m.test(value.sdp)) throw Error('Dieser Code enthält keine Netzwerkadressen. Bitte App auf beiden Geräten neu laden und neue Codes erzeugen.');
  return value;
}
async function output(connection,offer) {
  byId('output').value='';
  pairingStatus('Netzwerkadressen werden gesammelt …');
  await connection.setLocalDescription(offer?await connection.createOffer():await connection.createAnswer());
  if(connection.iceGatheringState!=='complete'){
    await new Promise(resolve=>{
      const finish=()=>{clearTimeout(timer);connection.removeEventListener('icegatheringstatechange',check);resolve();};
      const check=()=>{if(connection.iceGatheringState==='complete') finish();};
      const timer=setTimeout(finish,12000);
      connection.addEventListener('icegatheringstatechange',check);check();
    });
  }
  if(peer!==connection || connection.signalingState==='closed') throw Error('Die Kopplung wurde unterbrochen. Bitte neu starten.');
  if(!/^a=candidate:/m.test(connection.localDescription.sdp)) {
    stopPairing();
    throw Error('Der Browser liefert keine Netzwerkadressen. Öffne die App direkt in Safari oder Chrome und erlaube den Kamerazugriff.');
  }
  byId('output').value=JSON.stringify(connection.localDescription);
}
function remoteAction(id,action){
  byId(id).onclick=async()=>{
    byId(id).disabled=true;
    try{await action();}catch(error){pairingStatus(error.message);}
    finally{byId(id).disabled=false;}
  };
}
remoteAction('offer',async()=>{
  if(!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection)
    throw Error('Öffne die HTTPS-Adresse direkt in Safari oder Chrome.');
  byId('output').value='';
  stopPairing();
  pairingStatus('Erlaube den Kamerazugriff für die lokale Kopplung.');
  // A live capture allows WebKit to include local ICE addresses.
  const temporaryCamera=localStream?.getVideoTracks().some(track=>track.readyState==='live') ?
    null : await navigator.mediaDevices.getUserMedia({video:true,audio:false});
  try {
    const connection=newPeer(temporaryCamera);
    connection.addTransceiver('video',{direction:'recvonly'});
    installChannel(connection.createDataChannel('dartcounter-video'),connection);
    await output(connection,true);
    pairingStatus('Empfangscode auf dem Kameragerät einfügen.');
  } catch(error) {
    temporaryCamera?.getTracks().forEach(track=>track.stop());
    stopPairing();
    throw error;
  }
});
remoteAction('answer',async()=>{
  byId('output').value='';
  const track=localStream?.getVideoTracks()[0];
  if(track?.readyState!=='live') throw Error('Starte zuerst die Kamera auf diesem Gerät.');
  const offer=description('offer');
  const connection=newPeer();
  try {
    await connection.setRemoteDescription(offer);
    outgoingSender=connection.addTrack(track,localStream);
    await output(connection,false);
    pairingStatus('Antwortcode auf dem Anzeigegerät einfügen. Diese Seite offen lassen.');
  } catch(error) {
    if(peer===connection) stopPairing();
    throw error;
  }
});
remoteAction('accept',async()=>{
  if(!peer || peer.signalingState!=='have-local-offer') throw Error('Auf diesem Tab ist kein Empfangscode mehr aktiv. Erzeuge hier einen neuen Empfangscode und bleib in diesem Tab. Die Antwort muss zu diesem neuen Code gehören.');
  const answer=description('answer');
  pairingStatus('Antwort übernommen. Direktverbindung wird aufgebaut …');
  await peer.setRemoteDescription(answer);
});
remoteAction('copy',async()=>{
  const field=byId('output');
  if(!field.value) throw Error('Erzeuge zuerst einen Code.');
  try {
    await navigator.clipboard.writeText(field.value);
    pairingStatus('Code kopiert.');
  } catch {
    field.focus();
    field.select();
    field.setSelectionRange(0,field.value.length);
    pairingStatus('Code markiert. Wähle im Menü „Kopieren“.');
  }
});

function canvasPoint(event){
  const rect=canvas.getBoundingClientRect();
  const scale=Math.min(rect.width/canvas.width,rect.height/canvas.height);
  return [(event.clientX-rect.left-(rect.width-canvas.width*scale)/2)/scale,
    (event.clientY-rect.top-(rect.height-canvas.height*scale)/2)/scale];
}
function previewPoint(x,y){
  const scale=Math.min(raw.width,raw.height)*.38/170;
  return [raw.width/2+x*scale,raw.height/2+y*scale];
}
function refreshCalibration(){
  const indices=anchors.map((_,i)=>i).filter(i=>points[i]);
  fit=null;
  if(indices.length>=4){
    try{fit=fitBoard(indices.map(i=>anchors[i].board),indices.map(i=>points[i]));}
    catch{}
  }
  inverse=fit?.project||previewPoint;
  byId('calibration-count').textContent=indices.length+' von '+anchors.length+' Punkten gesetzt'+
    (fit && indices.length>4?' · Abweichung Ø '+fit.rms.toFixed(1)+' mm':'');
  byId('save-calibration').disabled=indices.length!==anchors.length||!fit||Math.max(...fit.residuals)>5;
  const note=byId('calibration-note');
  note.textContent=indices.length===anchors.length && fit && Math.max(...fit.residuals)>5 ?
    'Größte Abweichung bei Punkt '+(fit.residuals.indexOf(Math.max(...fit.residuals))+1)+'. Prüfe diesen Punkt und die übrigen Drahtkreuzungen.' :
    'Markiere: '+anchors[Number(anchorSelect.value)].label+'.';
  paintCalibration();
}
function paintCalibration(){
  if(!frozen)return;
  context.drawImage(frozen,0,0);
  drawCalibration();
  if(automatic&&fit){
    const [x,y]=inverse(0,-134);
    const r=Math.max(11,Math.min(canvas.width,canvas.height)*.032);
    context.save();
    context.fillStyle='#beff48';context.beginPath();context.arc(x,y,r,0,Math.PI*2);context.fill();
    context.fillStyle='#10150d';context.textAlign='center';context.textBaseline='middle';
    context.font='bold '+Math.round(r*.96)+'px sans-serif';context.fillText('20',x,y);
    context.restore();return;
  }
  const selected=Number(anchorSelect.value);
  const marker=(point,label,color)=>{
    if(!point || !point.every(Number.isFinite))return;
    context.strokeStyle=color;context.fillStyle=color;context.lineWidth=2;
    context.beginPath();context.arc(...point,8,0,Math.PI*2);context.stroke();
    context.fillRect(point[0]-1,point[1]-1,2,2);
    context.font='bold 14px system-ui';context.fillText(label,point[0]+10,point[1]-8);
  };
  anchors.forEach((anchor,i)=>marker(points[i]||(fit||i===selected?inverse(...anchor.board):null),String(i+1),
    i===selected?'#ffd55a':points[i]?'#8aefba':'#adc6c0'));
  const focus=points[selected]||inverse(...anchors[selected].board);
  if(!focus.every(Number.isFinite))return;
  zoomContext.fillStyle='#0b1112';
  zoomContext.fillRect(0,0,zoom.width,zoom.height);
  zoomContext.imageSmoothingEnabled=false;
  zoomContext.drawImage(frozen,focus[0]-zoom.width/12,focus[1]-zoom.height/12,zoom.width/6,zoom.height/6,0,0,zoom.width,zoom.height);
  zoomContext.strokeStyle='#ffd55a';
  zoomContext.beginPath();
  zoomContext.moveTo(zoom.width/2-9,zoom.height/2);
  zoomContext.lineTo(zoom.width/2+9,zoom.height/2);
  zoomContext.moveTo(zoom.width/2,zoom.height/2-9);
  zoomContext.lineTo(zoom.width/2,zoom.height/2+9);
  zoomContext.stroke();

}
let autoJob=null,automatic=null,autoIndex=0,autoRms=0;
function stopMeasure(){
  if(autoJob){clearTimeout(autoJob.timer);autoJob.worker.terminate();autoJob=null}
}
function modeAuto(mode){
  calibrationOptions.dataset.mode=mode;
  byId('auto-review').hidden=mode!=='preview';
  byId('retry-board').hidden=mode==='busy';
  byId('edit-board').hidden=mode!=='preview';
  byId('save-calibration').hidden=mode==='busy';
  freezeButton.hidden=mode!=='manual';
  byId('save-calibration').textContent=mode==='preview'?'20 stimmt · Speichern & testen':'Speichern & testen';
}
function showAutomatic(){
  if(!automatic)return;
  points=automatic.sets[autoIndex].map(p=>p.slice());
  autoRms=automatic.rms;
  refreshCalibration();
  byId('calibration-count').textContent=automatic.count+' von 81 Referenzpunkten · Linienabweichung '+autoRms.toFixed(1)+' mm (geschätzt)';
  byId('calibration-note').textContent='Liegt die grüne 20 richtig? Sonst auf der Scheibe in die echte 20 tippen.';
  modeAuto('preview');
}
function autoStart(){
  if(!beginMarking())return;
  holdStill=true;
  const w=frozen.width,h=frozen.height,frame=frozen;
  const note=byId('calibration-note');
  modeAuto('busy');
  note.textContent='Bull und Ringe werden vermessen …';
  detectStatus('Kalibrierung läuft','checking');
  byId('calibration-count').textContent='';
  const finish=result=>{
    if(frame!==frozen||!marking)return;
    stopMeasure();
    if(result?.sets?.length!==20){
      modeAuto('manual');freezeButton.textContent='Livebild fortsetzen';
      refreshCalibration();note.textContent=(result?.error||'Automatik nicht verfügbar.')+' Starte manuell mit Doppel 20 / 1.';
      detectStatus('Manuelle Kalibrierung','setup');return;
    }
    automatic=result;autoIndex=0;showAutomatic();
    // The foreshortened side is farther from the camera. The tip points
    // towards the near side. Leave the existing choice for ambiguous views.
    if(!fit){modeAuto('manual');note.textContent='Automatische Punkte ungültig · bitte manuell markieren.';return;}
    const center=fit.project(0,0);
    const edge=Array.from({length:36},(_,i)=>fit.project(170*Math.cos(i*Math.PI/18),170*Math.sin(i*Math.PI/18)));
    const dx=Math.min(...edge.map(p=>p[0]))+Math.max(...edge.map(p=>p[0]))-2*center[0];
    const dy=Math.min(...edge.map(p=>p[1]))+Math.max(...edge.map(p=>p[1]))-2*center[1];
    if(Math.hypot(dx,dy)>Math.min(w,h)*.035){
      byId('direction').value=Math.abs(dx)>Math.abs(dy)?(dx<0?'-1,0':'1,0'):(dy<0?'0,-1':'0,1');
    }
    byId('auto-direction').value=byId('direction').value;
    detectStatus('Schablone und Spitzenrichtung prüfen','setup');
  };
  try{
    const scale=Math.min(1,1200/Math.max(w,h)),aw=Math.round(w*scale),ah=Math.round(h*scale);
    const canvas=document.createElement('canvas');canvas.width=aw;canvas.height=ah;
    const ctx=canvas.getContext('2d');ctx.drawImage(frame,0,0,aw,ah);
    const img=ctx.getImageData(0,0,aw,ah).data;
    const worker=new Worker('auto-board.js?v=25.4');
    autoJob={worker,timer:setTimeout(()=>finish(null),15000)};
    worker.onmessage=e=>{
      const r=e.data;if(r?.sets)r.sets=r.sets.map(set=>set.map(([x,y])=>[x*w/aw,y*h/ah]));
      finish(r);
    };worker.onerror=()=>finish(null);
    worker.postMessage({image:img,w:aw,h:ah},[img.buffer]);
  }catch{finish(null)}
}
byId('auto-calibrate').onclick=autoStart;
byId('retry-board').onclick=autoStart;
byId('auto-direction').onchange=()=>{byId('direction').value=byId('auto-direction').value};
byId('edit-board').onclick=()=>{
  automatic=null;autoRms=0;modeAuto('manual');freezeButton.textContent='Livebild fortsetzen';refreshCalibration();
};

byId('calibrate').onclick=()=>beginMarking();
function beginMarking(){
  const direct=latestJPEG&&performance.now()-lastJPEG<1200&&(manualPreview||performance.now()-lastFresh>1200);
  if(!direct&&(video.readyState<2||!video.videoWidth||!video.videoHeight)){status('Starte zuerst die Kamera.');return;}
  resetVision();modeAuto("manual");
  if(!direct){
    const nativeScale=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
    canvas.width=raw.width=Math.round(video.videoWidth*nativeScale);
    canvas.height=raw.height=Math.round(video.videoHeight*nativeScale);
  }
  marking=true;holdStill=false;freezeButton.textContent='Bild zum Markieren anhalten';
  frozen=document.createElement('canvas');
  frozen.width=raw.width;frozen.height=raw.height;
  frozen.getContext('2d').drawImage(direct?latestJPEG:video,0,0,raw.width,raw.height);
  anchorSelect.value='0';
  calibrationOptions.hidden=false;
  status('Scheibe frei lassen und neun Punkte im Livebild markieren.');
  detectStatus('Kalibrierung · Livebild','setup');
  refreshCalibration();return true;
}
anchorSelect.onchange=refreshCalibration;
for(const [id,dx,dy] of [['nudge-left',-1,0],['nudge-up',0,-1],['nudge-down',0,1],['nudge-right',1,0]]){
  byId(id).onclick=()=>{
    if(!marking)return;
    const i=Number(anchorSelect.value);
    const [x,y]=points[i]||inverse(...anchors[i].board);
    points[i]=[Math.min(raw.width,Math.max(0,x+dx)),Math.min(raw.height,Math.max(0,y+dy))];
    refreshCalibration();
  };
}

canvas.addEventListener('pointerdown',event=>{
  if(!marking||drag)return;
  const point=canvasPoint(event);
  if(point[0]<0 || point[1]<0 || point[0]>raw.width || point[1]>raw.height)return;
  if(autoJob)return;
  if(automatic){
    const [x,y]=fit.map(...point);
    if(Math.hypot(x,y)<27||Math.hypot(x,y)>240)return;
    const offset=Math.round(Math.atan2(x,-y)*10/Math.PI);
    if(offset%2){byId('calibration-note').textContent='Bitte mittig ins schwarze 20-Feld tippen. Bei abweichenden Farben manuell markieren.';return}
    autoIndex=(autoIndex+offset+20)%20;showAutomatic();return;
  }
  const rect=canvas.getBoundingClientRect();
  const tapRadius=22/Math.min(rect.width/canvas.width,rect.height/canvas.height);
  let nearest=Number(anchorSelect.value);
  let distance=tapRadius;
  for(let i=0;i<points.length;i++){
    if(!points[i])continue;
    const d=Math.hypot(points[i][0]-point[0],points[i][1]-point[1]);
    if(d<distance){nearest=i;distance=d;}
  }
  if(!points[Number(anchorSelect.value)])nearest=Number(anchorSelect.value);
  drag={id:event.pointerId,index:nearest,newPoint:!points[nearest]};
  canvas.setPointerCapture(event.pointerId);
  points[nearest]=point;
  anchorSelect.value=String(nearest);
  refreshCalibration();
});
canvas.addEventListener('pointermove',event=>{
  if(!drag||event.pointerId!==drag.id)return;
  const [x,y]=canvasPoint(event);
  points[drag.index]=[Math.min(raw.width,Math.max(0,x)),Math.min(raw.height,Math.max(0,y))];
  refreshCalibration();
});
function endDrag(event){
  if(!drag||event.pointerId!==drag.id)return;
  if(drag.newPoint){
    const unmarked=anchors.findIndex((_,i)=>!points[i]);
    if(unmarked!==-1)anchorSelect.value=String(unmarked);
  }
  drag=null;
  refreshCalibration();
}
canvas.addEventListener('pointerup',endDrag);
canvas.addEventListener('pointercancel',endDrag);
function installCalibration(){
  const width=raw.width,height=raw.height;
  const mask=new Int32Array(width*height),search=new Int32Array(width*height);
  let length=0,searchLength=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const xy=fit.map(x,y);
    const r2=xy[0]*xy[0]+xy[1]*xy[1];
    if(r2<=195*195)mask[length++]=y*width+x;
    if(r2<=235*235)search[searchLength++]=y*width+x;
  }
  if(length<width*height*.05 || length>width*height*.9){
    status('Die Scheibe nimmt zu wenig oder zu viel Bildfläche ein. Richte die Kamera neu aus.');
    return false;
  }
  transform=fit.map;inverse=fit.project;uncertainty=Math.max(fit.rms,autoRms);
  measuredPixels=mask.subarray(0,length);searchPixels=search.subarray(0,searchLength);
  boardInfo=describeBoard();
  sampleStart=0;
  marking=false;frozen=null;calibrationOptions.hidden=true;
  status('Scheibe frei lassen · die Erkennung startet automatisch.');
  detectStatus('Kamera wird vorbereitet …','checking');
  return true;
}
byId('save-calibration').onclick=()=>{
  if(autoJob||!marking||!fit||byId('save-calibration').disabled)return;
  // Save wire contrasts on the display even if analysis runs on the phone.
  const snapshot=frozen;
  if(!installCalibration()){
    byId('calibration-note').textContent='Bildgröße prüfen und neu vermessen.';
    return;
  }
  if(snapshot)geometry=signature(snapshot.getContext('2d').getImageData(0,0,raw.width,raw.height).data);
  automatic=null;
  save();
  window.dispatchEvent(new CustomEvent('board-calibrated',{detail:id}));
  beginReference();

};
byId('direction').addEventListener('change',save);
sensitivity.addEventListener('change',save);
let deepAttempt=null;
function setReference(image, refineCalibration=true){
  endSearch();deepDarts.start();
  empty=image;reference=image;referenceClear=true;clearCandidate=null;tracked=[];awaitingClear=false;rearmRequested=null;canSetEmptyReference=false;
  if(window.BoardRegistration){
    if(refineCalibration){
      const refined=window.BoardRegistration.refine(fit,image,raw.width,raw.height);
      transform=refined.map;inverse=refined.project;
      boardInfo=describeBoard()+(refined.count?' · '+refined.count+'/40 Farbfelder vermessen':' · Markierungen aktiv');
    }
    stabilize=window.BoardRegistration.tracker(image,raw.width,raw.height,measuredPixels);
  }
  boardColors=readBoardColors(image,raw.width,raw.height,inverse);
  rearmButton.textContent=defaultRearmLabel();
  lastPoint=null;candidate=null;clearFrames=0;motionWindow=0;clearConfirmed=false;
  fallHistory=[];loss=null;recentHand=lastFallFrame=-Infinity;
  rearmButton.hidden=false;
}
function beginReference(){
  if(!transform||marking||analysisPaused)return;
  joinAfterVisit=false;remote?.stop();armRequested=false;
  analysisEpoch++;disposeWorker();analysisError=false;analysisFailures=0;workerRetry=0;retryObservation=false;analysisTask++;analysisBusy=false;
  hub().disconnect(id);resetArm();hub().feed(id,false);
  empty=reference=previous=null;referenceClear=false;clearCandidate=null;tracked=[];lastPoint=candidate=null;
  movingFrames=clearFrames=motionWindow=quiet=noiseFloor=0;
  clearTurn=null;clearConfirmed=false;removedThisTurn=false;
  awaitingClear=false;rearmRequested=null;canSetEmptyReference=false;
  rearmButton.textContent=defaultRearmLabel();
  rearmButton.hidden=true;
  if(remote?.active&&usePhone.checked&&remote.start({points,w:raw.width,h:raw.height,autoRms})){
    phoneImages=0;
    detectStatus('Handy bereitet Erkennung vor …','checking');status('Scheibe frei lassen · Start am Handy …');
    return;
  }
  armPending=true;armRequestedAt=performance.now();
  armButton.disabled=true;
  status('Scheibe frei lassen · automatischer Start …');
  detectStatus('Referenz wird automatisch erstellt …','checking');
}
armButton.onclick=()=>{
  if(analysisPaused){liveCheck.click();return;}
  if(!transform||marking){status('Starte zuerst die automatische oder manuelle Kalibrierung.');return;}
  if(stalled&&!remote?.active){recoverButton.click();return;}
  if(tracked.length){if(!rearmRequested)rearmButton.click();return;}
  beginReference();
};
// Combine three distinct frames. A few flickering pixels, codec noise and
// global exposure changes must not block a test. Reject large occlusions only.
function referenceFrame(image){
  samples.push(image);
  if(samples.length<3)return;
  const [a,b,c]=samples;
  const ab=brightnessOffset(a,b), cb=brightnessOffset(c,b);
  const hist=new Uint32Array(256);
  const stride=Math.max(1,Math.floor(measuredPixels.length/7000));
  let n=0,large=0;
  for(let i=0;i<measuredPixels.length;i+=stride){
    const p=measuredPixels[i];
    const d=Math.min(255,Math.max(colorDistance(a,b,p,ab),colorDistance(c,b,p,cb)));
    hist[d]++;n++;
    if(d>56)large++;
  }
  // Only delay capture for a broad moving obstruction. Isolated changes
  // are not evidence of a hand and cannot hold the reference gate open.
  if(large>n*.085&&areaInMotion(a,b,ab,56,.075)){samples.shift();return;}
  let q=0,sum=hist[0];
  while(q<255&&sum<n*.97)sum+=hist[++q];
  noiseFloor=Math.min(38,Math.max(0,q+3));
  // Reuse the oldest frame, never mutate the current frame.
  for(let j=0;j<measuredPixels.length;j++){
    const k=measuredPixels[j]*4;
    for(let i=0;i<3;i++){
      const x=a[k+i]-ab[i],y=b[k+i],z=c[k+i]-cb[i];
      a[k+i]=x+y+z-Math.min(x,y,z)-Math.max(x,y,z);
    }
  }
  geometry=signature(a);save();setReference(a);samples=[];
  armPending=false;armedVerify=true;
}
const unshifted=[0,0,0];
function colorDistance(a,b,i,offset=unshifted){
  const k=i*4;
  return Math.max(Math.abs(a[k]-b[k]-offset[0]),Math.abs(a[k+1]-b[k+1]-offset[1]),Math.abs(a[k+2]-b[k+2]-offset[2]));
}
function brightnessOffset(image,baseline){
  const offsets=[[],[],[]];
  const stride=Math.max(1,Math.floor(measuredPixels.length/53));
  for(let n=0;n<measuredPixels.length;n+=stride){
    const k=measuredPixels[n]*4;
    for(let c=0;c<3;c++)offsets[c].push(image[k+c]-baseline[k+c]);
  }
  return offsets.map(values=>Math.max(-45,Math.min(45,values.sort((a,b)=>a-b)[Math.floor(values.length/2)]||0)));
}
// Some phones change gain (in addition to an additive brightness shift).
// Estimate it from widely distributed unchanged board pixels. Only retry
// the rejected observation when a single gain explains almost all samples.
function correctExposure(image,base){
  // Robust affine photometric model from unchanged board regions, independent
  // per channel. Discard local motion and clipped samples from the fit.
  const step=Math.max(1,Math.floor(measuredPixels.length/1100)),samples=[];
  for(let n=0;n<measuredPixels.length;n+=step){
    const i=4*measuredPixels[n];samples.push(i);
  }
  if(samples.length<100)return null;
  const models=[];
  for(let c=0;c<3;c++){
    const bins=Array.from({length:8},()=>[]);
    for(const i of samples){
      const a=base[i+c],b=image[i+c];
      if(a>15&&a<240&&b>12&&b<243)bins[Math.min(7,a>>5)].push([a,b]);
    }
    const points=bins.filter(x=>x.length>=8).map(x=>{
      x.sort((a,b)=>(a[1]-a[0])-(b[1]-b[0]));return x[Math.floor(x.length/2)];
    }).sort((a,b)=>a[0]-b[0]);
    if(points.length<2){models.push([1,0]);continue;}
    const slopes=[];
    for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
      if(points[j][0]-points[i][0]>=35)slopes.push((points[j][1]-points[i][1])/(points[j][0]-points[i][0]));
    }
    slopes.sort((a,b)=>a-b);
    const gain=Math.max(.6,Math.min(1.6,slopes[Math.floor(slopes.length/2)]||1));
    const offs=points.map(([a,b])=>b-gain*a).sort((a,b)=>a-b);
    models.push([gain,offs[Math.floor(offs.length/2)]||0]);
  }
  if(models.every(([g,o])=>Math.abs(g-1)<.045&&Math.abs(o)<12))return null;
  let good=0,before=0,after=0;
  for(const i of samples){
    let raw=0,error=0;
    for(let c=0;c<3;c++){
      const [g,o]=models[c],expected=Math.max(0,Math.min(255,g*base[i+c]+o));
      raw=Math.max(raw,Math.abs(image[i+c]-base[i+c]));
      error=Math.max(error,Math.abs(image[i+c]-expected));
    }
    if(error<15)good++;before+=Math.min(80,raw);after+=Math.min(80,error);
  }
  if(good<.88*samples.length||after>before*.65)return null;
  const copy=image.slice();
  for(let i=0;i<copy.length;i+=4)for(let c=0;c<3;c++){
    const [g,o]=models[c];copy[i+c]=(copy[i+c]-o)/g;
  }
  return copy;
}

function areaInMotion(a,b,offset,limit,fraction){
  const step=Math.max(1,Math.floor(measuredPixels.length/4800)),w=raw.width;
  let dense=0;
  for(let n=0;n<measuredPixels.length;n+=step){
    const i=measuredPixels[n];
    if(colorDistance(a,b,i,offset)<limit)continue;
    let neighbours=0;
    for(const delta of [-2,2,-2*w,2*w])if(colorDistance(a,b,i+delta,offset)>=limit)neighbours++;
    if(neighbours>=3&&++dense>fraction*measuredPixels.length/step)return true;
  }
  return false;
}
function difference(a,b,threshold,values,offset){
  let count=0;
  const shift=offset||unshifted, r=shift[0],g=shift[1],bl=shift[2];
  const mask=values&&searchPixels.length?searchPixels:measuredPixels;
  for(let n=0;n<mask.length;n++){
    const i=mask[n],k=i*4;
    const value=Math.max(Math.abs(a[k]-b[k]-r),Math.abs(a[k+1]-b[k+1]-g),Math.abs(a[k+2]-b[k+2]-bl));
    if(value>=threshold){
      count++;
      if(values)values[i]=value;
    }
  }
  return count;
}
// Remember the appearance of each new dart relative to just before it landed.
function sampleDart(shape,image,boardPoint,background=empty){
  const {pixels:component,axis,length,frontWidth,point}=shape;
  const pixels=[],fingerprint=[];
  const stride=Math.max(1,Math.floor(component.length/160));
  const currentShift=brightnessOffset(image,empty);
  const oldShift=background===empty?unshifted:brightnessOffset(background,empty);
  const shift=currentShift.map((value,i)=>value-oldShift[i]);
  for(let n=0;n<component.length;n+=stride){
    const i=component[n],k=i*4;
    const signal=colorDistance(image,background,i,shift);
    if(signal<16)continue;
    pixels.push([i,signal]);
    const old=[background[k],background[k+1],background[k+2]];
    const [channel]=[0,1,2].sort((a,b)=>Math.abs(image[k+b]-old[b]-shift[b])-Math.abs(image[k+a]-old[a]-shift[a]));
    // Store two scalar appearances rather than retaining a full frame per dart.
    fingerprint.push([k+channel,old[channel]-oldShift[channel],image[k+channel]-currentShift[channel],empty[k+channel]]);
  }
  if(fingerprint.length<8&&background!==empty)return sampleDart(shape,image,boardPoint,empty);
  return {boardPoint,point,axis,length,frontWidth,pixels,fingerprint,shaftOnly:shape.shaftOnly};
}
function dartGone(dart,image,shift,local=false){
  if(dart.fingerprint.length<5)return null;
  let restored=0,present=0,usable=0;
  const w=raw.width,h=raw.height;
  for(const [k,before,after,emptyValue] of dart.fingerprint){
    let delta=shift[k%4];
    if(local){
      const i=Math.floor(k/4),x=i%w,y=Math.floor(i/w),c=k%4;
      const samples=[];
      // Sample an annulus outside the shaft. Median local illumination
      // compensates shadows and uneven lighting without erasing a thin dart.
      for(const [dx,dy] of [[-11,0],[11,0],[0,-11],[0,11],[-8,-8],[8,-8],[-8,8],[8,8]]){
        if(x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;
        const j=4*(i+dx+dy*w)+c;
        samples.push(image[j]-empty[j]);
      }
      if(samples.length>=5){
        samples.sort((a,b)=>a-b);
        delta+=Math.max(-32,Math.min(32,samples[Math.floor(samples.length/2)]-delta));
      }
    }
    const current=image[k]-delta;
    const distanceBefore=Math.abs(current-before),distanceEmpty=Math.abs(current-emptyValue);
    const distanceAfter=Math.abs(current-after);
    // For overlapping darts a sample may not differ from the original empty
    // board. Such samples cannot prove the continued presence of a dart.
    if(Math.max(Math.abs(after-before),Math.abs(after-emptyValue))<16)continue;
    usable++;
    const backToBefore=distanceBefore<=Math.max(12,.42*Math.abs(after-before));
    const backToEmpty=distanceEmpty<=Math.max(12,.42*Math.abs(after-emptyValue));
    if((backToBefore&&distanceBefore<distanceAfter)||(backToEmpty&&distanceEmpty<=distanceAfter))restored++;
    else if(distanceAfter+5<distanceEmpty&&distanceAfter<=Math.max(12,.44*Math.abs(after-before)))present++;
  }
  if(usable<5)return null;
  if(present>=Math.max(3,usable*.30))return false;
  return restored>=usable*.62?true:null;
}
function clearBoard(image,threshold,w,allowRecovery=false,releasePhase=false){
  const shift=brightnessOffset(image,empty);
  function analyse(frame,offset,aligned=false,local=false){
    let restored=0,present=0;
    for(const dart of tracked){
      const gone=dartGone(dart,frame,offset,local);
      if(gone===false)present++;
      if(gone===true)restored++;
    }
    // A genuinely visible tracked dart vetoes clearance even if an empty-board
    // classifier would miss its thin shaft.
    if(present)return false;
    const allRestored=tracked.length>0&&restored===tracked.length;
    const broad=areaInMotion(frame,empty,offset,Math.max(44,threshold+10),.026);
    if(broad&&!(local&&releasePhase&&allRestored))return false;
    const limit=Math.max(26,threshold+(allRestored?12:5));
    const cols=Math.ceil(w/32);
    const dense=new Uint16Array(cols*Math.ceil(raw.height/32));
    let cluster=false;
    for(const i of measuredPixels){
      if(colorDistance(frame,empty,i,offset)<limit)continue;
      let neighbours=0;
      for(const delta of [-w,w,-1,1,-w-1,-w+1,w-1,w+1])
        if(colorDistance(frame,empty,i+delta,offset)>=limit)neighbours++;
      if(neighbours<3)continue;
      const tile=Math.floor(i/w/32)*cols+Math.floor((i%w)/32);
      if(++dense[tile]>=(allRestored?16:12)){cluster=true;break;}
    }
    if(!cluster&&!broad)return local?2:true;
    // Only ignore scattered wire/codec changes on a stationary board. A
    // tracked object we cannot confidently explain still needs strict evidence.
    if(!allowRecovery||!window.DartClearModel)return false;
    const f=window.DartClearModel.features(frame,empty,measuredPixels,w,offset);
    if(allRestored&&f[0]<Math.log(9)&&f[2]<Math.log(100))return 2;
    // The stronger, independent free-board classifier is appropriate only
    // after a completed visit AND local disappearance evidence of every
    // tracked dart. Unknown untracked shapes still need strict verification.
    if(local&&releasePhase&&allRestored&&window.DartClearModel.free(frame,empty,measuredPixels,w,offset))return 2;
    return aligned&&f[0]<Math.log(4)&&f[2]<Math.log(28)?2:false;
  }
  const direct=analyse(image,shift);
  if(direct)return direct;
  if(!allowRecovery)return false;
  // Uneven exposure alone can leave a stale silhouette at the previously
  // sampled coordinates. Verify disappearance locally after the hand is gone.
  if(releasePhase&&tracked.length){
    const compensated=analyse(image,shift,false,true);
    if(compensated)return compensated;
  }
  // A small residual shake can make a stored dart footprint overlap a wire.
  // Estimate translation from widely distributed reference pixels, not from
  // the darts. Only use a correction when it substantially improves the
  // whole-board agreement and then recheck BOTH footprints and local objects.
  const h=raw.height,stride=Math.max(1,Math.floor(measuredPixels.length/1700));
  const probes=[];
  for(let n=0;n<measuredPixels.length;n+=stride){
    const i=measuredPixels[n],x=i%w,y=Math.floor(i/w);
    if(x>=5&&x<w-5&&y>=5&&y<h-5)probes.push(i);
  }
  if(probes.length<80)return false;
  function cost(dx,dy){
    const delta=dx+dy*w;let sum=0;
    for(const i of probes){
      const k=i*4,j=(i+delta)*4;
      sum+=Math.min(60,Math.max(Math.abs(image[j]-empty[k]-shift[0]),
        Math.abs(image[j+1]-empty[k+1]-shift[1]),Math.abs(image[j+2]-empty[k+2]-shift[2])));
    }
    return sum/probes.length;
  }
  const initial=cost(0,0);
  if(initial<3)return false;
  let best=initial,dx=0,dy=0;
  for(let y=-4;y<=4;y++)for(let x=-4;x<=4;x++){
    if(!x&&!y)continue;
    const error=cost(x,y);
    if(error<best){best=error;dx=x;dy=y;}
  }
  if((!dx&&!dy)||best>initial*.7||best>18)return false;
  const aligned=image.slice(),left=Math.max(0,-dx),right=Math.min(w,w-dx);
  for(let y=Math.max(0,-dy);y<Math.min(h,h-dy);y++){
    const start=((y+dy)*w+left+dx)*4;
    aligned.set(image.subarray(start,start+(right-left)*4),(y*w+left)*4);
  }
  const alignedOffset=brightnessOffset(aligned,empty);
  return analyse(aligned,alignedOffset,true)||
    (releasePhase&&tracked.length?analyse(aligned,alignedOffset,true,true):false);
}
function watchForFall(image,threshold,w,turn,broadMotion){
  if(!hub().knock||!tracked.length||awaitingClear||rearmRequested||turnLocked()||hub().hold){
    loss=null;
    return false;
  }
  const now=performance.now();
  if(now-lastFallFrame>450)loss=null;
  lastFallFrame=now;
  const offset=brightnessOffset(image,empty);
  const states=tracked.map(dart=>dartGone(dart,image,offset));
  const fallen=tracked.filter((dart,i)=>{
    const gone=states[i];
    if(gone===false)dart.handRemoval=false;
    if(gone===true&&now-recentHand<900)dart.handRemoval=true;
    return gone===true&&!dart.handRemoval;
  });
  if(!fallen.length||broadMotion){
    loss=null;
    return false;
  }
  const key=fallen.map(dart=>dart.shotId).join(',');
  if(loss?.key!==key)loss={key,at:now,frames:0};
  candidate=null;
  if(++loss.frames<3||now-loss.at<210)return true;
  const survivors=tracked.filter(dart=>!fallen.includes(dart));
  // Loss alone cannot prove a new throw or a zero.
  if(!hub().knock(id,{turn,shotIds:fallen.map(dart=>dart.shotId),
    automatic:false})){
    loss=null;
    return false;
  }
  tracked=survivors;
  motionWindow=0;reference=image;referenceClear=false;loss=null;fallHistory=[];lastPoint=null;
  clearFrames=0;clearConfirmed=false;
  hub().occupied(id);
  detectStatus('Dart erfasst · Prüfung nach Aufnahme',hub().hold?'review':'hit');
  return true;
}
// An edge moving a pixel (autofocus or compression) can look like a shaft.
// Require independent contrast along the object, not just the tip or wire.
function newMaterial(shape,image,base,offset,width,threshold){
  const limit=Math.max(17,threshold);
  const component=shape.pixels,stride=Math.max(1,Math.floor(component.length/160));
  let samples=0,strong=0,min=Infinity,max=-Infinity;
  for(let n=0;n<component.length;n+=stride){
    const i=component[n],k=i*4;
    samples++;
    const r=image[k]-offset[0],g=image[k+1]-offset[1],b=image[k+2]-offset[2];
    let best=Infinity;
    for(const delta of [0,-1,1,-width,width]){
      const p=4*(i+delta);
      if(p<0||p>=base.length)continue;
      best=Math.min(best,Math.max(Math.abs(r-base[p]),Math.abs(g-base[p+1]),Math.abs(b-base[p+2])));
    }
    if(best<limit)continue;
    const d=(i%width)*shape.axis[0]+Math.floor(i/width)*shape.axis[1];
    min=Math.min(min,d);max=Math.max(max,d);strong++;
  }
  return strong>=Math.max(5,samples*.13)&&max-min>=Math.min(9,shape.length*.3);
}
// A throw search has a fixed lifetime. Never let a flickering contour keep
// refreshing the same attempt, or overwrite the last accepted board image.
let rebound=null;
function endSearch(){
  candidate=null;deepAttempt=null;motionWindow=0;shotTurn=null;rebound=null;
}
function impactSample(shape,image,w,h,changeCount){
  if(shape.partial||shape.shaftOnly||shape.recovered||shape.length<22||shape.frontWidth<1.5||
    shape.pixels.length<40||shape.length<3*shape.width||changeCount>shape.pixels.length*4||
    performance.now()-recentHand<900)return null;
  const point=transform(...shape.point);
  if(!Number.isFinite(Math.hypot(...point))||Math.hypot(...point)>172)return null;
  if(window.DartEventModel?.evaluate(reference,image,w,h,shape.point)?.bin!==2)return null;
  const dart=sampleDart(shape,image,point,reference);
  if(dart.pixels.filter(([,signal])=>signal>=60).length<20)return null;
  return dart;
}
function possibleBounce(image,delta,threshold,now){
  const dart=candidate?.impact;
  if(!dart||candidate.length<2||now-onset>850||now-recentHand<900||
    delta>Math.max(threshold,Math.floor(dart.pixels.length*.2)))return false;
  const shift=brightnessOffset(image,empty);
  if(dartGone(dart,image,shift)!==true||tracked.some(t=>dartGone(t,image,shift)!==false))return false;
  rebound={dart,reference,turn:shotTurn,at:now,start:onset};
  candidate=null;deepAttempt=null;
  return true;
}
async function observe(image,w,h,epoch) {
  const actualImage=image;
  // Compare all motion, dart fingerprints and clear-board evidence in the
  // same exposure space. Keep the original frame for saturated-reflection
  // checks and explicit manual reference capture.
  if(empty&&!armPending&&rearmRequested!=='capture'){
    const offset=brightnessOffset(image,empty);
    const stride=Math.max(1,Math.floor(measuredPixels.length/1700));let changed=0,probed=0;
    for(let n=0;n<measuredPixels.length;n+=stride){
      probed++;if(colorDistance(image,empty,measuredPixels[n],offset)>=24)changed++;
    }
    if(changed>probed*.025)image=correctExposure(image,empty)||image;
  }
  try{
    await processObservation(image,w,h,epoch,actualImage);
    return image;
  }finally{
    if(epoch===analysisEpoch&&!motionWindow)endSearch();
  }
}
async function processObservation(image,w,h,epoch,actualImage=image) {
  if(armPending){referenceFrame(image);return;}
  if(cameraState.textContent==='Analyse wird neu gestartet')detectStatus('Erkennung bereit','ready');
  if(!previous||!empty)return;
  if(armedVerify){
    // A further image must arrive after the reference was taken.
    resetArm();
    status('Dart-Erkennung bereit.');
    detectStatus('Erkennung bereit','ready');
    return;
  }
  const observationTurn=hub().turn();
  const held=!!hub().hold||(!hub().testing&&turnLocked());
  if(wasHeld&&!held&&!awaitingClear&&!rearmRequested)retryObservation=true;
  wasHeld=held;
  if(observationTurn!==clearTurn){
    const hadTurn=clearTurn!==null;
    endSearch();
    // If cleared just before the display switched player, do NOT wait for
    // another hand movement. Search the next stable scene against that
    // verified empty frame, including a dart that landed during the sync gap.
    if(hadTurn&&referenceClear&&!tracked.length&&!rearmRequested){
      awaitingClear=false;retryObservation=true;
    }else if(hadTurn&&tracked.length){
      awaitingClear=true;
    }
    clearTurn=observationTurn;
    clearFrames=0;clearConfirmed=false;removedThisTurn=false;
    fallHistory=[];loss=null;recentHand=lastFallFrame=-Infinity;
  }
  const high=sensitivity.value==='high', robust=sensitivity.value==='robust';
  const threshold=Math.max(high?13:robust?24:19,noiseFloor-(high?5:0));
  const minPixels=high?12:robust?27:18;
  let illumination=brightnessOffset(image,previous);
  let still=difference(image,previous,threshold,null,illumination);
  let motionImage=image;
  if(still>measuredPixels.length*.025){
    const normalized=correctExposure(image,previous);
    if(normalized){motionImage=normalized;illumination=brightnessOffset(motionImage,previous);still=difference(motionImage,previous,threshold,null,illumination);}
  }
  const motionThreshold=tracked.length?Math.max(6,Math.floor(minPixels*.3)):
    Math.max(8,Math.floor(minPixels*.55));
  const frameTime=performance.now();
  const searchLimit=candidate?Math.min(3800,Math.max(1800,analysisCost*9)):Math.max(1300,Math.min(2700,analysisCost*7));
  if(!motionWindow||frameTime-onset>searchLimit||shotTurn!==observationTurn)endSearch();
  if(retryObservation&&!motionWindow&&!awaitingClear&&!rearmRequested&&!turnLocked()&&!hub().hold){
    // A worker can fail after impact but before the stable tip is committed.
    // Retry once against the unchanged accepted-dart reference.
    hub().feed(id,true);
    onset=frameTime;shotTurn=observationTurn;motionWindow=18;
    retryObservation=false;
  }
  if(still>=motionThreshold){
    if(!motionWindow){onset=frameTime;shotTurn=observationTurn;motionWindow=18;}
  }else if(motionWindow)motionWindow--;
  // Coherent motion blocks the shape search while hands obscure the board.
  const broadMotion=still>measuredPixels.length*.012 &&
    areaInMotion(motionImage,previous,illumination,Math.max(45,threshold+12),.008);
  if(broadMotion){recentHand=frameTime;rebound=null;deepAttempt=null;retryObservation=false;clearCandidate=null;}
  quiet=broadMotion?0:quiet+1;
  movingFrames=quiet===0?movingFrames+1:0;
  if(movingFrames===10)detectStatus('Große Bildänderung · Blick auf die Scheibe freihalten','checking');
  if(quiet>=2&&!awaitingClear&&!rearmRequested&&(cameraState.textContent.startsWith('Große Bildänderung')||cameraState.textContent.startsWith('Livebild zurück · wird geprüft')))detectStatus('Erkennung bereit','ready');
  if(quiet<(robust?3:2)){
    candidate=null;clearFrames=0;clearConfirmed=false;hub().occupied(id);
    return;
  }
  const watchClear=hub().watchClear??(!hub().testing&&turnLocked());
  // A bounce can be the only recorded dart. A bare board in that case
  // is not a removal and must not interrupt the next impact check.
  if(tracked.length||awaitingClear||rearmRequested||(watchClear&&(!motionWindow||hub().hold||turnLocked()))){
    const now=performance.now();
    const reportDue=!clearConfirmed||now-lastClearReport>=480;
    if(!reportDue&&still<motionThreshold&&!motionWindow&&!rearmRequested)return;
    const takingReference=rearmRequested==='capture';
    const releasePhase=awaitingClear||turnLocked()||hub().hold;
    const cleared=takingReference?
      !areaInMotion(image,previous,illumination,Math.max(25,threshold+4),.004):
      clearBoard(image,threshold,w,quiet>=3&&rearmRequested!=='capture'&&!broadMotion,releasePhase);
    if(cleared){
      if(!clearConfirmed){
        if(!clearFrames++){
          clearSince=now;
          if(!takingReference&&cleared===true)clearCandidate=image;
        }
        const needsStrongWait=takingReference||cleared===2||!releasePhase;
        if(clearFrames<(takingReference?5:needsStrongWait?3:2)||
          now-clearSince<(takingReference?650:needsStrongWait?320:170))return;
        removedThisTurn||=tracked.some(dart=>dart.turn===observationTurn);
        if(takingReference)setReference(actualImage,true);
        else {
          // The confirmed clear frame can have a sub-pixel shift or lighting
          // change. Do not accumulate these errors by replacing the trusted
          // empty-board calibration at every player change.
          endSearch();reference=image;referenceClear=true;clearCandidate=null;tracked=[];awaitingClear=false;
          rearmRequested=null;canSetEmptyReference=false;lastPoint=null;
          clearFrames=0;loss=null;fallHistory=[];recentHand=lastFallFrame=-Infinity;
          rearmButton.textContent=defaultRearmLabel();
        }
        retryObservation=false;
        clearConfirmed=true;
        hub().feed(id,true);
        detectStatus('Scheibe frei · Erkennung bereit','ready');
      }
      if(reportDue){
        lastClearReport=now;
        hub().clear(id,removedThisTurn,observationTurn);
      }
      return;
    }
    if(awaitingClear&&clearCandidate&&!rearmRequested&&!turnLocked()&&!hub().hold&&!broadMotion&&
      frameTime-clearSince<1800&&still>=motionThreshold){
      reference=clearCandidate;referenceClear=true;clearCandidate=null;
      tracked=[];awaitingClear=false;clearFrames=0;clearConfirmed=false;removedThisTurn=false;
      endSearch();retryObservation=true;hub().feed(id,true);
      detectStatus('Neuer Spieler · Dart wird geprüft','checking');
      return;
    }
    clearCandidate=null;clearFrames=0;clearConfirmed=false;
    hub().occupied(id);
    if(rearmRequested){
      if(!takingReference&&quiet>=4){
        canSetEmptyReference=true;
        rearmButton.textContent='Leere Scheibe als Referenz setzen';
        detectStatus(referenceMismatch,'waiting');
      }
      return;
    }
    if(awaitingClear || (!hub().testing&&turnLocked())){
      detectStatus('Darts entfernen · Kamera wartet auf freie Scheibe','waiting');
      return;
    }
  }
  // Check a likely impact-related disappearance only after giving an empty
  // board priority. Hand removal must not create a new zero.
  if(watchForFall(image,threshold,w,observationTurn,broadMotion))return;
  if((!hub().testing&&(turnLocked()||hub().hold)) || !motionWindow){endSearch();return;}
  if(shotTurn!==hub().turn()){candidate=null;motionWindow=0;return;}
  if(changed?.length!==w*h||novel?.length!==w*h){
    changed=new Uint8Array(w*h);
    novel=new Uint8Array(w*h);
  }else{
    changed.fill(0);
    novel.fill(0);
  }
  let referenceShift=brightnessOffset(image,reference);
  let count=difference(image,reference,threshold,changed,referenceShift);
  const floor=tracked.length?7:minPixels;
  if(rebound){
    const rb=rebound;rebound=null;
    if(rb.reference===reference&&rb.turn===observationTurn&&frameTime-rb.at<=500&&
       still<motionThreshold&&count<floor&&dartGone(rb.dart,image,brightnessOffset(image,empty))===true){
      endSearch();
      hub().hit(id,{shotId:crypto.randomUUID(),turn:rb.turn,start:rb.start,bounce:true,label:'0',
        point:rb.dart.boardPoint,error:3,review:'Abpraller',confirmation:false,odds:[]});
      lastPoint=null;
      detectStatus('Abpraller · 0 Punkte','hit');
      return;
    }
    // A second impact during the return check is a new throw, with no cooldown.
    onset=frameTime;shotTurn=observationTurn;motionWindow=18;
  }
  if(count<floor){
    if(!possibleBounce(image,count,floor,frameTime))endSearch();
    return;
  }
  if(count>w*h*.045){
    detectStatus('Große Bildänderung. Prüfe Licht und Kameraposition. Bei Bedarf unter Diagnose die Referenz erneuern.');
    candidate=null;return;
  }
  const emptyShift=brightnessOffset(image,empty);
  // An old dart disappearing can briefly leave a dart-shaped difference.
  // Keep the clear-board path above active, but don't score during removal.
  if(tracked.some(dart=>dartGone(dart,image,emptyShift)===true)){
    candidate=null;
    motionWindow=0;
    detectStatus('Darts entfernen · Scheibe wird geprüft','waiting');
    return;
  }
  const oldShift=brightnessOffset(reference,empty);
  let connected=0;
  for(const i of (searchPixels.length?searchPixels:measuredPixels)){
    if(!changed[i])continue;
    const now=colorDistance(image,empty,i,emptyShift);
    const before=colorDistance(reference,empty,i,oldShift);
    if(now<Math.max(8,threshold-4)){
      changed[i]=0;
      continue;
    }
    if(before<=Math.max(9,now*.46)){
      novel[i]=1;
      if(connected<6&&(changed[i-1]||changed[i-w]||changed[i-w-1]||changed[i-w+1]))connected++;
    }
  }
  if(!tracked.length&&connected<6){
    if(!possibleBounce(image,count,floor,frameTime))endSearch();
    return;
  }
  const direction=byId('direction').value.split(',').map(Number);
  const trackMotion=tracked.map(({point,axis,length,frontWidth,pixels,shaftOnly})=>({point,axis,length,frontWidth,shaftOnly,
    displaced:pixels.filter(([i])=>colorDistance(image,reference,i,referenceShift)>=threshold).length>=
      Math.max(4,pixels.length*.10)}));
  const settings={minPixels,minLength:high?8:11,ratio:high?2:2.6,alignment:.28,novel,tracks:trackMotion};
  let result;
  try{
    result=await searchDart(changed,w,h,threshold,direction,settings);
  }catch(error){
    if(epoch!==analysisEpoch)return;
    disposeWorker();
    changed=novel=null;
    candidate=null;
    if(++workerRetry>=2){
      workerFallbackUntil=performance.now()+20000;workerRetry=0;
    }
    throw error;
  }
  if(epoch!==analysisEpoch)return;
  changed=result.change;novel=result.novel;
  if(shotTurn!==hub().turn()||!transform||!reference||(!hub().testing&&(turnLocked()||hub().hold)))return;
  workerRetry=0;
  const shape=result.shape;
  if(!shape||(!shape.partial&&!shape.shaftOnly&&!newMaterial(shape,image,reference,referenceShift,w,threshold))){
    if(possibleBounce(image,count,floor,frameTime))return;
    candidate=null;deepAttempt=null;
    if(still<motionThreshold&&frameTime-onset>=360)endSearch();
    return;
  }
  const point=shape.point;
  if(candidate?.axis&&candidate.axis[0]*shape.axis[0]+candidate.axis[1]*shape.axis[1]<.93)candidate=null;
  if(candidate && Math.hypot(candidate[0][0]-point[0],candidate[0][1]-point[1])<=(shape.partial?3:5))candidate.push(point);
  else {
    // When a real tip follows an older noise window it needs a full sample sequence.
    if(frameTime-onset>440&&still>=motionThreshold)onset=frameTime;
    candidate=[point];candidate.since=frameTime;
  }
  candidate.axis=shape.axis;
  if(candidate.length===1){
    const prediction=deepDarts.predict(actualImage,w,h,inverse);
    deepAttempt=prediction?{prediction,candidate,reference,turn:shotTurn}:null;
  }
  // A transient shape does not put the scoreboard in review mode.
  if(candidate.length<(robust||shape.partial?4:3)||frameTime-candidate.since<230){
    const impact=impactSample(shape,image,w,h,count);
    if(candidate.length===1)candidate.firstImpact=impact;
    else {
      const first=candidate.firstImpact;
      candidate.impact=first&&impact&&Math.hypot(first.point[0]-point[0],first.point[1]-point[1])<=2&&
        Math.abs(first.length-impact.length)<=first.length*.20?impact:null;
    }
    return;
  }
  const median=axis=>candidate.map(p=>p[axis]).sort((a,b)=>a-b)[Math.floor(candidate.length/2)];
  const stable=[median(0),median(1)];
  const measuredPoint=transform(...stable);
  if(Math.hypot(...measuredPoint)>190){
    detectStatus('Spitze außerhalb der kalibrierten Scheibe. Prüfe Richtung und Kalibrierpunkte.');
    candidate=null;
    return;
  }
  const scatter=Math.max(...candidate.map(p=>{
    const loc=transform(...p);
    return Math.hypot(loc[0]-measuredPoint[0],loc[1]-measuredPoint[1]);
  }));
  const imageRadius=Math.max(1,Math.min(3,shape.frontWidth*.45));
  const projectedOffsets=[[imageRadius,imageRadius],[imageRadius,-imageRadius]].map(([dx,dy])=>
    transform(stable[0]+dx,stable[1]+dy));
  const pixelMargin=Math.max(...projectedOffsets.map(([x,y])=>Math.hypot(x-measuredPoint[0],y-measuredPoint[1])))*
    Math.max(1,w/video.videoWidth,h/video.videoHeight);
  const margin=Math.max(shape.partial?3.5:1.4,Math.hypot(uncertainty,pixelMargin,scatter));
  const nearWire=wireDistance(...measuredPoint)<=margin;
  const boardPoint=nearWire&&!shape.partial?checkHitColor(empty,w,h,stable,measuredPoint,margin,boardColors):measuredPoint;
  const usedColor=boardPoint!==measuredPoint;
  const odds=nearWire||shape.partial?fieldLikelihoods(
    usedColor?inverse(...boardPoint):stable,shape.axis,transform,margin,shape):[];
  const likely=odds[0];
  const event=window.DartEventModel?.evaluate(reference,image,w,h,shape.visibleEnd||stable);
  const weakSignal=event?.bin===0;
  let confirmation=Boolean(weakSignal||shape.shaftOnly||shape.recovered||
    likely&&(nearWire||shape.partial)&&(likely.share<.8||likely.share-(odds[1]?.share||0)<.35));
  // Preserve actual projected tip for visible darts. A neighbouring region's
  // sampled peak must not move a visible tip across a wire; the alternatives
  // remain available for review and multi-camera fusion.
  let scoredPoint=shape.partial&&likely&&Math.hypot(...likely.point)<=190?likely.point:boardPoint;
  let hit=score(...scoredPoint);
  const nearDart=tracked.some(old=>Math.hypot(old.boardPoint[0]-boardPoint[0],old.boardPoint[1]-boardPoint[1])<Math.max(4,margin*1.6));
  let label=hit[0]===0?'0':hit[0]===25?'25':hit[1];
  // Retain the independent local tip estimate for comparison.
  const videoModel=phone?phone.videoTipModel:window.FrogVideoLab?.activeModel(id);
  const videoWeights=nearWire&&!shape.partial&&window.FrogVideoModel?.usableWeights(videoModel,points,w,h)||null;
  const modelPoint=(hub().testing||nearWire&&!shape.partial)&&window.DartTipModel?.suggest(
    reference,image,w,h,stable,shape.axis,transform,videoWeights);
  const modelHit=modelPoint&&score(...modelPoint);
  let modelLabel=modelHit?(modelHit[0]===0?'0':modelHit[0]===25?'25':modelHit[1]):undefined;
  // Require a visible object for scoring. Reject soft, nearly achromatic shadows.
  let darker=0, brighter=0, saturated=0, achromatic=0, peak=0;
  for(const pixel of shape.pixels){
    const channel=pixel*4;
    const dr=image[channel]-reference[channel]-referenceShift[0];
    const dg=image[channel+1]-reference[channel+1]-referenceShift[1];
    const db=image[channel+2]-reference[channel+2]-referenceShift[2];
    if(dg<0)darker++;else brighter++;
    if(Math.min(actualImage[channel],actualImage[channel+1],actualImage[channel+2])>=242)saturated++;
    if(Math.max(dr,dg,db)-Math.min(dr,dg,db)<=12)achromatic++;
    peak=Math.max(peak,Math.abs(dr),Math.abs(dg),Math.abs(db));
  }
  // A persistent, clipped white reflection can look exactly like a white
  // dart in one view. Do not invent a zero or a field: require review unless
  // a genuinely independent camera resolves it.
  const glareRisk=achromatic>shape.pixels.length*.88&&brighter>shape.pixels.length*.9&&saturated>shape.pixels.length*.55;
  confirmation||=glareRisk;
  const shadow=darker>shape.pixels.length*.9&&achromatic>shape.pixels.length*.85&&peak<Math.max(48,threshold*2);
  const noise=weakSignal&&!shape.partial&&!shape.shaftOnly&&
    (peak<Math.max(52,threshold*2)||shape.length<15||shape.pixels.length<25);
  if(shadow||noise){
    candidate=null;
    motionWindow=0;
    detectStatus('Erkennung bereit','ready');
    return;
  }
  // Only a stable, newly observed dart can be scored. A neural prediction
  // never emits a second shot or reopens an old turn.
  let deepReview='',deepObservation=null;
  const pending=deepAttempt;deepAttempt=null;
  if(pending&&pending.candidate===candidate&&pending.reference===reference&&pending.turn===shotTurn){
    let timeout;
    const waitedAt=performance.now();
    const found=await Promise.race([pending.prediction,new Promise(ok=>{timeout=setTimeout(()=>ok(null),220)})]);
    clearTimeout(timeout);
    if(epoch!==analysisEpoch||shotTurn!==hub().turn()||pending.turn!==shotTurn||
        pending.reference!==reference||pending.candidate!==candidate||!transform||analysisPaused||
        awaitingClear||(!hub().testing&&(turnLocked()||hub().hold)))return;
    // On a slow device the dart may have bounced during inference.
    if(performance.now()-waitedAt>75&&video.readyState>=2){
      pixels.drawImage(video,0,0,w,h);
      const latest=pixels.getImageData(0,0,w,h).data;
      if(stabilize)stabilize(latest);
      const probe=sampleDart(shape,image,boardPoint,reference);
      if(dartGone(probe,latest,brightnessOffset(latest,empty))===true){
        endSearch();return;
      }
    }
    const detection=deepDarts.match(found,measuredPoint,tracked);
    if(detection){
      deepObservation=detection;
      const p=detection.point, neuralHit=score(...p);
      const field=neuralHit[0]===0?'0':neuralHit[0]===25?'25':neuralHit[1];
      const gap=Math.hypot(p[0]-measuredPoint[0],p[1]-measuredPoint[1]);
      if(field===label){
        const fused=scoredPoint.map((v,i)=>.8*v+.2*p[i]);
        const combined=score(...fused);
        if(combined[1]===hit[1])scoredPoint=fused;
      }else if(nearWire&&!nearDart&&!weakSignal&&!shape.partial&&!usedColor&&
               field===modelLabel&&detection.conf>=.9&&gap<=4&&wireDistance(...p)>.8){
        scoredPoint=p;hit=neuralHit;label=field;deepReview='DeepDarts · Feld prüfen';
      }else if(!modelLabel||modelLabel===label){
        modelLabel=field;
      }
    }
  }
  const cloud=window.FrogPrecision?.estimate({shape,stable,map:transform,tracks:trackMotion,margin,scatter,
    weak:weakSignal||glareRisk,base:shape.partial||shape.shaftOnly?measuredPoint:scoredPoint,deep:deepObservation,uncertainty});
  const hidden=!!(shape.partial||cloud?.cover);
  const review=glareRisk?'Heller Reflex möglich':deepReview?deepReview:weakSignal?'Schwache Bildänderung':shape.shaftOnly?'Spitze verdeckt':shape.partial?'Spitze teilweise verdeckt':
    usedColor?'Nahe am Draht · Farbhinweis genutzt':nearWire?'Nahe am Draht':
    nearDart?'Darts sehr dicht':shape.length<11?'Wenig Bildinformation':hit[0]===0?'Fehlwurf prüfen':'';
  const shotId=crypto.randomUUID();
  const shownOdds=!deepReview&&odds.length?odds.slice(0,3).map(({label,share})=>({label,share})):[];
  const evidence=event?{bin:event.bin,near:wireDistance(...measuredPoint)<4,
    partial:hidden,length:Math.round(shape.length),width:Math.round(shape.frontWidth),
    scatter:Math.round(scatter*10)/10}:undefined;
  let patch;
  if(!hub().testing&&hub().learning&&window.FrogAdaptive){
    const across=transform(stable[0]+1,stable[1]);
    const scale=Math.hypot(across[0]-measuredPoint[0],across[1]-measuredPoint[1]);
    patch=window.FrogAdaptive.capture(reference,image,w,h,stable,points,scale);
  }
  const delivered=hub().hit(id,{shotId,evidence,patch,cloud,turn:shotTurn,start:onset,label,point:scoredPoint,position:scoredPoint,error:margin,
    partial:hidden,confirmation,odds:shownOdds,review,modelLabel});
  if(delivered===false){endSearch();retryObservation=true;return;}
  referenceClear=false;clearCandidate=null;
  tracked.push({...sampleDart(shape,image,boardPoint,reference),shotId,turn:shotTurn});
  fallHistory=[];loss=null;
  motionWindow=0;
  reference=image;lastPoint=shape.shaftOnly?null:inverse(...scoredPoint);candidate=null;
  if((!hub().testing&&turnLocked()))detectStatus('Aufnahme abgeschlossen · Darts entfernen','waiting');
  else if(confirmation||label==='0')detectStatus('Dart erfasst','hit');
  else detectStatus('Dart erkannt · '+label,'hit');
}

function drawCalibration(){
  if(!inverse || empty || remote?.running)return;
  context.strokeStyle='rgba(114,255,190,.65)';
  context.lineWidth=1;
  for(const radius of [6.35,15.9,99,107,162,170]){
    context.beginPath();
    for(let i=0;i<=72;i++){
      const angle=i*Math.PI/36;
      const [x,y]=inverse(radius*Math.cos(angle),radius*Math.sin(angle));
      if(i===0)context.moveTo(x,y);
      else context.lineTo(x,y);
    }
    context.stroke();
  }
  for(let i=0;i<20;i++){
    context.beginPath();
    context.moveTo(...inverse(...ray(i,15.9)));
    context.lineTo(...inverse(...ray(i,170)));
    context.stroke();
  }
}
function mirrorMatchPreview(){
  if(!first||phone)return;
  const panel=byId('arena-camera-panel');
  if(panel.hidden||document.body.dataset.view!=='match')return;
  const preview=byId('arena-preview');
  if(preview.width!==canvas.width||preview.height!==canvas.height){
    preview.width=canvas.width;preview.height=canvas.height;
  }
  preview.getContext('2d').drawImage(canvas,0,0);
}
function drawPoint(){
  if(!lastPoint)return;
  context.beginPath();context.arc(...lastPoint,8,0,2*Math.PI);
  context.strokeStyle='#ffcf55';context.lineWidth=2;context.stroke();
}
function frame(presented=false){
  if(video.readyState<2 || !video.videoWidth || (!presented && video.currentTime===lastTime))return;
  lastTime=video.currentTime;
  if(phone){
    phone.sample();
    if(!phone.running)return;
  }
  lastFresh=performance.now();
  presentedCount++;updateLiveInfo(lastFresh);
  firstFrame=true;reconnectSent=false;

  if(stalled){
    stalled=false;
    nativeState(true);
    verifyFrames=4;
    lastRecovery=0;
    recoverButton.hidden=true;
    if(!remote?.running&&!analysisError&&!analysisPaused&&!armPending&&!armedVerify)detectStatus(awaitingClear?'Livebild zurück. Kamera wartet auf freie Scheibe.':
      empty?'Livebild zurück · wird geprüft':'Livebild zurück. Kamera wird vorbereitet.',awaitingClear?'waiting':empty?'checking':'setup');
  }
  if(joinAfterVisit)rejoin();
  if(armRequested&&transform&&!marking&&!joinAfterVisit)beginReference();
  const preferJPEG=manualPreview&&performance.now()-lastJPEG<1000;
  if(!preferJPEG&&!thumb.hidden)thumb.hidden=true;
  if(marking){
    if(!preferJPEG&&!holdStill&&frozen){
      frozen.getContext('2d').drawImage(video,0,0,frozen.width,frozen.height);
      paintCalibration();
    }
    return;
  }
  // WebRTC can change resolution mid-game. Keep calibrated coordinates for the same aspect ratio.
  const scale=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
  const sameAspect=raw.height&&Math.abs(raw.width/raw.height-video.videoWidth/video.videoHeight)<.012;
  // A low-resolution WebRTC preview is independent of the sensor on the phone.
  // Never discard its calibration because the decoder rescaled a video frame.
  const keepSize=transform&&(sameAspect||remote?.running);
  const w=keepSize?raw.width:Math.round(video.videoWidth*scale);
  const h=keepSize?raw.height:Math.round(video.videoHeight*scale);
  if(raw.width!==w || raw.height!==h){
    if(transform){resetVision();loadedCalibration=true;status('Bildformat geändert. Kalibriere die Scheibe erneut.');}
    canvas.width=raw.width=w;canvas.height=raw.height=h;
  }
  if(!loadedCalibration){
    loadedCalibration=true;
    preferences=saved();
    if(preferences.w>0&&preferences.h>0&&Math.abs(preferences.w/preferences.h-w/h)<.005&&preferences.points?.length===9){
      try{
        points=preferences.points.map(([x,y])=>[x*w/preferences.w,y*h/preferences.h]);
        fit=fitBoard(anchors.map(anchor=>anchor.board),points);
        autoRms=Number.isFinite(preferences.autoRms)?Math.max(0,Math.min(3,preferences.autoRms)):0;
        if(installCalibration()){
          const stored=preferences.geometry;
          geometry=(preferences.w===w&&preferences.h===h&&Array.isArray(stored)&&stored.length===9&&
            stored.every(row=>Array.isArray(row)&&row.length<=98&&row.every(Number.isFinite)))?stored:null;
          if(geometry){
            pixels.drawImage(video,0,0,w,h);
            if(!geometryMatches(pixels.getImageData(0,0,w,h).data)){
              resetVision();loadedCalibration=true;
              detectStatus('Kameraposition prüfen · neu kalibrieren','setup');
              status('Die gespeicherte Schablone passt nicht zum Livebild. Scheibe freihalten und neu vermessen.');
              return;
            }
          }
          byId('direction').value=preferences.direction||'0,-1';
          sensitivity.value=preferences.sensitivity||'normal';
          if(visitActive())waitForVisit();else beginReference();
        }
      }catch{}
    }
  }
  const view=document.body.dataset.view;
  const previewOpen=first&&view==='match'&&!byId('arena-camera-panel').hidden;
  if(!phone&&!preferJPEG&&!document.body.classList.contains('clean')&&((view==='camera'&&!byId('camera-panel').hidden)||previewOpen)){
    context.drawImage(video,0,0,w,h);
    drawCalibration();
    drawPoint();
    mirrorMatchPreview();
  }
  const interval=Math.max(motionWindow?78:145,Math.min(240,analysisCost*1.35));
  if(remote?.running||joinAfterVisit||!transform||analysisPaused)return;
  const now=performance.now();
  // A resolved/rejected worker normally releases the task. Recover even if
  // a platform suspension leaves an async task pending forever.
  if(analysisBusy&&now-analysisAt>6500)analysisFailed(Error('Analyse-Zeitlimit'));
  if(!resumeAnalysis(now)||analysisBusy||now-analysisAt<interval)return;
  analysisAt=performance.now();
  const epoch=analysisEpoch,task=++analysisTask;
  analysisBusy=true;
  // Yield before reading pixels; allow the preview and touch UI to paint.
  setTimeout(async()=>{
    try{
      if(epoch!==analysisEpoch||marking||!transform||video.readyState<2)return;
      pixels.drawImage(video,0,0,w,h);
      const image=pixels.getImageData(0,0,w,h).data;
      if(empty&&stabilize&&!armPending)stabilize(image);
      if(verifyGeometry(image)){
        if(empty&&!armedVerify&&!awaitingClear&&!rearmRequested)hub().feed(id,true);
        const observed=await observe(image,w,h,epoch);
        if(epoch===analysisEpoch){previous=observed;hub().feed(id,Boolean(empty&&!armedVerify&&!awaitingClear&&!rearmRequested));}
      }
      if(epoch===analysisEpoch){analysisFailures=0;analysedCount++;updateDiagnostics(performance.now());}
    }catch(error){
      if(epoch===analysisEpoch)analysisFailed(error);
    }finally{
      if(task===analysisTask){
        analysisCost=.85*analysisCost+.15*Math.min(600,performance.now()-analysisAt);
        analysisBusy=false;
      }
    }
  },0);
}

function safeFrame(presented=false){
  try{frame(presented);}catch(error){if(!analysisError)analysisFailed(error);}
}
let lastFrame=0,lastDecoded=null;
const decodedCount=()=>{try{return video.getVideoPlaybackQuality?.().totalVideoFrames??null;}catch{return null;}};
if('requestVideoFrameCallback' in video){
  const onVideoFrame=now=>{
    video.requestVideoFrameCallback(onVideoFrame);
    if(now-lastFrame>=(motionWindow?60:100)){lastFrame=now;lastDecoded=decodedCount();safeFrame(true);}
  };
  video.requestVideoFrameCallback(onVideoFrame);
}
setInterval(()=>{
  if(performance.now()-lastFrame<180)return;
  const count=decodedCount();
  if(count!==null&&count>0){
    if(count===lastDecoded)return;
    lastDecoded=count;
    safeFrame(true);
  }else safeFrame(); // iOS can expose a video callback without a reliable decoded-frame counter.
},95);
setInterval(()=>{
  const now=performance.now();
  if(phone&&!phone.running)return;
  if(joinAfterVisit&&!document.hidden)rejoin();
  if(remote?.running&&(remote.fresh||remote.linked))return;
  if(remote?.active&&!remote.running&&now-lastJPEG<1200&&!transform)return;
  if(armPending&&now-armRequestedAt>4500&&now-lastFresh<1200){
    const reason='Große Bildänderung · Blick auf die Scheibe freihalten';
    status(reason);detectStatus(reason,'checking');
  }
  const age=now-lastFresh;
  if(video.srcObject&&age>1500&&!liveInfo.hidden)liveInfo.textContent='Kein neues Livebild seit '+Math.round(age/1000)+' s · Bilder '+presentedCount+' · analysiert '+analysedCount;
  if(!video.srcObject || document.hidden || age<(firstFrame?2500:12000))return;
  if(!stalled){
    diagnostics.textContent='Kein aktuelles Kamerabild';
    frames=sampleStart=0;
    stalled=true;
    if(armPending||armedVerify){resetArm();empty=reference=null;armRequested=true;}
    analysisEpoch++;disposeWorker();
    nativeState(true,true);
    hub().disconnect(id);
    candidate=null;quiet=0;clearFrames=0;clearConfirmed=false;motionWindow=0;previous=null;
    recoverButton.hidden=false;
    detectStatus('Standbild · warte auf Livebild','error');
  }
  if(!lastRecovery){
    lastRecovery=now;
    recoverVideo(false).catch(()=>{});
  }
  if(age>=(firstFrame?8500:16000)&&!reconnectSent){
    reconnectSent=true;
    window.dispatchEvent(new CustomEvent('camera-stalled',{detail:id}));
  }
},750);
if(phone){
  const options=m=>{
    if(['0,-1','0,1','-1,0','1,0'].includes(m.direction))byId('direction').value=m.direction;
    if(['normal','robust','high'].includes(m.sensitivity))sensitivity.value=m.sensitivity;
  };
  return {
    stop(){resetVision();loadedCalibration=true;},
    start(m){
      if(!video.videoWidth||video.readyState<2||!Array.isArray(m.points)||m.points.length!==9||
        !(m.w>0&&m.h>0)||Math.abs(m.w/m.h-video.videoWidth/video.videoHeight)>.012)
        throw Error('Bildformat prüfen und neu kalibrieren.');
      const scale=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
      raw.width=Math.round(video.videoWidth*scale);raw.height=Math.round(video.videoHeight*scale);
      points=m.points.map(([x,y])=>{
        if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>m.w||y<0||y>m.h)throw Error('Markierung ungültig.');
        return [x*raw.width/m.w,y*raw.height/m.h];
      });
      fit=fitBoard(anchors.map(a=>a.board),points);
      autoRms=Number.isFinite(m.autoRms)?Math.max(0,Math.min(3,m.autoRms)):0;
      if(Math.max(...fit.residuals)>5||!installCalibration())throw Error('Markierungen prüfen.');
      options(m);loadedCalibration=true;stalled=false;lastFresh=performance.now();lastRecovery=0;beginReference();
    },
    options,
    resume(){
      // Ignore old candidates and asynchronous worker results across a control gap.
      analysisEpoch++;analysisTask++;analysisBusy=false;disposeWorker();endSearch();
      retryObservation=!!empty;
      previous=null;quiet=0;clearFrames=0;clearConfirmed=false;loss=null;
      lastFresh=performance.now();stalled=false;reconnectSent=false;
      if(armPending){samples=[];armRequestedAt=lastFresh;}
      else if(empty)verifyFrames=2;
    },
    newMatch,advance:prepareAdvance,
    check(){rearmButton.click();},confirmManualClear
  };
}
return {
  disableSlot(){
    if(id!=='B')return;
    if(localStream&&!outgoingSender){localStream.getTracks().forEach(t=>t.stop());localStream=null;}
    peer?.close();peer=null;
    this.disconnect(deviceKey);
    hub().disconnect(id);
    status('Kamera B deaktiviert');
  },
  reconnecting(){
    remote.detach();
    analysisEpoch++;disposeWorker();endSearch();
    hub().feed(id,false);
    candidate=previous=null;
    motionWindow=0;
    video.srcObject=null;
    nativeState(false);
    liveControls.hidden=true;liveInfo.hidden=true;resetArm();
    detectStatus('Neu verbinden …','checking');
  },
  async setStream(stream,key,channel=null){
    if(stream===video.srcObject)return;
    const keepCalibration=deviceKey===key&&Boolean(transform);
    if(localStream && !outgoingSender){localStream.getTracks().forEach(track=>track.stop());localStream=null;}
    deviceKey=key;
    await show(stream,keepCalibration,channel);
  },
  disconnect(key){
    if(deviceKey!==key)return;
    remote.detach();
    video.srcObject=null;nativeState(false);liveControls.hidden=true;liveInfo.hidden=true;deviceKey=null;resetVision();hub().feed(id,false);
  }
};
}
if(new URLSearchParams(location.search).get('camera')==='1'){
  window.makePhoneCamera=hub=>createDartCamera('A',hub);
}else{
  window.DartCameras.A=createDartCamera('A');
  window.DartCameras.B=createDartCamera('B');
}
}




// Camera controls must work even when match layout or statistics cannot start.
if(!readOnly && window.DartCameras?.A && window.DartCameras?.B)(()=>{
 const $=id=>document.getElementById(id),q=s=>document.querySelector(s);
 const route=detail=>window.dispatchEvent(new CustomEvent('app-route',{detail}));
 function make(tag,label,cls){
   const el=document.createElement(tag);
   if(label!==undefined)el.textContent=label;
   if(cls)el.className=cls;
   return el;
 }
 const btn=(label,fn,cls)=>{const el=make('button',label,cls);el.type='button';el.onclick=fn;return el};
 const wizard=make('div',undefined,'steps'),cams=q('.camera-view'),slots=make('div',undefined,'actions slots');
 const pairing=$('pairing-panel'),pair=make('details',undefined,'pair');
 pair.append(make('summary','Handy koppeln'),pairing);
 q('.duo-previews').before(wizard,slots,pair);
 let step=0;
 const counts=make('div',undefined,'actions'), shortcuts=make('div',undefined,'actions');
 wizard.before(counts);slots.after(shortcuts);
 const hint=pairing.querySelector('p.muted'),dualHint=hint.textContent;
 function setCount(n){
   const changed=window.dartCameraCount!==n;
   window.dartCameraCount=n;
   try{localStorage.setItem('cf-camera-count',String(n))}catch{}
   counts.querySelectorAll('button').forEach((el,k)=>el.setAttribute('aria-pressed',String(n===k+1)));
   slots.hidden=n===1; shortcuts.children[1].hidden=n===1;
   hint.textContent=n===1?'Kamera A auf die freie Scheibe richten. Eine Kamera genügt.':dualHint;
   if(n===1)slot(0);
   if(changed){
     window.dispatchEvent(new Event('camera-count'));
     if(n===1)window.DartCameras.B.disableSlot();
     choose(0);pair.open=true;
   }
 }
 for(const n of [1,2])counts.append(btn(n===1?'1 Kamera':'2 Kameras',()=>setCount(n)));
 for(const i of [0,1])shortcuts.append(btn('Kamera '+(i?'B':'A')+' kalibrieren',()=>{
   slot(i);choose(2);
   $(i?'b-camera-panel':'camera-panel').scrollIntoView({block:'nearest'});
 },'primary'));
 function choose(i){
   cams.dataset.step=step=i;
   if(i===3)startTest();else stopTest();
   [...wizard.children].forEach((el,k)=>el.setAttribute('aria-pressed',k===i));
   pair.hidden=i!==0;
   next.textContent=i===3?'Zum Match':'Weiter →';
   next.hidden=i===3;
 }
 function slot(i){
   if(window.dartCameraCount===1)i=0;
   $('camera-panel').hidden=i===1;$('b-camera-panel').hidden=!i;
   [...slots.children].forEach((el,k)=>el.setAttribute('aria-pressed',k===i))
 }
 const next=btn('Weiter →',()=>step===3?route('match'):choose(step+1),'primary');
 ['Verbinden','Ausrichten','Kalibrieren','Erkennung testen'].forEach((name,i)=>wizard.append(btn((i+1)+'   '+name,()=>choose(i))));
 ['','b-'].forEach((prefix,i)=>{
   slots.append(btn(i?'Kamera B':'Kamera A',()=>slot(i)));
   const activate=()=>{slot(i);choose(2)};
   for(const id of ['auto-calibrate','calibrate'])$(prefix+id).addEventListener('click',activate,true);
   const panel=$(prefix+'camera-panel'),expert=make('details'),diag=$(prefix+'slot-caption').nextElementSibling;
   expert.append(make('summary','Diagnose & Experteneinstellungen'),diag,...panel.querySelectorAll('.camera-guide label'));
   panel.append(expert);
   expert.append($(prefix+'arm'));
   const cameraGuide=panel.querySelector('.camera-guide');
   const cal=$(prefix+'calibrate');
   const auto=$(prefix+'auto-calibrate');
   const anchor=$(prefix+'anchor');
   [...anchor.options].forEach((opt,n)=>opt.textContent=n===8?'9 · Bull':(n+1)+' · '+(n<4?'Doppel ':'Triple ')+opt.textContent.split('zwischen ').pop().replace(' und ',' / '));
   const options=$(prefix+'calibration-options');
   const controls=make('div',undefined,'cal-live');
   controls.append($(prefix+'calibration-note'),$(prefix+'calibration-count'),$(prefix+'save-calibration'),$(prefix+'freeze-calibration'));
   controls.append($(prefix+'edit-board'),$(prefix+'retry-board'));
   controls.insertBefore($(prefix+'auto-review'),$(prefix+'save-calibration'));
   cameraGuide.prepend(controls);
   const monitor=()=>{
     controls.hidden=options.hidden;cal.hidden=auto.hidden=!options.hidden;
     controls.dataset.mode=options.dataset.mode||'manual';
     if(!options.hidden&&options.querySelector('label')){
       controls.prepend($(prefix+'calibration-note'),options.querySelector('label'),$(prefix+'anchor'),$(prefix+'anchor-zoom'),options.querySelector('.actions'));
     }
   };
   new MutationObserver(monitor).observe(options,{attributes:true,attributeFilter:['hidden','data-mode']});monitor();
   const msg=$(prefix+'status'),initial=msg.textContent;
   const update=()=>msg.toggleAttribute('data-initial',msg.textContent===initial);
   new MutationObserver(update).observe(msg,{childList:true});update();
   const idle=make('div',undefined,'idle-video');
   idle.append(make('span','Kamera '+(i?'B':'A')+' verbinden'));
   panel.querySelector('.camera-image').append(idle);
   const video=$(prefix+'video');
   const refresh=()=>idle.hidden=!!video.srcObject&&video.readyState>=2;
   ['loadeddata','playing','emptied'].forEach(event=>video.addEventListener(event,refresh));refresh();
   panel.querySelector('.camera-image').append(make('p','Die gesamte Scheibe muss sichtbar sein.','align-tip'));
 });
 const output=make('p','','test-result');
 output.setAttribute('role','status');
 const test=btn('Test ohne Wertung starten',()=>DuoDarts.testing?stopTest():startTest());
 function startTest(){
   if(!DuoDarts.testing&&!DuoDarts.test(true)){
     output.textContent='Erst den aktuellen Treffer prüfen.';return;
   }
   test.textContent='Test beenden';
   output.textContent='Test ohne Wertung · bei „Erkennung bereit“ werfen.';
 }
 function stopTest(){
   if(DuoDarts.testing)DuoDarts.test(false);
   output.textContent='';test.textContent='Test ohne Wertung starten';
 }
 const testArea=make('div',undefined,'test-area');testArea.append(test,output);
 window.addEventListener('board-calibrated',e=>{
   if(e.detail==='B'&&window.dartCameraCount===1)return;
   slot(e.detail==='B'?1:0);choose(3);
   wizard.scrollIntoView({block:'nearest'});
 });
 window.addEventListener('camera-trial',e=>{
   if(DuoDarts.testing)output.textContent='Probewurf · '+e.detail;
 });
 new MutationObserver(()=>{
   if(document.body.dataset.view!=='camera')stopTest();
   else if(step===3)startTest();
 }).observe(document.body,{attributes:true,attributeFilter:['data-view']});
 slots.after(testArea);cams.append(next);choose(0);slot(0);setCount(window.dartCameraCount||2);pair.open=true;
})();

