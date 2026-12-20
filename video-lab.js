'use strict';
if(!readOnly&&!document.body.classList.contains('sender-mode'))(()=>{
  const $=id=>document.getElementById('vl-'+id);
  const model=window.FrogVideoModel, panel=$('panel'),video=$('video'),canvas=$('canvas'),pen=canvas.getContext('2d');
  const localStorageKey='crazyfrog-video-model-v1',maxRows=1000;
  let database=null,rows=[],file=null,clip=null,url='',points=[],fit=null,frame=null,before=null,after=null,analysis=null,mark=null;
  let zoomFocus=null;const zoom=$('zoom'),zp=zoom.getContext('2d');
  let worker=null,busy=false,opening=0,mode='idle',result=null,enabled=false,revision=0,resolution=null;
  const setStatus=(message)=>{$('status').textContent=message};
  function readModel(){
    try{
      const data=JSON.parse(localStorage.getItem(localStorageKey)||'null');
      if(!data||!data.result||!data.result.stats)return;
      result=data.result;enabled=data.enabled===true;
    }catch{}
  }
  readModel();
  function storeModel(){
    try{localStorage.setItem(localStorageKey,JSON.stringify({result,enabled}));return true}
    catch{enabled=false;try{localStorage.removeItem(localStorageKey)}catch{}setStatus('Modell konnte nicht auf diesem Gerät gespeichert werden.');return false}
  }
  function invalidate(){
    if(worker){worker.terminate();worker=null;}
    revision++;result=null;enabled=false;storeModel();
  }
  window.FrogVideoLab={activeModel(camera){
    const value=enabled?result?.models?.[camera]:null;
    return model.validModel(value)?value:null;
  }};
  window.addEventListener('storage',e=>{
    if(e.key!==localStorageKey&&e.key!==null)return;
    revision++;if(worker){worker.terminate();worker=null;busy=false}
    result=null;enabled=false;readModel();refresh();loadRows().catch(()=>{});
  });
  const statText=s=>{
    if(!s||!s.total)return 'Noch keine Prüfwürfe.';
    const pct=n=>Math.round(100*n/s.total)+' %';
    return s.total+' Würfe / '+s.clips+' Videos · bisher '+s.baseline+'/'+s.total+' ('+pct(s.baseline)+') · neu '+s.trained+'/'+s.total+' ('+pct(s.trained)+')'+
      (s.oldError!=null?' · mittlerer Spitzenfehler '+s.oldError.toFixed(1)+' → '+s.newError.toFixed(1)+' mm':'')+
      (s.pass?' · Freigabe möglich.':' · Noch nicht freigegeben.');
  };
  function refresh(){
    const total=rows.length,train=rows.filter(r=>r.role==='train').length;
    $('counts').textContent=total+' von '+maxRows+' Beispielen · '+train+' Lernen · '+rows.filter(r=>r.role==='A').length+' Prüfung A · '+rows.filter(r=>r.role==='B').length+' Prüfung B';
    $('train').disabled=busy||!database||total===0;
    $('export').disabled=busy||!total;
    $('delete').disabled=busy||!total;
    $('remove').disabled=busy||!clip||!rows.some(r=>r.clip===clip);
    $('model-status').textContent=result?
      (result.ready?result.usable+' nutzbare Lernwürfe aus '+result.trainClips+' Videos.':'Noch zu wenig nutzbare Lernwürfe ('+result.usable+'/30, mindestens zwei unabhängige Lernvideos).'):
      'Noch keine aktuelle Modellauswertung.';
    for(const c of ['A','B'])$('test-'+c).textContent=statText(result?.stats?.[c]);
    const available=['A','B'].some(c=>model.validModel(result?.models?.[c]));
    $('enable').disabled=!available||busy;
    $('enable').checked=available&&enabled;
    $('active').textContent=available?(enabled?'Aktiv für '+['A','B'].filter(c=>model.validModel(result.models[c])).join(' + ')+', nur bei passender Kalibrierung.':'Geprüftes Modell verfügbar. Aktivierung freiwillig.'):
      'Standardmodell bleibt aktiv.';
    $('file').disabled=busy||!database;
    $('role').disabled=busy||!clip||rows.some(r=>r.clip===clip);
    $('direction').disabled=busy||!clip||!!after;
    $('calibrate').disabled=busy||!clip||video.readyState<2||video.seeking;
    $('anchor').disabled=busy||mode!=='calibrate';
    $('cal-save').disabled=busy||mode!=='calibrate'||points.filter(Boolean).length!==9;
    $('cal-reset').disabled=busy||mode!=='calibrate';
    $('before').disabled=busy||!fit||video.seeking||video.readyState<2;
    $('after').disabled=busy||!fit||!before||video.currentTime<=before.time+.03||video.seeking||video.readyState<2;
    $('field').disabled=busy||mode!=='annotate'||!mark;
    $('save').disabled=busy||mode!=='annotate'||!mark||!model.labels.includes($('field').value)||!after||rows.length>=maxRows;
    $('skip').disabled=busy||mode!=='annotate'||!after;
    $('marking').hidden=!['calibrate','annotate'].includes(mode);
    $('position').textContent=Number.isFinite(video.duration)?video.currentTime.toFixed(2)+' / '+video.duration.toFixed(2)+' s':'–';
    $('before-status').textContent=before?'Vorherbild '+before.time.toFixed(2)+' s gespeichert.':'Kein Vorherbild gespeichert.';
    $('step-status').textContent=mode==='calibrate'?'Markierung '+(Number($('anchor').value)+1)+'/9 · '+model.anchors[Number($('anchor').value)].text:
      mode==='annotate'?'Markiere den tatsächlichen Einschlagpunkt des neuen Darts im Standbild.':
      fit?'Kalibrierung gespeichert. Wähle ein ruhiges Vorher- und Nachherbild.':'Markiere vor der Analyse die Scheibe.';
  }
  function initDB(){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('crazyfrog-video-training-v1',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('shots',{keyPath:'id'});
      req.onsuccess=()=>{database=req.result;database.onversionchange=()=>{database.close();database=null;refresh()};resolve()};
      req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Datenbank ist in einem anderen Tab geöffnet.'));
    });
  }
  function transact(access,operation){
    return new Promise((resolve,reject)=>{
      if(!database){reject(Error('Lokaler Videospeicher nicht verfügbar.'));return;}
      const tx=database.transaction('shots',access),req=operation(tx.objectStore('shots'));
      tx.oncomplete=()=>resolve(req?.result);tx.onabort=()=>reject(tx.error||req?.error||Error('Speichern abgebrochen.'));tx.onerror=()=>reject(tx.error||req?.error);
    });
  }
  async function loadRows(){
    if(!database)return;
    rows=(await transact('readonly',s=>s.getAll())).filter(model.validRow);
    refresh();
  }
  initDB().then(loadRows).catch(()=>setStatus('Lokaler Trainingsspeicher nicht verfügbar. Prüfe Browserspeicher oder privaten Modus.'));
  model.anchors.forEach((a,i)=>$('anchor').append(new Option((i+1)+' · '+a.text,i)));
  model.labels.forEach(s=>$('field').append(new Option(s==='0'?'0 · Fehlwurf':s,s)));
  $('enable').onchange=()=>{enabled=$('enable').checked;storeModel();refresh()};
  function resetPair(){zoomFocus=null;before=after=analysis=mark=null;$('field').value='';}
  function release(){
    video.pause();video.removeAttribute('src');video.load();
    if(url)URL.revokeObjectURL(url);
    url='';file=null;clip=null;points=[];fit=frame=resolution=null;mode='idle';resetPair();
    canvas.hidden=true;$('workspace').hidden=true;
  }
  async function fingerprint(f){
    // Identical files remain in one split even when renamed.
    const n=Math.min(262144,f.size);
    const a=await f.slice(0,n).arrayBuffer(),b=await f.slice(Math.max(0,f.size-n)).arrayBuffer();
    const meta=new TextEncoder().encode(String(f.size));
    const all=new Uint8Array(meta.length+a.byteLength+b.byteLength);
    all.set(meta);all.set(new Uint8Array(a),meta.length);all.set(new Uint8Array(b),meta.length+a.byteLength);
    const digest=await crypto.subtle.digest('SHA-256',all);
    return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  }
  $('file').onchange=async()=>{
    const chosen=$('file').files[0];if(!chosen)return;
    release();const token=++opening;
    setStatus('Video wird lokal geöffnet …');
    try{
      if(!chosen.size)throw Error('Datei ist leer.');
      const identity=await fingerprint(chosen);
      if(token!==opening)return;
      clip=identity;
      file=chosen;url=URL.createObjectURL(file);
      const old=rows.find(r=>r.clip===clip);
      $('role').value=old?.role||'train';
      $('workspace').hidden=false;
      video.src=url;video.load();refresh();
      setStatus('Video geladen. Pausiere bei einer klar sichtbaren Scheibe und starte die Kalibrierung.');
    }catch(e){if(token===opening){release();setStatus(e.message||'Video konnte nicht geöffnet werden.');refresh();}}
  };
  video.addEventListener('loadeddata',refresh);
  for(const event of ['timeupdate','seeked','seeking','pause','play','loadedmetadata'])video.addEventListener(event,refresh);
  video.addEventListener('error',()=>{if(url)setStatus('Video konnte nicht decodiert werden. Verwende MP4 mit unterstütztem Codec, z. B. H.264.');refresh()});
  $('role').onchange=()=>{
    if(rows.some(r=>r.clip===clip&&r.role!==$('role').value)){
      $('role').value=rows.find(r=>r.clip===clip).role;
      setStatus('Ein Video bleibt vollständig in seiner ursprünglichen Gruppe.');
    }
  };
  for(const btn of panel.querySelectorAll('[data-vl-seek]')){
    btn.onclick=()=>{
      if(!Number.isFinite(video.duration)||busy)return;
      video.pause();video.currentTime=Math.max(0,Math.min(video.duration-.001,video.currentTime+Number(btn.dataset.vlSeek)));
    };
  }
  function grab(){
    if(video.seeking||video.readyState<2||!video.videoWidth)throw Error('Warte, bis das Videobild geladen ist.');
    video.pause();
    const ratio=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
    const w=Math.round(video.videoWidth*ratio),h=Math.round(video.videoHeight*ratio);
    if(!resolution||resolution[0]!==w||resolution[1]!==h){
      if(fit)throw Error('Bildformat geändert. Kalibriere erneut.');
      resolution=[w,h];
    }
    const temp=document.createElement('canvas');temp.width=w;temp.height=h;
    const c=temp.getContext('2d',{willReadFrequently:true});c.drawImage(video,0,0,w,h);
    return {image:c.getImageData(0,0,w,h),time:video.currentTime,w,h};
  }
  function dot(point,color,name){
    if(!point||!point.every(Number.isFinite))return;
    const r=Math.max(4,canvas.width/160);
    pen.strokeStyle=color;pen.lineWidth=Math.max(1.5,r/3);
    pen.beginPath();pen.arc(point[0],point[1],r,0,Math.PI*2);pen.stroke();
    pen.beginPath();pen.moveTo(point[0]-r*1.6,point[1]);pen.lineTo(point[0]+r*1.6,point[1]);pen.moveTo(point[0],point[1]-r*1.6);pen.lineTo(point[0],point[1]+r*1.6);pen.stroke();
    pen.fillStyle=color;pen.font='bold '+Math.max(14,canvas.width/65)+'px system-ui';pen.fillText(name,point[0]+r*1.6,point[1]-r);
  }
  function renderZoom(){
    const pos=zoomFocus?.pixel;
    $('zoom-wrap').hidden=!pos;
    if(!pos||!frame)return;
    const r=24;
    zp.imageSmoothingEnabled=false;
    zp.fillStyle='#080b09';zp.fillRect(0,0,180,180);
    const temp=document.createElement('canvas');temp.width=frame.w;temp.height=frame.h;
    temp.getContext('2d').putImageData(frame.image,0,0);
    zp.drawImage(temp,pos[0]-r,pos[1]-r,r*2,r*2,0,0,180,180);
    zp.strokeStyle='#b5f34a';zp.lineWidth=1.5;zp.beginPath();zp.moveTo(75,90);zp.lineTo(105,90);zp.moveTo(90,75);zp.lineTo(90,105);zp.stroke();
  }
  function draw(){
    if(!frame)return;
    canvas.hidden=false;canvas.width=frame.w;canvas.height=frame.h;
    pen.putImageData(frame.image,0,0);
    if(mode==='calibrate')points.forEach((p,i)=>dot(p,i===Number($('anchor').value)?'#ffcd65':'#b5f34a',String(i+1)));
    if(mode==='annotate'){
      if(analysis?.basePoint&&fit)dot(fit.project(...analysis.basePoint),'#ffcd65','Erkannt');
      if(mark)dot(mark.pixel,'#b5f34a','Echt');
    }
    renderZoom();
  }
  $('calibrate').onclick=()=>{
    try{
      fit=null;resetPair();frame=grab();points=Array(9).fill(null);$('anchor').value='0';mode='calibrate';
      draw();setStatus('Tippe nacheinander auf die neun angegebenen Drahtkreuzungen.');refresh();
    }catch(e){setStatus(e.message)}
  };
  $('anchor').onchange=()=>{
    const index=Number($('anchor').value);zoomFocus=points[index]?{index,pixel:points[index]}:null;
    draw();refresh();
  };
  $('cal-reset').onclick=()=>{zoomFocus=null;points.fill(null);$('anchor').value='0';draw();refresh()};
  $('cal-save').onclick=()=>{
    try{
      fit=model.calibration(points,frame.w,frame.h);mode='ready';resetPair();
      setStatus('Kalibrierung gültig · Ø '+fit.rms.toFixed(1)+' mm Abweichung.');canvas.hidden=true;refresh();
    }catch(e){setStatus(e.message)}
  };
  canvas.addEventListener('pointerup',e=>{
    if(busy||!frame||!['calibrate','annotate'].includes(mode))return;
    const rect=canvas.getBoundingClientRect();
    const pixel=[Math.max(0,Math.min(frame.w-1,(e.clientX-rect.left)*frame.w/rect.width)),Math.max(0,Math.min(frame.h-1,(e.clientY-rect.top)*frame.h/rect.height))];
    if(mode==='calibrate'){
      const index=Number($('anchor').value);points[index]=pixel;zoomFocus={index,pixel};
      const next=points.indexOf(null);if(next>=0)$('anchor').value=String(next);
    }else{
      const actual=fit.map(...pixel);
      if(!actual.every(Number.isFinite)||Math.hypot(...actual)>195){setStatus('Markiere den Einschlagpunkt auf oder direkt an der Scheibe.');return;}
      mark={pixel,actual};zoomFocus={pixel};$('field').value=model.label(actual);
      setStatus('Tatsächliches Feld prüfen und bestätigen. Korrektur im Auswahlfeld möglich.');
    }
    draw();refresh();
  });
  zoom.addEventListener('pointerup',e=>{
    if(!zoomFocus||busy||!frame||!['calibrate','annotate'].includes(mode))return;
    const rect=zoom.getBoundingClientRect(),at=zoomFocus.pixel;
    const pixel=[Math.max(0,Math.min(frame.w-1,at[0]+((e.clientX-rect.left)/rect.width-.5)*48)),
      Math.max(0,Math.min(frame.h-1,at[1]+((e.clientY-rect.top)/rect.height-.5)*48))];
    if(mode==='calibrate'){points[zoomFocus.index]=pixel;zoomFocus={index:zoomFocus.index,pixel}}
    else{
      const actual=fit.map(...pixel);
      if(!actual.every(Number.isFinite)||Math.hypot(...actual)>195)return;
      mark={pixel,actual};zoomFocus={pixel};$('field').value=model.label(actual);
    }
    draw();refresh();
  });
  $('before').onclick=()=>{
    try{resetPair();before=grab();frame=before;mode='ready';canvas.hidden=true;setStatus('Vorherbild gespeichert. Gehe bis kurz nach dem nächsten einzelnen Treffer.');refresh()}
    catch(e){setStatus(e.message)}
  };
  $('after').onclick=()=>{
    try{
      after=grab();if(after.time<=before.time+.03)throw Error('Wähle ein späteres Videobild.');
      frame=after;mark=null;zoomFocus=null;$('field').value='';
      analysis=model.analyse(before.image.data,after.image.data,after.w,after.h,fit,$('direction').value.split(',').map(Number));
      mode='annotate';draw();setStatus(analysis.reason+' Tippe auf die tatsächliche Spitze.');refresh();
    }catch(e){setStatus(e.message);after=analysis=mark=null;mode='ready';refresh()}
  };
  $('field').onchange=refresh;
  function nextPair(){
    before=after;zoomFocus=null;after=analysis=mark=null;mode='ready';canvas.hidden=true;$('field').value='';
  }
  $('skip').onclick=()=>{nextPair();setStatus('Beispiel übersprungen. Das letzte Bild ist das neue Vorherbild.');refresh()};
  $('save').onclick=async()=>{
    if(busy||!mark||!after||!before||!analysis||!fit||!clip)return;
    const chosen=$('field').value;
    if(!model.labels.includes(chosen))return;
    if(chosen!==model.label(mark.actual)&&Darts.wireDistance(...mark.actual)>5){setStatus('Ausgewähltes Feld und markierter Punkt passen nicht zusammen. Prüfe die Markierung.');return;}
    const same=rows.filter(r=>r.clip===clip);
    if(rows.length>=maxRows){setStatus('Datensatz voll. Exportiere Beispiele oder entferne ein Video.');return;}
    if(same.some(r=>r.role!==$('role').value)){setStatus('Ein Video muss in seiner ursprünglichen Gruppe bleiben.');return;}
    if(same.some(r=>Math.abs(r.afterTime-after.time)<.35||
      Math.min(r.afterTime,after.time)-Math.max(r.beforeTime,before.time)>.04)){
      setStatus('Dieser Treffer wurde bereits erfasst oder die Bildpaare überschneiden sich.');return;
    }
    const row={id:clip+':'+Math.round(after.time*1000),clip,role:$('role').value,file:file.name,
      beforeTime:before.time,afterTime:after.time,w:after.w,h:after.h,anchors:points.map(p=>p.slice()),pose:model.pose(points,after.w,after.h),
      target:mark.actual,tip:mark.pixel,field:chosen,candidates:analysis.candidates};
    if(!model.validRow(row)){setStatus('Beispiel enthält ungültige Daten.');return;}
    busy=true;refresh();
    try{
      invalidate();
      await transact('readwrite',s=>s.add(row));
      await loadRows();nextPair();setStatus('Treffer gespeichert. Letztes Nachherbild ist jetzt das Vorherbild für den nächsten Dart.');
    }catch(e){setStatus('Speichern fehlgeschlagen: '+(e.message||'Speicher prüfen.'))}
    finally{busy=false;refresh()}
  };
  $('train').onclick=async()=>{
    if(busy||!database)return;
    busy=true;invalidate();refresh();setStatus('Modell lernt und wird an separaten Prüfclips ausgewertet …');
    const token=revision;
    try{
      await loadRows();
      worker=new Worker('video-train-worker.js?v=21.0');
      worker.onmessage=({data})=>{
        if(token!==revision)return;
        worker.terminate();worker=null;busy=false;
        if(data.error){setStatus('Auswertung fehlgeschlagen: '+data.error);refresh();return;}
        result=data.result;enabled=false;storeModel();refresh();
        setStatus(result.ready?'Auswertung fertig. Prüfe die Ergebnisse je Kamera.':'Noch nicht genug geeignete Lernbeispiele. Sammle weitere Treffer.');
      };
      worker.onerror=()=>{if(token!==revision)return;worker?.terminate();worker=null;busy=false;setStatus('Trainingsmodul konnte nicht gestartet werden. Prüfe die hochgeladenen Dateien.');refresh()};
      worker.postMessage(rows);
    }catch(e){busy=false;worker?.terminate();worker=null;setStatus('Training fehlgeschlagen: '+e.message);refresh()}
  };
  $('export').onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify({format:'crazyfrog-video-training-v1',examples:rows,result},null,1)],{type:'application/json'}));
    a.download='CRAZYFROG-Video-Training.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  async function remove(all){
    if(busy||!confirm(all?'Alle Video-Beispiele und das Videomodell löschen?':'Alle Beispiele des aktuellen Videos löschen?'))return;
    busy=true;refresh();
    try{
      invalidate();
      const ids=rows.filter(r=>all||r.clip===clip).map(r=>r.id);
      await transact('readwrite',s=>{if(all)s.clear();else ids.forEach(id=>s.delete(id))});
      await loadRows();setStatus('Video-Beispiele gelöscht. Bestehende Spiel- und Kameradaten bleiben erhalten.');
    }catch(e){setStatus('Löschen fehlgeschlagen: '+e.message)}
    finally{busy=false;refresh()}
  }
  $('delete').onclick=()=>remove(true);
  $('remove').onclick=()=>remove(false);
  panel.addEventListener('toggle',()=>{if(!panel.open)video.pause()});
  new MutationObserver(()=>{if(document.body.dataset.view!=='training')video.pause()}).observe(document.body,{attributes:true,attributeFilter:['data-view']});
  window.addEventListener('pagehide',e=>{if(!e.persisted){if(url)URL.revokeObjectURL(url);worker?.terminate()}});
  refresh();
})();
