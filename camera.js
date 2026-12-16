'use strict';
if(!readOnly && new URLSearchParams(location.search).get('camera')!=='1'){
window.DartCameras={};
function createDartCamera(id){
const first=id==='A';
const byId=name=>document.getElementById((first?'':'b-')+name);
const hub=window.DuoDarts;
const caption=byId('slot-caption');
const diagnostics=document.createElement('p');
diagnostics.className='muted';
caption.after(diagnostics);
let sampleStart=0,frames=0,boardInfo='';
function updateDiagnostics(now){
  frames++;
  if(sampleStart&&now-sampleStart<1200)return;
  const rate=sampleStart?' · '+Math.round(frames*1000/(now-sampleStart))+' Analysen/s':'';
  sampleStart=now;
  frames=0;
  diagnostics.textContent='Empfang '+video.videoWidth+' × '+video.videoHeight+
    ' · Analyse '+raw.width+' × '+raw.height+rate+boardInfo;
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
    direction:byId('direction').value,sensitivity:sensitivity.value}));}catch{}
}

const video=byId('video'), canvas=byId('board'), context=canvas.getContext('2d');
const nativeFeed=byId('native-feed'), nativeLabel=byId('native-label');
function nativeState(active,frozen=false){
  nativeFeed.hidden=!active;
  nativeFeed.dataset.stalled=String(frozen);
  nativeLabel.textContent=id+(frozen?' !':'');
  nativeFeed.title=frozen?'Kein neuer Videoframe':'Direktes Kamera-Livebild '+id;
}
const raw=document.createElement('canvas'), pixels=raw.getContext('2d',{willReadFrequently:true});
const {fitBoard,wireDistance,score,findDart,positionAlong}=Darts;
const sectors=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
const ray=(index,r)=>[r*Math.sin((index+.5)*Math.PI/10),-r*Math.cos((index+.5)*Math.PI/10)];
const anchors=[...['Äußerer Doppeldraht','Äußerer Tripledraht'].flatMap((ring,k)=>[0,5,10,15].map(i=>({
  label:ring+' zwischen '+sectors[i]+' und '+sectors[i+1],
  board:ray(i,k?107:170)
}))),{label:'Mitte des Bulls',board:[0,0]}];
const calibrationOptions=byId('calibration-options'), anchorSelect=byId('anchor');
anchors.forEach((anchor,i)=>anchorSelect.add(new Option((i+1)+'. '+anchor.label,i)));
let frozen=null,fit=null,drag=null,uncertainty=0;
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
function detectStatus(message,state='idle'){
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
let movingFrames=0, clearFrames=0, motionWindow=0, measuredPixels=[], inverse=null;
let localStream, peer, points=[], transform, marking=false;
let empty, reference, previous, quiet=0, candidate, lastPoint;
let lastTime=-1, awaitingClear=false, rearmRequested=false, tracked=[];
let recoveryChannel, outgoingSender, captureRequest=null, outgoingRecoveryAt=-Infinity;
let geometry=null, driftFrames=0, verifyFrames=0, quietBeforeArm=0;
let changed,novel;
let analysisBusy=false,analysisEpoch=0,analysisError=false,analysisAt=-Infinity;
let visionWorker=null,workerRequest=0,workerPending=null;
function disposeWorker(){
  visionWorker?.terminate();visionWorker=null;
  if(workerPending){const pending=workerPending;workerPending=null;clearTimeout(pending.timer);pending.reject(Error('Analyse zurückgesetzt'));}
}
function searchDart(change,w,h,threshold,direction,options,trackMotion){
  if(!visionWorker){
    visionWorker=new Worker('vision-worker.js?v=15.4');
    visionWorker.onmessage=({data})=>{
      const pending=workerPending;
      if(!pending||data.request!==pending.request)return;
      workerPending=null;clearTimeout(pending.timer);
      if(data.error)pending.reject(Error(data.error));else pending.resolve(data);
    };
    visionWorker.onerror=()=>disposeWorker();
  }
  return new Promise((resolve,reject)=>{
    const request=++workerRequest;
    const timer=setTimeout(()=>disposeWorker(),3500);
    workerPending={request,resolve,reject,timer};
    try{visionWorker.postMessage({request,change,width:w,height:h,threshold,direction,options,trackMotion},
      [change.buffer,options.novel.buffer]);}
    catch(error){clearTimeout(timer);workerPending=null;reject(error);}
  });
}
function analysisFailed(error){
  analysisError=true;
  hub.disconnect(id);
  candidate=null;motionWindow=0;previous=null;
  status('Trefferanalyse pausiert. Tippe auf „Leere Scheibe erfassen“, um sie neu zu starten.');
  detectStatus('Analysefehler · Livebild bleibt aktiv','error');
  diagnostics.textContent='Analysefehler: '+String(error?.message||error);
  console.warn('Kamera '+id+' Analyse:',error);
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
    candidate=null;
    clearFrames=motionWindow=0;
    hub.feed(id,false);
    if(driftFrames>=5){
      try{if(deviceKey)localStorage.removeItem('crazyfrog-cal-'+deviceKey);}catch{}
      resetVision();
      detectStatus('Kamera verschoben · neu kalibrieren','error');
      status('Prüfe die Kameraposition und markiere die neun Punkte neu.');
    }
    return false;
  }
  driftFrames=0;
  if(verifyFrames){
    verifyFrames--;
    hub.feed(id,false);
    if(!verifyFrames)detectStatus('Livebild geprüft · Scheibe kontrollieren','ready');
    return false;
  }
  return true;
}
let lastFresh=0, lastRecovery=0, stalled=false, firstFrame=false, reconnectSent=false;
const status=message=>{if(byId('status').textContent!==message)byId('status').textContent=message;};

