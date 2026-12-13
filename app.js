'use strict';
const byId=id=>document.getElementById(id);
const video=byId('video'), canvas=byId('board'), context=canvas.getContext('2d');
const raw=document.createElement('canvas'), pixels=raw.getContext('2d',{willReadFrequently:true});
const {calibrate,score,tip,initial,put,next}=Darts;
const steps=['20 (oben)','6 (rechts)','3 (unten)','11 (links)'];
let game=initial(), history=[];
let localStream, peer, points=[], transform, marking=false;
let empty, reference, previous, quiet=0, candidate, sightings=0, lastPoint, mask;
let lastTime=-1, cleared=true, manualEnd=false, removal=false;
const status=message=>{if(byId('status').textContent!==message) byId('status').textContent=message;};

function render() {
  game.rest.forEach((value,i)=>{
    byId('score'+i).textContent=value;
    byId('player'+i).classList.toggle('active',i===game.player);
  });
  const result=game.won ? 'Gewonnen!' : game.bust ? 'Bust. Aufnahme zählt 0.' :
    game.turn.length===3 ? 'Darts herausziehen.' : 'Wurf '+(game.turn.length+1)+' von 3';
  const hits=game.turn.length ? ' · '+game.turn.map(hit=>hit[1]).join(' / ') : '';
  const latest=!game.turn.length && game.latest ? ' · Zuletzt '+game.latest[1] : '';
  byId('turn').textContent='Spieler '+(game.player+1)+' · '+result+hits+latest;
  const locked=game.won || game.bust || game.turn.length===3;
  byId('miss').disabled=locked;
  byId('undo').disabled=!history.length;
  byId('next').disabled=!game.turn.length || game.won;
}
function apply(updated) {
  if(updated!==game){history.push(game);game=updated;render();}
}
byId('miss').onclick=()=>apply(put(game,[0,'Fehlwurf',false]));
byId('undo').onclick=()=>{if(history.length){game=history.pop();render();}};
byId('next').onclick=()=>{
  const updated=next(game);
  if(updated!==game) manualEnd=!cleared;
  apply(updated);
};
byId('manual').onsubmit=event=>{
  event.preventDefault();
  const field=byId('hit'), entry=field.value.trim().toUpperCase();
  const match=entry.match(/^([DT]?)([1-9]|1\d|20)$/);
  const hits={'0':[0,'Fehlwurf',false],'25':[25,'Outer Bull',false],'50':[50,'Bull',true],'BULL':[50,'Bull',true]};
  const hit=match ? [Number(match[2])*(match[1]==='T'?3:match[1]==='D'?2:1),entry,match[1]==='D'] : hits[entry];
  if(!hit){status('Gültige Eingaben sind 0, 1–20, D1–D20, T1–T20, 25 und Bull.');return;}
  if(put(game,hit)===game){status('Beende zuerst die Aufnahme oder korrigiere den letzten Wurf.');return;}
  apply(put(game,hit));field.value='';
};
byId('restart').onclick=()=>{
  if(history.length && !confirm('Laufendes Spiel zurücksetzen?')) return;
  game=initial(Number(byId('start').value));history=[];manualEnd=!cleared;render();
};

