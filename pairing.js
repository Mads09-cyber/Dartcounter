'use strict';
if(!readOnly){
const params=new URLSearchParams(location.search);
const senderMode=params.get('camera')==='1';
const saved=(key,fallback=null)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
function store(key,value){localStorage.setItem(key,JSON.stringify(value));}
function serviceUrl(value){
  const url=new URL(value.trim());
  if(url.protocol!=='https:' && !(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))
    throw Error('Der Verbindungsdienst benötigt HTTPS.');
  return url.origin+url.pathname.replace(/\/+$/,'');
}
async function request(base,route,data={},secret){
  const abort=new AbortController();
  const timeout=setTimeout(()=>abort.abort(),12000);
  try{
    const response=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',
      ...(secret?{Authorization:'Bearer '+secret}:{})},body:JSON.stringify(data),signal:abort.signal});
    const result=await response.json();
    if(!response.ok)throw Object.assign(new Error(result.error||'Verbindung fehlgeschlagen.'),{status:response.status});
    return result;
  }finally{clearTimeout(timeout);}
}
function rtc(){
  return new RTCPeerConnection({iceServers:[]});
}
async function gather(pc,description){
  await pc.setLocalDescription(description);
  if(pc.iceGatheringState==='complete')return pc.localDescription.sdp;
  await new Promise(resolve=>{
    const done=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);resolve();};
    const check=()=>{if(pc.iceGatheringState==='complete')done();};
    const timer=setTimeout(done,5500);
    pc.addEventListener('icegatheringstatechange',check);check();
  });
  return pc.localDescription?.sdp;
}
function currentUrl(camera,base,code){
  const url=new URL(location.href);
  url.hash='';
  url.search='';
  if(camera)url.searchParams.set('camera','1');
  url.searchParams.set('service',base);
  if(code)url.searchParams.set('code',code);
  return url.href;
}
function captureOptions(height){
  return {facingMode:{ideal:'environment'},width:{ideal:Math.round(height*16/9)},
    height:{ideal:height},frameRate:{ideal:height===1080?30:24,max:30}};
}
async function cameraTrack(height=540){
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Kamera benötigt HTTPS.');
  return navigator.mediaDevices.getUserMedia({video:captureOptions(height),audio:false});
}
function sender(){
  document.body.classList.add('sender-mode');
  byId('sender-screen').hidden=false;
  const report=message=>{byId('sender-state').textContent=message;};
  const key='crazyfrog-sender-v1';
  let registration=saved(key), stream, pc, round, busy=false;
  const quality=byId('sender-quality');
  const qualityKey='crazyfrog-sender-quality';
  quality.value=saved(qualityKey,'720');
  if(!quality.value)quality.value='720';
  let activeQuality=quality.value;
  const preview=byId('sender-preview');
  const sensor=FrogPhone.sender(preview);
  let wake=null,requesting=false,profile=null;
  async function keepAwake(){
    if(!navigator.wakeLock||wake||requesting||!stream||document.hidden)return;
    requesting=true;
    try{
      const lock=await navigator.wakeLock.request('screen');
      if(!stream||document.hidden){await lock.release();return;}
      wake=lock;
      lock.addEventListener('release',()=>{if(wake===lock)wake=null;});
    }catch{}finally{requesting=false}
  }
  function releaseScreen(){const lock=wake;wake=null;lock?.release().catch(()=>{});}
  window.addEventListener('pagehide',releaseScreen);
  window.addEventListener('pageshow',keepAwake);
  let monitoredPeer=null, lastEncoded=null, encodedAt=0, lastRestart=0, monitoring=false;
  async function checkSender(){
    if(monitoring||document.hidden||!stream||pc?.connectionState!=='connected')return;
    if(byId('sender-start').disabled)return;
    monitoring=true;
    const connection=pc, oldStream=stream;
    try{
      const outgoing=connection.getSenders().find(item=>item.track?.kind==='video');
      if(!outgoing)return;
      // The sensor works on the full local image. Only the tablet preview
      // needs to be encoded and sent when on-phone recognition is active.
      if(profile!==sensor.analysing)await limitSender(outgoing);
      if(sensor.analysing){lastEncoded=null;return;}
      if(!outgoing.getStats)return;
      const stats=await outgoing.getStats();
      const encoded=[...stats.values()].filter(r=>r.type==='outbound-rtp'&&(r.kind==='video'||r.mediaType==='video')&&Number.isFinite(r.framesEncoded));
      if(!encoded.length||pc!==connection||stream!==oldStream)return;
      const count=encoded.reduce((n,r)=>n+r.framesEncoded,0);
      const now=performance.now();
      if(monitoredPeer!==connection||lastEncoded!==count){
        monitoredPeer=connection;lastEncoded=count;encodedAt=now;return;
      }
      if(now-encodedAt<5000||now-lastRestart<12000)return;
      lastRestart=now;
      report('Videoencoder steht · Kamera wird neu gestartet.');
      const fresh=await cameraTrack(Number(quality.value));
      try{
        if(pc!==connection||stream!==oldStream){fresh.getTracks().forEach(t=>t.stop());return;}
        await outgoing.replaceTrack(fresh.getVideoTracks()[0]);
      }catch(error){fresh.getTracks().forEach(t=>t.stop());throw error;}
      stream=fresh;preview.srcObject=fresh;oldStream.getTracks().forEach(t=>t.stop());
      await preview.play();reportSize();
      encodedAt=performance.now();lastEncoded=null;
    }catch(error){report('Kamera erneut starten: '+error.message);}
    finally{monitoring=false;}
  }
  setInterval(checkSender,1500);
  async function limitSender(outgoing){
    try{
      const parameters=outgoing.getParameters();
      if(parameters.encodings?.length){
        const local=sensor.analysing;
        parameters.encodings[0].maxBitrate=local?550000:Number(quality.value)===1080?2400000:Number(quality.value)===720?1200000:750000;
        parameters.encodings[0].maxFramerate=local?10:24;
        await outgoing.setParameters(parameters);
        profile=local;
      }
    }catch{}
  }
  function reportSize(){
    if(preview.videoWidth)byId('capture-size').textContent='Aufnahme · '+preview.videoWidth+' × '+preview.videoHeight+' px';
  }
  preview.addEventListener('resize',reportSize);
  quality.onchange=async()=>{
    quality.disabled=true;
    try{
      const track=stream?.getVideoTracks()[0];
      if(track?.readyState==='live')await track.applyConstraints(captureOptions(Number(quality.value)));
      const outgoing=pc?.getSenders().find(item=>item.track?.kind==='video');
      if(outgoing)await limitSender(outgoing);
      activeQuality=quality.value;
      try{store(qualityKey,activeQuality);}catch{}
      reportSize();
    }catch{
      quality.value=activeQuality;
      byId('capture-size').textContent='Wechsel fehlgeschlagen. Kamera neu starten.';
    }finally{quality.disabled=false;}
  };
  const instance=crypto.randomUUID();
  const code=byId('sender-code'), base=byId('sender-service');
  base.value=params.get('service')||registration?.base||'';
  code.value=params.get('code')||'';
  if(registration&&!code.value)report('Kamera '+registration.slot+' gespeichert. Tippe auf „Kamera starten“.');
  async function poll(){
    if(!registration||busy||!stream)return;
    busy=true;
    const linked=registration;
    try{
      const video=stream.getVideoTracks()[0];
      const result=await request(linked.base,'/camera',{id:linked.id,instance,ready:video?.readyState==='live'&&!video.muted},linked.token);
      if(linked!==registration)return;
      if(!result.approved){report('Bestätige die Kamera auf dem Anzeigegerät.');return;}
      if(!result.offer){
        report('Kamera '+linked.slot+' gekoppelt · warte auf Anzeige.');
        return;
      }
      if(round!==result.offer.round){
        pc?.close();
        const connection=rtc();
        pc=connection;
        sensor.stop();
        connection.ondatachannel=event=>{if(pc===connection)sensor.accept(event.channel);};
        connection.onconnectionstatechange=()=>{
          if(pc!==connection)return;
          if(connection.connectionState==='connected')report('Kamera '+linked.slot+' sendet live.');
          if(connection.connectionState==='failed'||connection.connectionState==='disconnected')report('Kameraverbindung wird wiederhergestellt.');
        };
        await connection.setRemoteDescription({type:'offer',sdp:result.offer.sdp});
        const outgoing=connection.addTrack(video,stream);
        await limitSender(outgoing);
        const sdp=await gather(connection,await connection.createAnswer());
        if(linked!==registration||pc!==connection)return;
        await request(linked.base,'/answer',{id:linked.id,round:result.offer.round,sdp},linked.token);
        round=result.offer.round;
        report(connection.connectionState==='connected'?'Kamera '+linked.slot+' sendet live.':'Kamera '+linked.slot+' wird verbunden.');
      }else if(pc?.connectionState==='connected'){
        report('Kamera '+linked.slot+' sendet live.');
      }
    }catch(error){if(linked===registration){
      if(error.status===401){
        releaseScreen();sensor.stop();registration=null;store(key,null);pc?.close();stream?.getTracks().forEach(track=>track.stop());stream=null;
        report('Kopplung entfernt. Verwende einen neuen Code.');
      }else report('Verbindungsdienst wird erneut kontaktiert.');
    }}finally{busy=false;}
  }
  byId('sender-start').onclick=async()=>{
    byId('sender-start').disabled=true;
    try{
      const address=serviceUrl(base.value);
      if(code.value){
        if(!/^\d{7}$/.test(code.value))throw Error('Gib den siebenstelligen Kopplungscode ein.');
        const replacement=await request(address,'/join',{code:code.value});
        registration={...replacement,base:address};store(key,registration);
        pc?.close();round=null;
        code.value='';
        history.replaceState(null,'',currentUrl(true,address));
      }
      if(!registration||registration.base!==address)throw Error('Zum ersten Verbinden brauchst du einen Kopplungscode.');
      if(!stream?.getVideoTracks().some(track=>track.readyState==='live'&&!track.muted)){
        const previous=stream;
        stream=await cameraTrack(Number(quality.value));
        if(pc&&previous){
          const outgoing=pc.getSenders().find(item=>item.track?.kind==='video');
          if(outgoing)await outgoing.replaceTrack(stream.getVideoTracks()[0]);
        }
        previous?.getTracks().forEach(track=>track.stop());
      }
      preview.srcObject=stream;await preview.play();reportSize();keepAwake();
      await poll();
    }catch(error){report(error.message);}
    finally{byId('sender-start').disabled=false;}
  };
  byId('sender-forget').onclick=()=>{
    releaseScreen();sensor.stop();registration=null;store(key,null);pc?.close();pc=null;round=null;
    stream?.getTracks().forEach(track=>track.stop());stream=null;byId('sender-preview').srcObject=null;
    byId('capture-size').textContent='Kamera getrennt';
    report('Kopplung auf diesem Handy entfernt.');
  };
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&registration&&stream&&!byId('sender-start').disabled){
      byId('sender-start').click();
    }
  });
  setInterval(poll,850);
}
function display(){
  const key='crazyfrog-display-v1';
  let owner=saved(key), burst=0, busy=false, actionBusy=false, slotState='', approval, temp, expired=false;
  const peers=new Map(), slots=byId('pairing-slots');
  const message=byId('pairing-message'), address=byId('signal-url');
  address.value=owner?.base||params.get('service')||'';
  function tell(value){if(message.textContent!==value)message.textContent=value;}
  function drop(slot){
    const old=peers.get(slot);
    if(!old)return;
    peers.delete(slot);
    clearTimeout(old.reconnectTimer);
    window.DartCameras[slot].disconnect('paired-'+old.camera.id);
    old.pc.close();
  }
  const expiredError=error=>error.status===401||/Anzeige nicht angemeldet/i.test(error.message||'');
  function markExpired(){
    expired=true;
    byId('signal-save').textContent='Anzeige neu anmelden';
    byId('pairing-invite').hidden=true;
    tell('Anmeldung abgelaufen. Tippe auf „Anzeige neu anmelden“. Danach Kameras erneut koppeln.');
  }
  async function relay(route,data){
    if(!owner)throw Error('Zuerst die Adresse des Verbindungsdienstes speichern.');
    if(expired)throw Error('Anmeldung abgelaufen. Tippe auf „Anzeige neu anmelden“.');
    const activeOwner=owner;
    try{return await request(activeOwner.base,route,data,activeOwner.token);}
    catch(error){
      if(expiredError(error)&&owner===activeOwner){
        markExpired();
        throw Error('Anmeldung abgelaufen. Tippe auf „Anzeige neu anmelden“.');
      }
      throw error;
    }
  }
  function action(task){
    return async()=>{
      if(actionBusy)return;
      actionBusy=true;
      try{await task();slotState='';}
      catch(error){tell(error.message);}
      finally{actionBusy=false;}
    };
  }
  byId('signal-save').onclick=action(async()=>{
    const base=serviceUrl(address.value);
    const same=owner?.base===base;
    if(same&&!expired){
      try{
        const {cameras}=await request(base,'/list',{},owner.token);
        if(!Array.isArray(cameras))throw Error('Unerwartete Antwort des Verbindungsdienstes.');
        tell('Anzeige angemeldet. Kamera hinzufügen.');
        render(cameras);
        return;
      }catch(error){
        if(!expiredError(error))throw error;
        markExpired();
      }
    }
    tell('Anzeige wird angemeldet …');
    const {token}=await request(base,'/create');
    if(typeof token!=='string'||!token)throw Error('Der Verbindungsdienst hat keine Anmeldung vergeben.');
    const renewed=same;
    const updated={base,token};store(key,updated);
    for(const slot of peers.keys())drop(slot);
    owner=updated;expired=false;burst=0;slotState='';
    byId('signal-save').textContent='Adresse speichern';
    byId('pairing-invite').hidden=true;
    render([]);
    tell(renewed?'Anzeige neu angemeldet. Bitte neuen Kameralink erstellen.':'Verbindungsdienst gespeichert. Kamera hinzufügen.');
  });
  byId('pairing-help').onclick=action(async()=>{
    temp?.getTracks().forEach(track=>track.stop());
    const stream=await cameraTrack();
    temp=stream;
    setTimeout(()=>{if(temp===stream){stream.getTracks().forEach(track=>track.stop());temp=null;}},35000);
    for(const slot of peers.keys())drop(slot);
    tell('Kameraberechtigung für Safari aktiv. Die Handykameras werden neu verbunden.');
  });
  async function invite(slot){
    const data=await relay('/invite',{slot});
    const url=currentUrl(true,owner.base,data.code);
    byId('pairing-invite').hidden=false;
    byId('pairing-code').textContent='Kamera '+slot+' · Code '+data.code+' · 2 Minuten gültig';
    byId('sender-link').href=url;
    byId('copy-invite').onclick=action(async()=>{
      await navigator.clipboard.writeText(url);
      tell('Link kopiert. Öffne ihn auf dem Kamerahandy.');
    });
  }
  let lastList=[];
  function render(cameras){
    lastList=cameras;
    const state=JSON.stringify(cameras.map(({id,slot,name,approved,ready})=>[id,slot,name,approved,ready]))+
      String([...peers.values()].map(peer=>peer.pc.connectionState));
    if(slotState===state)return;
    slotState=state;
    slots.replaceChildren();
    function button(container,label,task){
      const el=document.createElement('button');el.type='button';el.textContent=label;el.onclick=action(task);
      container.append(el);
    }
    for(const slot of ['A','B']){
      if(slot==='B'&&window.dartCameraCount===1)continue;
      const group=document.createElement('section'), label=document.createElement('p');
      const current=cameras.find(item=>item.slot===slot&&item.approved);
      const pending=cameras.find(item=>item.slot===slot&&!item.approved);
      const link=peers.get(slot);
      label.textContent=current?current.name+' · '+(current.ready?(link?.pc.connectionState==='connected'?'verbunden':'verbindet'):'Handykamera starten'):'Kamera '+slot;
      group.append(label);
      button(group,current?'Kamera '+slot+' ersetzen':'Kamera '+slot+' hinzufügen',()=>invite(slot));
      if(current){
        button(group,'Umbenennen',async()=>{
          const name=prompt('Kameraname',current.name);
          if(name)await relay('/rename',{id:current.id,name});
        });
        button(group,'Entfernen',async()=>{
          if(!confirm(current.name+' von dieser Anzeige trennen?'))return;
          await relay('/remove',{id:current.id});
          drop(slot);
        });
      }
      if(pending)button(group,'Kamera '+slot+' bestätigen',async()=>{
        await relay('/approve',{id:pending.id});
        drop(slot);
        byId('pairing-invite').hidden=true;
        tell('Kamera '+slot+' bestätigt.');
      });
      slots.append(group);
    }
  }
  window.addEventListener('camera-stalled',event=>{
    const slot=event.detail;
    const link=peers.get(slot);
    if(!link)return;
    peers.delete(slot);
    clearTimeout(link.reconnectTimer);
    window.DartCameras[slot].reconnecting();
    link.pc.close();
    poll();
  });
  async function connect(camera){
    const old=peers.get(camera.slot);
    if(old && old.camera.id===camera.id && old.camera.instance===camera.instance &&
      (old.pc.connectionState==='connected'||old.pc.connectionState==='disconnected'&&old.reconnectTimer||Date.now()-old.since<24000)){
      if(camera.answer?.round===old.round&&!old.pc.remoteDescription)
        await old.pc.setRemoteDescription({type:'answer',sdp:camera.answer.sdp});
      return;
    }
    if(old&&old.camera.id!==camera.id)drop(camera.slot);
    else if(old){
      peers.delete(camera.slot);
      clearTimeout(old.reconnectTimer);
      window.DartCameras[camera.slot].reconnecting();
      old.pc.close();
    }
    const pc=rtc(), round=crypto.randomUUID();
    const link={pc,round,camera,since:Date.now()};
    peers.set(camera.slot,link);
    pc.onconnectionstatechange=()=>{
      if(peers.get(camera.slot)!==link)return;
      clearTimeout(link.reconnectTimer);
      if(pc.connectionState==='disconnected'){
        link.reconnectTimer=setTimeout(()=>{
          if(peers.get(camera.slot)===link&&pc.connectionState==='disconnected'){
            window.dispatchEvent(new CustomEvent('camera-stalled',{detail:camera.slot}));
          }
        },8500);
      }
      if(pc.connectionState==='failed'){
        link.reconnectTimer=null;
        link.since=0;
        tell('Kamera '+camera.slot+' · Netzwerkverbindung fehlgeschlagen. Neuversuch läuft.');
      }
    };
    let sensor=null;
    try{sensor=pc.createDataChannel(FrogPhone.label);}catch{}
    pc.ontrack=event=>{
      if(peers.get(camera.slot)!==link)return;
      window.DartCameras[camera.slot].setStream(event.streams[0]||new MediaStream([event.track]),'paired-'+camera.id,sensor)
        .catch(error=>tell(error.message));
    };
    pc.addTransceiver('video',{direction:'recvonly'});
    const sdp=await gather(pc,await pc.createOffer());
    if(peers.get(camera.slot)!==link)return;
    if(!sdp?.includes('a=candidate:')){
      tell('Keine Netzwerkadresse gefunden. Tippe bei Safari auf „Verbindungshilfe“.');
      return;
    }
    await relay('/offer',{id:camera.id,instance:camera.instance,round,sdp});
  }
  async function poll(){
    if(!owner||busy||expired||actionBusy)return;
    busy=true;
    const displayOwner=owner;
    try{
      const {cameras}=await relay('/list');
      if(owner!==displayOwner)return;
      if(burst){burst=0;tell('Verbindungsdienst wieder erreichbar.');}
      for(const slot of [...peers.keys()]){
        if(!cameras.some(item=>item.approved&&item.slot===slot&&item.id===peers.get(slot)?.camera.id))drop(slot);
      }
      render(cameras);
      const attempts=await Promise.allSettled(cameras.filter(camera=>camera.approved&&camera.ready&&(camera.slot==='A'||window.dartCameraCount!==1)).map(connect));
      for(const attempt of attempts)if(attempt.status==='rejected'&&attempt.reason?.status!==409)tell(attempt.reason?.message||'Verbindung fehlgeschlagen.');
    }catch(error){
      if(owner===displayOwner&&!expired&&++burst===2)tell('Verbindungsdienst vorübergehend nicht erreichbar. Erneuter Versuch läuft.');
    }finally{busy=false;}
  }
  window.addEventListener('camera-count',()=>{
    if(window.dartCameraCount===1){
      drop('B');
      if(byId('pairing-code').textContent.startsWith('Kamera B'))byId('pairing-invite').hidden=true;
    }
    slotState='';render(lastList);poll();
  });
  render([]);
  setInterval(poll,850);
  poll();
}
if(senderMode)sender();else display();
}