window.addEventListener('manual-advance',()=>{
  if(!empty)return;
  awaitingClear=true;
  clearFrames=0;
  candidate=null;
  detectStatus('Darts entfernen','waiting');
});
rearmButton.onclick=()=>{
  if(!empty)return;
  if(rearmRequested){
    rearmRequested=false;
    detectStatus('Prüfung abgebrochen. Bisherige Referenz aktiv.');
    return;
  }
  rearmRequested=true;
  clearFrames=0;
  candidate=null;
  detectStatus('Leere Scheibe wird geprüft · erneut tippen zum Abbrechen','checking');
};

function resetVision() {
  analysisEpoch++;analysisError=false;disposeWorker();
  hub.disconnect(id);
  diagnostics.textContent=boardInfo='';
  frames=sampleStart=0;
  geometry=null;
  quietBeforeArm=driftFrames=verifyFrames=0;
  hub.feed(id,false);
  points=[];transform=null;marking=false;empty=null;reference=null;previous=null;
  frozen=null;fit=null;drag=null;uncertainty=0;calibrationOptions.hidden=true;
  lastPoint=null;candidate=null;lastTime=-1;measuredPixels=[];inverse=null;movingFrames=0;clearFrames=0;motionWindow=0;
  tracked=[];awaitingClear=false;rearmRequested=false;quiet=0;
  rearmButton.hidden=true;
  detectStatus('Treffererkennung wartet auf Kamera und leere Referenz.');
}
async function show(stream,keepCalibration=false) {
  analysisEpoch++;analysisError=false;disposeWorker();
  hub.disconnect(id);
  if(!keepCalibration){resetVision();loadedCalibration=false;}
  else verifyFrames=4;
  hub.feed(id,false);
  lastTime=-1;
  lastFresh=performance.now();
  lastRecovery=0;
  stalled=false;firstFrame=false;reconnectSent=false;
  recoverButton.hidden=true;
  previous=null;candidate=null;motionWindow=0;
  nativeState(true);
  lastDecoded=null;
  video.srcObject=stream;
  for(const track of stream.getVideoTracks()){
    track.addEventListener('unmute',()=>{if(video.srcObject===stream)video.play().catch(()=>{})});
  }
  try{await video.play();}catch(error){
    recoverButton.hidden=false;
    detectStatus('Livebild starten · tippe auf Livebild neu starten','error');
    return;
  }
  status(keepCalibration?'Kamera läuft wieder.':'Kamera verbunden. Kalibriere die Scheibe.');
  if(!keepCalibration)detectStatus('Kamera verbunden · Kalibrierung erforderlich','setup');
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
byId('calibrate').onclick=()=>{
  if(video.readyState<2||!raw.width){status('Starte zuerst die Kamera.');return;}
  resetVision();
  const nativeScale=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
  canvas.width=raw.width=Math.round(video.videoWidth*nativeScale);
  canvas.height=raw.height=Math.round(video.videoHeight*nativeScale);
  marking=true;
  frozen=document.createElement('canvas');
  frozen.width=raw.width;frozen.height=raw.height;
  frozen.getContext('2d').drawImage(video,0,0,raw.width,raw.height);
  anchorSelect.value='0';
  calibrationOptions.hidden=false;
  status('Kamerabild angehalten. Setze die Punkte auf den Drahtkreuzungen.');
  detectStatus('Kalibrierung · Standbild zum Markieren','setup');
  refreshCalibration();
};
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
  const mask=[];
  for(let i=0;i<raw.width*raw.height;i++){
    if(Math.hypot(...fit.map(i%raw.width,Math.floor(i/raw.width)))<=195)mask.push(i);
  }
  if(mask.length<raw.width*raw.height*.05 || mask.length>raw.width*raw.height*.9){
    status('Die Scheibe nimmt zu wenig oder zu viel Bildfläche ein. Richte die Kamera neu aus.');
    return false;
  }
  transform=fit.map;inverse=fit.project;uncertainty=fit.rms;
  measuredPixels=Int32Array.from(mask);
  boardInfo=describeBoard();
  sampleStart=0;
  marking=false;frozen=null;calibrationOptions.hidden=true;
  status('Kalibrierung gespeichert. Entferne alle Darts und tippe auf „Leere Scheibe erfassen“.');
  detectStatus('Leere Scheibe erfassen','setup');
  return true;
}
byId('save-calibration').onclick=()=>{
  if(!fit||byId('save-calibration').disabled||!installCalibration())return;
  save();
  frame();
};
byId('direction').addEventListener('change',save);
sensitivity.addEventListener('change',save);
function setReference(image){
  empty=image;reference=image;tracked=[];awaitingClear=false;rearmRequested=false;
  lastPoint=null;candidate=null;clearFrames=0;motionWindow=0;
  rearmButton.hidden=false;
}
byId('arm').onclick=()=>{
  if(analysisError){
    analysisEpoch++;disposeWorker();analysisError=false;empty=reference=previous=null;
    candidate=null;quietBeforeArm=0;
    detectStatus('Livebild prüfen · gleich leere Scheibe erfassen','checking');
    return;
  }
  if(!transform || !previous){status('Kalibriere zuerst die Scheibe.');return;}
  if(stalled){detectStatus('Das Bild steht. Starte zuerst das Livebild neu.');return;}
  if(empty){rearmButton.click();return;}
  if(driftFrames||verifyFrames||quietBeforeArm<4){detectStatus('Bitte kurz warten, bis das Kamerabild ruhig ist.');return;}
  if(!confirm('Kamera '+id+' · Ist die gesamte Scheibe in der Vorschau sichtbar und frei von Darts?'))return;
  analysisEpoch++;
  geometry=signature(previous);
  save();
  setReference(previous);
  movingFrames=0;quiet=0;
  status('Dart-Erkennung bereit.');
  detectStatus('Erkennung bereit','ready');
};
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
function difference(a,b,threshold,values,offset){
  let count=0;
  const shift=offset||unshifted, r=shift[0],g=shift[1],bl=shift[2];
  for(let n=0;n<measuredPixels.length;n++){
    const i=measuredPixels[n],k=i*4;
    const value=Math.max(Math.abs(a[k]-b[k]-r),Math.abs(a[k+1]-b[k+1]-g),Math.abs(a[k+2]-b[k+2]-bl));
    if(value>=threshold){
      count++;
      if(values)values[i]=value;
    }
  }
  return count;
}
function sampleDart(shape,image,boardPoint){
  const {pixels:component,axis,length,frontWidth,point}=shape;
  const pixels=[];
  const stride=Math.max(1,Math.ceil(component.length/96));
  for(let n=0;n<component.length;n+=stride){
    const i=component[n];
    const signal=colorDistance(image,empty,i);
    if(signal>=9)pixels.push([i,signal]);
  }
  return {boardPoint,point,axis,length,frontWidth,pixels};
}
function dartGone(dart,image,offset){
  if(!dart.pixels.length)return false;
  const restored=dart.pixels.filter(([i,signal])=>
    colorDistance(image,empty,i,offset)<=Math.max(8,Math.min(25,signal*.44))).length;
  return restored/dart.pixels.length>=.76;
}
async function observe(image,w,h,epoch) {
  if(!previous)return;
  if(!empty){
    quietBeforeArm=difference(image,previous,22)<Math.max(24,measuredPixels.length*.002)?quietBeforeArm+1:0;
    return;
  }
  const high=sensitivity.value==='high', robust=sensitivity.value==='robust';
  const threshold=high?13:robust?24:19;
  const minPixels=high?12:robust?27:18;
  const still=difference(image,previous,threshold,null,brightnessOffset(image,previous));
  if(still>=Math.max(8,Math.floor(minPixels*.55))){
    if(!motionWindow){onset=performance.now();shotTurn=hub.turn();}
    motionWindow=22;
  }
  else if(motionWindow)motionWindow--;
  quiet=still>Math.max(28,w*h*.00072)?0:quiet+1;
  movingFrames=quiet===0?movingFrames+1:0;
  if(movingFrames===10)detectStatus('Bewegung im Bild · warte auf ruhiges Bild','checking');
  if(quiet<(robust?3:2)){candidate=null;clearFrames=0;return;}
  if(tracked.length || awaitingClear || rearmRequested || (!hub.testing&&Scoreboard.locked())){
    const offset=brightnessOffset(image,empty);
    const fromEmpty=difference(image,empty,threshold,null,offset);
    const gone=tracked.filter(dart=>dartGone(dart,image,offset)).length;
    const almostEmpty=fromEmpty<=Math.max(6,Math.min(minPixels-3,measuredPixels.length*.00016));
    const sampledClear=tracked.length>0 && gone===tracked.length && fromEmpty<=measuredPixels.length*.025;
    // Distinguish isolated video noise from a connected remnant of a dart.
    let clearEnough=almostEmpty;
    if(!clearEnough && (sampledClear||fromEmpty<measuredPixels.length*.008)){
      let dense=0;
      for(const i of measuredPixels){
        if(colorDistance(image,empty,i,offset)<threshold)continue;
        let neighbours=0;
        for(const step of [-w-1,-w,-w+1,-1,1,w-1,w,w+1]){
          if(colorDistance(image,empty,i+step,offset)>=threshold)neighbours++;
        }
        if(neighbours>=2&&++dense>=6)break;
      }
      clearEnough=dense<6 && (!tracked.length||gone===tracked.length);
    }
    if(clearEnough&&(!tracked.length||gone===tracked.length)){
      if(++clearFrames<4)return;
      setReference(image);hub.clear(id);
      detectStatus('Leere Scheibe erkannt – Kamera bereit.','ready');
      return;
    }
    clearFrames=0;
    hub.occupied(id);
    if(rearmRequested){
      detectStatus('Scheibe noch belegt oder Bild verändert · zum Abbrechen erneut tippen','waiting');
      return;
    }
    if(awaitingClear || (!hub.testing&&Scoreboard.locked())){
      detectStatus('Darts entfernen · Kamera wartet auf freie Scheibe','waiting');
      return;
    }
  }
  if((!hub.testing&&Scoreboard.locked()) || !motionWindow)return;
  if(changed?.length!==w*h||novel?.length!==w*h){
    changed=new Uint8Array(w*h);
    novel=new Uint8Array(w*h);
  }else{
    changed.fill(0);
    novel.fill(0);
  }
  const referenceShift=brightnessOffset(image,reference);
  const count=difference(image,reference,threshold,changed,referenceShift);
  if(count<minPixels){candidate=null;return;}
  if(count>w*h*.045){
    detectStatus('Große Bildänderung. Falls sich Kamera oder Licht bewegt haben, leere Scheibe neu erfassen.');
    candidate=null;return;
  }
  const emptyShift=brightnessOffset(image,empty);
  const oldShift=brightnessOffset(reference,empty);
  for(const i of measuredPixels){
    if(!changed[i])continue;
    const now=colorDistance(image,empty,i,emptyShift);
    const before=colorDistance(reference,empty,i,oldShift);
    if(now<Math.max(8,threshold-4)){
      changed[i]=0;
      continue;
    }
    if(before<=Math.max(9,now*.46))novel[i]=1;
  }
  const direction=byId('direction').value.split(',').map(Number);
  const settings={minPixels,minLength:high?8:11,ratio:high?2:2.6,alignment:.28,novel,tracks:tracked};
  const trackMotion=tracked.map(dart=>({...dart,displaced:dart.pixels.filter(([i])=>
    colorDistance(image,reference,i,referenceShift)>=threshold).length>=Math.max(4,dart.pixels.length*.10)}));
  const result=await searchDart(changed,w,h,threshold,direction,settings,trackMotion);
  if(epoch!==analysisEpoch)return;
  changed=result.change;novel=result.novel;
  if(shotTurn!==hub.turn()||!transform||!reference)return;
  const shape=result.shape;
  if(!shape){
    candidate=null;
    if(motionWindow===1)detectStatus('Spitze unklar · Treffer bei Bedarf manuell eintragen','review');
    return;
  }
  const point=shape.point;
  if(candidate && Math.hypot(candidate[0][0]-point[0],candidate[0][1]-point[1])<=5)candidate.push(point);
  else candidate=[point];
  if(candidate.length<(robust?4:3)){detectStatus('Treffer wird geprüft','checking');return;}
  const median=axis=>candidate.map(p=>p[axis]).sort((a,b)=>a-b)[Math.floor(candidate.length/2)];
  const stable=[median(0),median(1)];
  const boardPoint=transform(...stable);
  const hit=score(...boardPoint);
  if(!hit[0] && Math.hypot(...boardPoint)>190){
    detectStatus('Spitze außerhalb der kalibrierten Scheibe. Prüfe Richtung und Kalibrierpunkte.');
    candidate=null;
    return;
  }
  const scatter=Math.max(...candidate.map(p=>{
    const loc=transform(...p);
    return Math.hypot(loc[0]-boardPoint[0],loc[1]-boardPoint[1]);
  }));
  const shifted=transform(stable[0]+1,stable[1]+1);
  const pixelMargin=Math.hypot(shifted[0]-boardPoint[0],shifted[1]-boardPoint[1])*
    Math.max(1,w/video.videoWidth,h/video.videoHeight);
  const margin=Math.max(1.4,uncertainty*.85,pixelMargin+scatter);
  const nearWire=wireDistance(...boardPoint)<=margin;
  const nearDart=tracked.some(old=>Math.hypot(old.boardPoint[0]-boardPoint[0],old.boardPoint[1]-boardPoint[1])<Math.max(4,margin*1.6));
  const label=hit[0]===0?'0':hit[0]===25?'25':hit[1];
  // A soft, dark-only change is often a shadow. Ask before scoring it.
  let darker=0, peak=0;
  for(const pixel of shape.pixels){
    const channel=pixel*4+1;
    const delta=image[channel]-reference[channel]-referenceShift[1];
    if(delta<0)darker++;
    peak=Math.max(peak,Math.abs(delta));
  }
  const shadow=darker>shape.pixels.length*.9&&peak<Math.max(45,threshold*2);
  const review=shadow?'Möglicher Schatten':nearDart?'Darts sehr dicht':nearWire?'Nahe am Draht':shape.length<11?'Wenig Bildinformation':hit[0]===0?'Fehlwurf prüfen':'';
  hub.hit(id,{turn:shotTurn,start:onset,label,point:boardPoint,position:boardPoint,error:margin,review});
  tracked.push(sampleDart(shape,image,boardPoint));
  motionWindow=0;
  reference=image;lastPoint=stable;candidate=null;
  if((!hub.testing&&Scoreboard.locked()))detectStatus('Aufnahme abgeschlossen · Darts entfernen','waiting');
  else detectStatus('Dart erkannt · '+label+(review?' · '+review:''),review?'review':'hit');
}