function resetVision() {
  points=[];transform=null;marking=false;empty=null;reference=null;previous=null;
  lastPoint=null;candidate=null;sightings=0;lastTime=-1;mask=null;removal=false;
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
      status('Kameras verbunden.');
    }
    if(connection.connectionState==='disconnected') status('Kameraverbindung unterbrochen.');
    if(connection.connectionState==='failed') {
      stopPairing();
      status('Die Geräte erreichen sich nicht. Prüfe, ob beide im selben WLAN sind und das WLAN Geräteverbindungen erlaubt.');
    }
  };
  connection.ontrack=event=>{
    if(peer===connection) show(event.streams[0] || new MediaStream([event.track])).catch(error=>status(error.message));
  };
  timeout=setTimeout(()=>{
    if(peer===connection && connection.connectionState!=='connected'){
      stopPairing();
      status('Kopplung abgelaufen. Erzeuge auf dem Anzeigegerät einen neuen Empfangscode.');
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
  status('Netzwerkadressen werden gesammelt …');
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
    try{await action();}catch(error){status(error.message);}
    finally{byId(id).disabled=false;}
  };
}
remoteAction('offer',async()=>{
  if(!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection)
    throw Error('Öffne die HTTPS-Adresse direkt in Safari oder Chrome.');
  byId('output').value='';
  stopPairing();
  status('Erlaube den Kamerazugriff für die lokale Kopplung.');
  // A live capture allows WebKit to include local ICE addresses.
  const temporaryCamera=localStream?.getVideoTracks().some(track=>track.readyState==='live') ?
    null : await navigator.mediaDevices.getUserMedia({video:true,audio:false});
  try {
    const connection=newPeer(temporaryCamera);
    connection.addTransceiver('video',{direction:'recvonly'});
    await output(connection,true);
    status('Empfangscode auf dem Kameragerät einfügen.');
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
    status('Antwortcode auf dem Anzeigegerät einfügen. Diese Seite offen lassen.');
  } catch(error) {
    if(peer===connection) stopPairing();
    throw error;
  }
});
remoteAction('accept',async()=>{
  if(!peer || peer.signalingState!=='have-local-offer') throw Error('Erzeuge zuerst einen Empfangscode.');
  await peer.setRemoteDescription(description('answer'));
  status('Direktverbindung wird aufgebaut.');
});
remoteAction('copy',async()=>{
  const field=byId('output');
  if(!field.value) throw Error('Erzeuge zuerst einen Code.');
  try {
    await navigator.clipboard.writeText(field.value);
    status('Code kopiert.');
  } catch {
    field.focus();
    field.select();
    field.setSelectionRange(0,field.value.length);
    status('Code markiert. Wähle im Menü „Kopieren“.');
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
    mask=new Uint8Array(raw.width*raw.height);
    let coverage=0;
    for(let i=0;i<mask.length;i++){
      const [x,y]=transform(i%raw.width,Math.floor(i/raw.width));
      if(Math.hypot(x,y)<=195){mask[i]=1;coverage++;}
    }
    if(coverage<mask.length*.05 || coverage>mask.length*.9) throw Error('Scheibe anders einrahmen und erneut kalibrieren.');
    status('Alle Darts entfernen und „Leere Scheibe erfassen“ drücken.');
  } catch(error){resetVision();status(error.message);}
};
byId('arm').onclick=()=>{
  if(!transform || !previous){status('Kalibriere zuerst die Scheibe.');return;}
  empty=previous;reference=empty;quiet=0;cleared=true;manualEnd=false;removal=false;lastPoint=null;candidate=null;sightings=0;
  status('Bereit. Nach jedem Wurf kurz warten.');
};
function difference(a,b) {
  const values=new Uint8Array(a.length);
  let count=0;
  for(let i=0;i<a.length;i++) if(mask[i]){
    const value=Math.abs(a[i]-b[i]);
    values[i]=value;
    if(value>=19) count++;
  }
  return {values,count};
}
function observe(gray,w,h) {
  if(!empty || !previous) return;
  const still=difference(gray,previous).count;
  quiet=still>Math.max(32,w*h*.00055)?0:quiet+1;
  if(quiet<3){candidate=null;sightings=0;return;}
  const fromEmpty=difference(gray,empty);
  if(fromEmpty.count<=Math.max(12,w*h*.00010)){
    if(!cleared && !manualEnd) apply(next(game));
    reference=empty;cleared=true;manualEnd=false;removal=false;candidate=null;sightings=0;
    return;
  }
  const change=difference(gray,reference);
  if(change.count<22){candidate=null;sightings=0;return;}
  if(!cleared) {
    // Removed darts erase an existing silhouette. Wait for the whole board to clear.
    let erased=0;
    for(let i=0;i<gray.length;i++)
      if(mask[i] && Math.abs(reference[i]-empty[i])>=24 && Math.abs(gray[i]-empty[i])<11) erased++;
    if(erased>Math.max(20,change.count*.34)) removal=true;
  }
  if(removal || manualEnd || game.won || game.bust || game.turn.length===3) return;
  if(change.count>w*h*.045){
    status('Große Bildänderung. Wenn sich Kamera oder Licht bewegt haben, leere Scheibe neu erfassen.');
    candidate=null;sightings=0;return;
  }
  const direction=byId('direction').value.split(',').map(Number);
  const point=tip(change.values,w,h,19,direction);
  if(!point){candidate=null;sightings=0;return;}
  if(candidate && Math.hypot(candidate[0]-point[0],candidate[1]-point[1])<=6) sightings++;
  else sightings=1;
  candidate=point;
  if(sightings<3) return;
  const hit=score(...transform(...point));
  if(!hit[0] && Math.hypot(...transform(...point))>190) return;
  apply(put(game,hit));
  reference=gray;cleared=false;lastPoint=point;candidate=null;sightings=0;
  status('Erkannt: '+hit[1]+' ('+hit[0]+').');
}
function frame() {
  if(video.readyState<2 || video.currentTime===lastTime || !video.videoWidth) return;
  lastTime=video.currentTime;
  const scale=Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));
  const w=Math.round(video.videoWidth*scale),h=Math.round(video.videoHeight*scale);
  if(raw.width!==w || raw.height!==h) {
    if(transform) {resetVision();status('Bildformat geändert. Kalibriere die Scheibe erneut.');}
    canvas.width=raw.width=w;canvas.height=raw.height=h;
  }
  pixels.drawImage(video,0,0,w,h);
  context.drawImage(raw,0,0);
  if(transform){
    const rgba=pixels.getImageData(0,0,w,h).data;
    const gray=new Uint8Array(w*h);
    for(let i=0;i<gray.length;i++){
      const j=i*4;
      gray[i]=(rgba[j]*77+rgba[j+1]*150+rgba[j+2]*29)>>8;
    }
    observe(gray,w,h);
    previous=gray;
  }
  const dots=lastPoint?[...points,lastPoint]:points;
  dots.forEach(([x,y],i)=>{
    context.beginPath();context.arc(x,y,i===4?8:4,0,2*Math.PI);
    context.strokeStyle=i===4?'#ffcf55':'#69e0aa';context.lineWidth=2;context.stroke();
  });
}
setInterval(frame,100);
render();
