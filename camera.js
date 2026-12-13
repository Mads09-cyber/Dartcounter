'use strict';
if(!readOnly){
const video=byId('video'), canvas=byId('board'), context=canvas.getContext('2d');
const raw=document.createElement('canvas'), pixels=raw.getContext('2d',{willReadFrequently:true});
const {calibrate,score,tip}=Darts;
const steps=['20 (oben)','6 (rechts)','3 (unten)','11 (links)'];
const pairingNotice=document.createElement('p');
pairingNotice.setAttribute('role','status');
pairingNotice.style.fontWeight='600';
byId('accept').after(pairingNotice);
const pairingStatus=message=>{pairingNotice.textContent=message; status(message);};
const sensitivity=document.createElement('select');
sensitivity.id='sensitivity';
sensitivity.add(new Option('Normal','normal'));
sensitivity.add(new Option('Hoch','high'));
sensitivity.add(new Option('Robust (ruhiger)','robust'));
const sensitivityLabel=document.createElement('label');
sensitivityLabel.htmlFor='sensitivity';
sensitivityLabel.append('Empfindlichkeit ',sensitivity);
byId('direction').parentElement.after(sensitivityLabel);
const detection=document.createElement('p');
detection.setAttribute('role','status');
byId('status').after(detection);
function detectStatus(message){
  if(detection.textContent!==message) detection.textContent=message;
}
detectStatus('Treffererkennung wartet auf Kamera und leere Referenz.');
let movingFrames=0, clearFrames=0, measuredPixels=[], pending=null, inverse=null;
let localStream, peer, points=[], transform, marking=false;
let empty, reference, previous, quiet=0, candidate, sightings=0, lastPoint;
let lastTime=-1, cleared=true, manualEnd=false, removal=false;
const status=message=>{if(byId('status').textContent!==message) byId('status').textContent=message;};

const proposal=document.createElement('div');
proposal.className='actions';
proposal.hidden=true;
const proposedLabel=document.createElement('strong');
const acceptHit=document.createElement('button');
acceptHit.textContent='Treffer bestätigen';
const discardHit=document.createElement('button');
discardHit.textContent='Verwerfen';
proposal.append(proposedLabel,acceptHit,discardHit);
byId('manual').before(proposal);
function clearPending(){
  pending=null;
  proposal.hidden=true;
}
acceptHit.onclick=()=>{
  if(pending && Scoreboard.add(pending,'Kamera'))clearPending();
};
discardHit.onclick=()=>{
  clearPending();
  detectStatus('Treffer verworfen. Du kannst den richtigen Dart im Eingabefeld buchen.');
};
window.addEventListener('manual-advance',()=>{
  manualEnd=!cleared;
  clearPending();
});

function resetVision() {
  points=[];transform=null;marking=false;empty=null;reference=null;previous=null;
  lastPoint=null;candidate=null;sightings=0;lastTime=-1;measuredPixels=[];inverse=null;removal=false;movingFrames=0;clearFrames=0;
  clearPending();
  detectStatus('Treffererkennung wartet auf Kamera und leere Referenz.');
}
async function show(stream) {
  video.srcObject=stream;
  resetVision();
  await video.play();
  status('Kamera bereit. Kalibriere die Scheibe.');
}
byId('local').onclick=async()=>{
  try {
    if(!navigator.mediaDevices?.getUserMedia) throw Error('Kamera benötigt HTTPS oder localhost.');
    const deviceId=byId('devices').value;
    if(localStream) localStream.getTracks().forEach(track=>track.stop());
    const videoConfig={width:{ideal:1280},height:{ideal:720}};
    if(deviceId) videoConfig.deviceId={exact:deviceId};
    else videoConfig.facingMode={ideal:'environment'};
    localStream=await navigator.mediaDevices.getUserMedia({video:videoConfig,audio:false});
    await show(localStream);
    const devices=await navigator.mediaDevices.enumerateDevices();
    byId('devices').replaceChildren(new Option('Rückkamera / Standard',''));
    for(const device of devices.filter(device=>device.kind==='videoinput'))
      byId('devices').add(new Option(device.label || 'Kamera',device.deviceId));
    byId('devices').value=localStream.getVideoTracks()[0].getSettings().deviceId || '';
  } catch(error){status(error.message);}
};
function newPeer(temporaryCamera) {
  stopPairing();
  const connection=new RTCPeerConnection({iceServers:[]});
  peer=connection;
  let timeout;
  function releaseCamera() {
    temporaryCamera?.getTracks().forEach(track=>track.stop());
    temporaryCamera=null;
  }
  stopPairing=()=>{
    clearTimeout(timeout);
    releaseCamera();
    connection.close();
  };
  connection.onconnectionstatechange=()=>{
    if(peer!==connection) return;
    if(connection.connectionState==='connected') {
      clearTimeout(timeout);
      releaseCamera();
      pairingStatus('Kameras verbunden.');
    }
    if(connection.connectionState==='disconnected') pairingStatus('Kameraverbindung unterbrochen.');
    if(connection.connectionState==='failed') {
      stopPairing();
      pairingStatus('Die Geräte erreichen sich nicht. Prüfe, ob beide im selben WLAN sind und das WLAN Geräteverbindungen erlaubt.');
    }
  };
  connection.ontrack=event=>{
    if(peer===connection) show(event.streams[0] || new MediaStream([event.track])).catch(error=>pairingStatus(error.message));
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
    connection.addTrack(track,localStream);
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

byId('calibrate').onclick=()=>{
  if(video.readyState<2){status('Starte zuerst die Kamera.');return;}
  resetVision();
  marking=true;
  status('Tippe auf die Mitte der '+steps[0]+' am äußeren Draht des Doppelrings.');
};
canvas.onclick=event=>{
  if(!marking || !raw.width) return;
  const rect=canvas.getBoundingClientRect();
  const scale=Math.min(rect.width/canvas.width,rect.height/canvas.height);
  const x=(event.clientX-rect.left-(rect.width-canvas.width*scale)/2)/scale;
  const y=(event.clientY-rect.top-(rect.height-canvas.height*scale)/2)/scale;
  if(x<0 || y<0 || x>=canvas.width || y>=canvas.height)return;
  points.push([x,y]);
  if(points.length<4){status('Tippe am äußeren Doppeldraht auf '+steps[points.length]+'.');return;}
  marking=false;
  try {
    transform=calibrate(points);
    inverse=calibrate([[0,-170],[170,0],[0,170],[-170,0]],points);
    measuredPixels=[];
    for(let i=0;i<raw.width*raw.height;i++){
      const [x,y]=transform(i%raw.width,Math.floor(i/raw.width));
      if(Math.hypot(x,y)<=195)measuredPixels.push(i);
    }
    if(measuredPixels.length<raw.width*raw.height*.05 || measuredPixels.length>raw.width*raw.height*.9) throw Error('Scheibe anders einrahmen und erneut kalibrieren.');
    status('Alle Darts entfernen und „Leere Scheibe erfassen“ drücken.');
  } catch(error){resetVision();status(error.message);}
};
byId('arm').onclick=()=>{
  if(!transform || !previous){status('Kalibriere zuerst die Scheibe.');return;}
  empty=previous;reference=empty;quiet=0;cleared=true;manualEnd=false;removal=false;lastPoint=null;candidate=null;sightings=0;
  status('Bereit. Nach jedem Wurf kurz warten.');
  movingFrames=0;clearFrames=0;clearPending();
  detectStatus('Erkennung aktiv. Leere Scheibe als Referenz gespeichert. Setze einen einzelnen Probepfeil ein.');
};
function colorDistance(a,b,i){
  const k=i*4;
  return Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]));
}
function difference(a,b,threshold,values){
  let count=0;
  for(const i of measuredPixels){
    const value=colorDistance(a,b,i);
    if(value>=threshold){
      count++;
      if(values)values[i]=value;
    }
  }
  return count;
}
function observe(image,w,h) {
  if(!empty || !previous)return;
  const high=sensitivity.value==='high', robust=sensitivity.value==='robust';
  const threshold=high?13:robust?24:19;
  const minPixels=high?12:robust?27:18;
  const still=difference(image,previous,22);
  quiet=still>Math.max(28,w*h*.00072)?0:quiet+1;
  movingFrames=quiet===0?movingFrames+1:0;
  if(movingFrames===10)detectStatus('Bild bewegt sich oder Licht schwankt. Die Erkennung wartet auf ein ruhiges Bild.');
  if(quiet<(robust?3:2)){candidate=null;sightings=0;clearFrames=0;return;}
  const fromEmpty=difference(image,empty,threshold);
  if(fromEmpty<=Math.max(5,Math.min(minPixels-2,w*h*.00007))){
    if(++clearFrames<4)return;
    if(!cleared && !manualEnd && !pending){
      if(Scoreboard.advance())detectStatus('Scheibe wieder frei. Spielerwechsel ausgeführt.');
    }
    reference=empty;cleared=true;manualEnd=false;removal=false;candidate=null;sightings=0;
    return;
  }
  clearFrames=0;
  if(pending || manualEnd || removal || Scoreboard.locked()) return;
  const changed=new Uint8Array(w*h);
  const count=difference(image,reference,threshold,changed);
  if(count<minPixels){candidate=null;sightings=0;return;}
  if(count>w*h*.045){
    detectStatus('Große Bildänderung. Falls sich Kamera oder Licht bewegt haben, leere Scheibe neu erfassen.');
    candidate=null;sightings=0;return;
  }
  if(!cleared){
    let erased=0;
    for(const i of measuredPixels)if(changed[i] && colorDistance(reference,empty,i)>=threshold+4 && colorDistance(image,empty,i)<threshold-4)erased++;
    if(erased>Math.max(12,count*.38)){
      removal=true;
      detectStatus('Darts werden entfernt. Warte, bis die Scheibe leer ist.');
      return;
    }
  }
  const direction=byId('direction').value.split(',').map(Number);
  const settings={minPixels,minLength:high?8:11,ratio:high?2:2.6,alignment:.28,report:detectStatus};
  const point=tip(changed,w,h,threshold,direction,settings);
  if(!point){candidate=null;sightings=0;return;}
  const boardPoint=transform(...point);
  const hit=score(...boardPoint);
  if(!hit[0] && Math.hypot(...boardPoint)>190){
    detectStatus('Spitze außerhalb der kalibrierten Scheibe. Prüfe Richtung und Kalibrierpunkte.');
    return;
  }
  if(candidate?.label===hit[1] && Math.hypot(candidate.point[0]-point[0],candidate.point[1]-point[1])<=5)sightings++;
  else sightings=1;
  candidate={point,label:hit[1]};
  if(sightings<(robust?4:3))return;
  const label=hit[0]===0?'0':hit[0]===25?'25':hit[1];
  if(byId('review').value==='confirm'){
    pending=label;
    proposedLabel.textContent='Erkannt: '+label;
    proposal.hidden=false;
  }else if(!Scoreboard.add(label,'Kamera'))return;
  reference=image;cleared=false;lastPoint=point;candidate=null;sightings=0;
  detectStatus('Treffer erkannt: '+hit[1]+' ('+hit[0]+').');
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
}
function frame() {
  if(video.readyState<2 || video.currentTime===lastTime || !video.videoWidth)return;
  lastTime=video.currentTime;
  const scale=Math.min(1,768/Math.max(video.videoWidth,video.videoHeight));
  const w=Math.round(video.videoWidth*scale),h=Math.round(video.videoHeight*scale);
  if(raw.width!==w || raw.height!==h){
    if(transform){resetVision();status('Bildformat geändert. Kalibriere die Scheibe erneut.');}
    canvas.width=raw.width=w;canvas.height=raw.height=h;
  }
  pixels.drawImage(video,0,0,w,h);
  if(transform){
    const image=pixels.getImageData(0,0,w,h).data;
    observe(image,w,h);
    previous=image;
  }
  if(document.body.classList.contains('clean'))return;
  context.drawImage(raw,0,0);
  drawCalibration();
  const dots=lastPoint?[...points,lastPoint]:points;
  dots.forEach(([x,y],i)=>{
    context.beginPath();context.arc(x,y,i===4?8:4,0,2*Math.PI);
    context.strokeStyle=i===4?'#ffcf55':'#69e0aa';context.lineWidth=2;context.stroke();
  });
}
let lastFrame=0;
if('requestVideoFrameCallback' in video){
  const onVideoFrame=now=>{
    video.requestVideoFrameCallback(onVideoFrame);
    if(now-lastFrame>=58){lastFrame=now;frame();}
  };
  video.requestVideoFrameCallback(onVideoFrame);
}
setInterval(()=>{
  if(performance.now()-lastFrame>=130)frame();
},65);
}