function drawCalibration(){
  if(!inverse || empty)return;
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
  if(!first)return;
  const panel=byId('arena-camera-panel');
  if(panel.hidden||document.body.dataset.view!=='match')return;
  const preview=byId('arena-preview');
  if(preview.width!==canvas.width||preview.height!==canvas.height){
    preview.width=canvas.width;preview.height=canvas.height;
  }
  preview.getContext('2d').drawImage(canvas,0,0);
}
function frame(presented=false){
  if(video.readyState<2 || !video.videoWidth || (!presented && video.currentTime===lastTime))return;
  lastTime=video.currentTime;
  lastFresh=performance.now();
  firstFrame=true;reconnectSent=false;

  if(stalled){
    stalled=false;
    nativeState(true);
    verifyFrames=4;
    lastRecovery=0;
    recoverButton.hidden=true;
    if(!analysisError)detectStatus(awaitingClear?'Livebild zurück. Kamera wartet auf freie Scheibe.':
      empty?'Livebild zurück. Kamera bereit.':'Livebild zurück. Kalibriere die Scheibe.',awaitingClear?'waiting':empty?'ready':'setup');
  }
  if(marking)return; // Only the calibration canvas is frozen, not the native preview.
  // WebRTC can change resolution mid-game. Keep calibrated coordinates for the same aspect ratio.
  const scale=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
  const sameAspect=raw.height&&Math.abs(raw.width/raw.height-video.videoWidth/video.videoHeight)<.005;
  const keepSize=transform&&sameAspect;
  const w=keepSize?raw.width:Math.round(video.videoWidth*scale);
  const h=keepSize?raw.height:Math.round(video.videoHeight*scale);
  if(raw.width!==w || raw.height!==h){
    if(transform){resetVision();loadedCalibration=true;status('Bildformat geändert. Kalibriere die Scheibe erneut.');}
    canvas.width=raw.width=w;canvas.height=raw.height=h;
  }
  if(!loadedCalibration){
    loadedCalibration=true;
    preferences=saved();
    if(preferences.w===w&&preferences.h===h&&preferences.points?.length===9){
      try{
        points=preferences.points;
        fit=fitBoard(anchors.map(anchor=>anchor.board),points);
        if(installCalibration()){
          geometry=preferences.geometry||null;
          byId('direction').value=preferences.direction||'0,-1';
          sensitivity.value=preferences.sensitivity||'normal';
        }
      }catch{}
    }
  }
  const view=document.body.dataset.view;
  const previewOpen=first&&view==='match'&&!byId('arena-camera-panel').hidden;
  if(!document.body.classList.contains('clean')&&(view==='camera'||previewOpen)){
    context.drawImage(video,0,0,w,h);
    drawCalibration();
    if(lastPoint){
      context.beginPath();context.arc(...lastPoint,8,0,2*Math.PI);
      context.strokeStyle='#ffcf55';context.lineWidth=2;context.stroke();
    }
    mirrorMatchPreview();
  }
  if(!transform||analysisError||analysisBusy||performance.now()-analysisAt<(motionWindow?90:135))return;
  analysisAt=performance.now();
  const epoch=analysisEpoch;
  analysisBusy=true;
  // Yield before reading pixels; allow the preview and touch UI to paint.
  setTimeout(async()=>{
    try{
      if(epoch!==analysisEpoch||marking||!transform||video.readyState<2)return;
      pixels.drawImage(video,0,0,w,h);
      const image=pixels.getImageData(0,0,w,h).data;
      if(verifyGeometry(image)){
        hub.feed(id,Boolean(empty&&!awaitingClear));
        await observe(image,w,h,epoch);
      }
      if(epoch===analysisEpoch){previous=image;updateDiagnostics(performance.now());}
    }catch(error){
      if(epoch===analysisEpoch)analysisFailed(error);
    }finally{analysisBusy=false;}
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
  }else if(!('requestVideoFrameCallback' in video))safeFrame();
},95);
setInterval(()=>{
  const age=performance.now()-lastFresh;
  if(!video.srcObject || marking || document.hidden || age<(firstFrame?2500:12000))return;
  if(!stalled){
    diagnostics.textContent='Kein aktuelles Kamerabild';
    frames=sampleStart=0;
    stalled=true;
    analysisEpoch++;disposeWorker();
    nativeState(true,true);
    hub.disconnect(id);
    candidate=null;quiet=0;clearFrames=0;motionWindow=0;previous=null;
    recoverButton.hidden=false;
    detectStatus('Standbild · warte auf Livebild','error');
  }
  const now=performance.now();
  if(!lastRecovery){
    lastRecovery=now;
    recoverVideo(false).catch(()=>{});
  }
  if(age>=(firstFrame?8500:16000)&&!reconnectSent){
    reconnectSent=true;
    window.dispatchEvent(new CustomEvent('camera-stalled',{detail:id}));
  }
},750);
return {
  reconnecting(){
    analysisEpoch++;disposeWorker();
    hub.feed(id,false);
    candidate=previous=null;
    motionWindow=0;
    video.srcObject=null;
    nativeState(false);
    detectStatus('Neu verbinden …','checking');
  },
  async setStream(stream,key){
    if(stream===video.srcObject)return;
    const keepCalibration=deviceKey===key&&Boolean(transform);
    if(localStream && !outgoingSender){localStream.getTracks().forEach(track=>track.stop());localStream=null;}
    deviceKey=key;
    await show(stream,keepCalibration);
  },
  disconnect(key){
    if(deviceKey!==key)return;
    video.srcObject=null;nativeState(false);deviceKey=null;resetVision();hub.feed(id,false);
  }
};
}
window.DartCameras.A=createDartCamera('A');
window.DartCameras.B=createDartCamera('B');
}
