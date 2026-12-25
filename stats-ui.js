'use strict';
if(!readOnly){
  const data=CrazyStatsData;
  const content=byId('stat-content');
  const controls=Object.fromEntries(['player','mode','range','session','legs','target','dart'].map(key=>[key,byId('stat-'+key)]));
  const options=data.targets.map(value=>[value,data.fieldName(value)]);
  const date=new Intl.DateTimeFormat('de-DE',{dateStyle:'medium'});
  let tab='overview',boardMode='density',scale=1,compare=30,pendingSession=null;
  function replaceOptions(select,items,preferred=select.value){
    select.replaceChildren(...items.map(([value,label])=>new Option(label,value)));
    if(items.some(([value])=>value===preferred))select.value=preferred;
  }
  replaceOptions(controls.target,[['','Alle Ziele'],...options]);
  replaceOptions(byId('shot-target'),[['','Kein Ziel dokumentiert'],...options]);
  replaceOptions(byId('training-target'),options,'T20');
  function button(label,callback,css){
    const el=make('button',label,css);
    el.type='button';el.onclick=callback;
    return el;
  }
  function panel(title){
    const el=make('section',undefined,'panel');
    el.append(make('h2',title));
    return el;
  }
  const muted=text=>make('p',text,'empty-state');
  const fixed=value=>value===null||value===undefined?'–':value.toLocaleString('de-DE',{maximumFractionDigits:2});
  const percent=value=>value===null?'–':fixed(value*100)+' %';
  const dateText=value=>value?date.format(value):'Datum unbekannt';
  function sessionTitle(item){
    return (DartGame.practiceNames[item.mode]||(item.mode==='football'?'Fußball-Darts':item.mode==='segment'?'Segmenttraining':item.start||'X01'))+' · '+item.names.join(' / ')+' · '+dateText(item.date)+(item.active?' · laufend':'');
  }
  function metric(label,value){
    const el=make('div',undefined,'metric');
    el.append(make('small',label),make('strong',value,'metric-value'));
    return el;
  }
  function metrics(...cells){
    const area=make('div',undefined,'metrics stat-metrics');
    area.append(...cells.map(cell=>metric(...cell)));
    return area;
  }
  function table(columns,rows){
    const wrapper=make('div',undefined,'table-wrap');
    const t=make('table'),h=make('thead'),b=make('tbody'),line=make('tr');
    columns.forEach(label=>{const cell=make('th',label);cell.scope='col';line.append(cell);});
    h.append(line);
    for(const row of rows){
      const tr=make('tr');
      row.forEach((value,i)=>{
        const cell=make(i===0?'th':'td',value);
        if(i===0)cell.scope='row';
        tr.append(cell);
      });
      b.append(tr);
    }
    t.append(h,b);wrapper.append(t);return wrapper;
  }
  function cutoff(days){
    const start=new Date();
    start.setHours(0,0,0,0);
    start.setDate(start.getDate()-days+1);
    return start;
  }
  function filter(omitDate=false){
    return {player:controls.player.value,mode:controls.mode.value,session:controls.session.value,
      since:!omitDate&&controls.range.value?cutoff(Number(controls.range.value)):null,legs:Number(controls.legs.value)};
  }
  function go(target){tab=target;draw();}
  function openTarget(target){
    controls.target.value=target;
    go('board');
  }
  function openSession(item){
    controls.session.value=item.id;
    go('history');
  }
  function overview(partitions){
    const score=data.summarize(partitions.parts,partitions.legacy,controls.player.value);
    const total=partitions.visits.reduce((sum,visit)=>sum+visit.hits.length,0);
    const halfRows=partitions.visits.filter(row=>row.mode==='halfit');
    const onlyHalf=controls.mode.value==='halfit';
    function halfStats(){
      const completed=halfRows.filter(row=>row.completed);
      const hits=halfRows.flatMap(row=>row.hits);
      const good=hits.filter(hit=>hit.credit>0).length;
      const card=panel('Half It');
      card.append(metrics(['Würfe',hits.length],['Zieltreffer',good],['Trefferquote',percent(hits.length?good/hits.length:null)],
        ['Runden',completed.length],['Halbierungen',completed.filter(row=>row.halved).length]));
      card.append(table(['Ziel','Treffer','Darts','Halbierungen'],DartGame.halfItTargets.map(target=>{
        const rounds=halfRows.filter(row=>row.target===target),darts=rounds.flatMap(row=>row.hits);
        return [DartGame.halfItTargetLabel(target),darts.filter(hit=>hit.credit>0).length,darts.length,rounds.filter(row=>row.halved).length];
      })));
      content.append(card);
    }
    if(onlyHalf){halfStats();return;}
    content.append(metrics(['Darts',total+score.archivedDarts],['3-Dart-Average · X01',fixed(score.average)],['First 9 · X01',fixed(score.firstNine)],
      ['Checkouts · X01',percent(score.checkout)],['Bestes Leg · Darts',score.bestLeg??'–'],['Höchster Checkout',score.bestOut||'–']));
    if(halfRows.length)halfStats();
    const aimed=partitions.visits.flatMap(v=>v.hits).filter(h=>h.target);
    const doubles=aimed.filter(h=>data.doubles.includes(h.target));
    const groups=data.targets.map(target=>({target,...data.accuracy(aimed,target)}))
      .filter(group=>group.attempts>=6).sort((a,b)=>a.rate-b.rate||b.attempts-a.attempts);
    const coach=panel('Dein Training');
    const weak=groups[0];
    if(doubles.length)coach.append(muted('Doppelquote mit dokumentiertem Ziel · '+percent(doubles.filter(h=>h.label===h.target).length/doubles.length)+' aus '+doubles.length+' Darts'));
    if(weak&&controls.player.value){
      coach.append(make('p',data.fieldName(weak.target)+' · '+weak.success+' von '+weak.attempts+' getroffen. Spiele fünf Aufnahmen auf dieses Ziel.'));
      coach.append(button('15 Darts üben',()=>Scoreboard.repeatPractice({...defaultConfig,mode:'segment',
        names:[controls.player.value||config.names[0]],target:weak.target,limit:15}),'primary'));
    }else if(!controls.player.value)coach.append(muted('Wähle einen Spieler für persönliche Trainingsvorschläge.'));
    else coach.append(muted('Für eine Empfehlung mindestens sechs Würfe auf dasselbe Ziel im Segmenttraining erfassen.'));
    content.append(coach);
    const ranges=panel('Hohe Aufnahmen · X01');
    ranges.append(muted('Die Schwellen überschneiden sich. Eine 180 zählt auch zu 170+, 140+, 100+ und 60+.'),
      metrics(...Object.entries(score.breaks).map(([threshold,count])=>[threshold==='180'?'180 genau':threshold+' und mehr',count])));
    if(partitions.legacy.length)ranges.append(muted('Bestes Leg und 170+ können nur aus gespeicherten Aufnahmen ermittelt werden.'));
    content.append(ranges);
    const training=partitions.visits.filter(visit=>visit.mode==='segment').flatMap(visit=>visit.hits);
    if(training.length){
      const target=panel('Segmenttraining');
      target.append(table(['Ziel','Versuche','Treffer','Quote','Gruppierung'],[...new Set(training.map(hit=>hit.target).filter(Boolean))].map(value=>{
        const a=data.accuracy(training,value);return [data.fieldName(value),a.attempts,a.success,percent(a.rate),a.grouping===null?'–':fixed(a.grouping)+' mm'];
      })));
      content.append(target);
    }
    if(!total)content.append(muted('Für diese Filterkombination sind keine einzelnen Würfe verfügbar.'));
  }
  function drawBoard(hits,target,view){
    const counts=new Map();
    for(const hit of hits)counts.set(hit.field,(counts.get(hit.field)||0)+1);
    const measured=hits.filter(hit=>hit.position);
    const board=make('canvas',undefined,'stats-dartboard');
    board.width=960;board.height=960;
    board.setAttribute('role','img');
    board.setAttribute('aria-label','Interaktive Dartscheibe. Segmentdetails stehen auch in der Tabelle.');
    const ctx=board.getContext('2d');
    const info=make('p','Tippe auf ein Feld oder einen Wurfpunkt.','muted');
    const a=target?data.accuracy(hits,target):null;
    const maximum=Math.max(1,...counts.values());
    let offset=[0,0],drag=null;
    const dimensions=()=>({factor:2.44*(view==='live'?1:scale),origin:[480+offset[0],480+offset[1]]});
    function plot(){
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,960,960);
      const {factor,origin}=dimensions();
      ctx.translate(...origin);ctx.scale(factor,factor);
      ctx.beginPath();ctx.arc(0,0,190,0,Math.PI*2);ctx.fillStyle='#060907';ctx.fill();
      function sector(inner,outer,angle,end,key,base){
        ctx.beginPath();ctx.arc(0,0,outer,angle,end);
        if(inner)ctx.arc(0,0,inner,end,angle,true);else ctx.lineTo(0,0);
        ctx.closePath();
        ctx.fillStyle=base;ctx.fill();
        const count=counts.get(key)||0;
        if(view==='segments'&&count){ctx.fillStyle='rgba(190,242,100,'+(.17+.71*count/maximum)+')';ctx.fill();}
        const unknown=/^[IO]/.test(key)?counts.get(key.slice(1)):0;
        if(view==='segments'&&unknown){ctx.fillStyle='rgba(139,92,246,'+(.16+.48*unknown/maximum)+')';ctx.fill();}
        ctx.lineWidth=.85;ctx.strokeStyle='#b9bda9';ctx.stroke();
      }
      sector(0,6.35,0,Math.PI*2,'Bull','#cf4144');
      sector(6.35,15.9,0,Math.PI*2,'25','#209e72');
      data.sectors.forEach((value,i)=>{
        const angle=(i-.5)*Math.PI/10-Math.PI/2,end=angle+Math.PI/10;
        const base=i%2?'#e6dfc6':'#151916';
        sector(15.9,99,angle,end,'I'+value,base);
        sector(99,107,angle,end,'T'+value,i%2?'#209e72':'#cf4144');
        sector(107,162,angle,end,'O'+value,base);
        sector(162,170,angle,end,'D'+value,i%2?'#209e72':'#cf4144');
        ctx.fillStyle='#f8fafc';ctx.font='bold 14px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(String(value),...data.ray(i*Math.PI/10,180));
      });
      if(view==='density'){
        // Smooth a board-space histogram so close hits contribute to the same peak.
        const layer=document.createElement('canvas');
        layer.width=layer.height=420;
        const lc=layer.getContext('2d'),img=lc.createImageData(420,420);
        const bins=new Map(),values=new Float32Array(420*420);
        for(const {position:[x,y]} of measured){
          const col=Math.round(x)+210,row=Math.round(y)+210;
          if(col<0||col>=420||row<0||row>=420)continue;
          const k=row*420+col;bins.set(k,(bins.get(k)||0)+1);
        }
        let peak=0;
        for(const [k,count] of bins){
          for(let j=-16;j<=16;j++)for(let i=-16;i<=16;i++){
            const r=i*i+j*j,idx=k+j*420+i;
            if(r>256||idx<0||idx>=values.length||k%420+i<0||k%420+i>=420)continue;
            values[idx]+=count*Math.exp(-r/90);
            peak=Math.max(peak,values[idx]);
          }
        }
        const palette=[[32,136,255],[25,213,149],[255,223,54],[255,67,54]];
        if(peak)values.forEach((v,i)=>{
          if(!v)return;
          const n=3*Math.sqrt(v/peak),lo=Math.min(2,Math.floor(n));
          for(let c=0;c<3;c++)img.data[4*i+c]=palette[lo][c]+(palette[lo+1][c]-palette[lo][c])*(n-lo);
          img.data[4*i+3]=Math.min(243,n*340);
        });
        lc.putImageData(img,0,0);ctx.drawImage(layer,-210.5,-210.5);
      }
      if(view==='live')hits.forEach((hit,i)=>{
        if(!hit.position)return;
        const [x,y]=hit.position;
        ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);
        ctx.fillStyle=['#b5f34a','#61daff','#ffbb45'][i];ctx.fill();
        ctx.strokeStyle='#080d09';ctx.lineWidth=1;ctx.stroke();
        ctx.fillStyle='#080d09';ctx.font='bold 9px sans-serif';ctx.fillText(i+1,x,y);
      });
      if(view==='points'){
        for(const hit of measured){
          ctx.beginPath();ctx.arc(...hit.position,2.2,0,Math.PI*2);
          ctx.fillStyle=hit.target&&hit.target!==hit.label?'#c7a8ff':'#bef264';ctx.fill();
          ctx.strokeStyle='#090d14';ctx.lineWidth=.75;ctx.stroke();
        }
      }
      if(a?.aim){
        const [x,y]=a.aim;
        ctx.strokeStyle='#ffffff';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(x-5,y);ctx.lineTo(x+5,y);
        ctx.moveTo(x,y-5);ctx.lineTo(x,y+5);ctx.stroke();
      }
      if(a?.mean){ctx.beginPath();ctx.arc(...a.mean,4,0,2*Math.PI);ctx.strokeStyle='#bf9dff';ctx.lineWidth=1.8;ctx.stroke();}
    }
    function imagePoint(event){
      const rect=board.getBoundingClientRect();
      return [(event.clientX-rect.left)*960/rect.width,(event.clientY-rect.top)*960/rect.height];
    }
    board.addEventListener('pointerdown',event=>{
      drag={id:event.pointerId,at:imagePoint(event),offset:[...offset],moved:false};
      board.setPointerCapture(event.pointerId);
    });
    board.addEventListener('pointermove',event=>{
      if(!drag||drag.id!==event.pointerId||scale<=1)return;
      const at=imagePoint(event);
      if(Math.hypot(at[0]-drag.at[0],at[1]-drag.at[1])<7 && !drag.moved)return;
      drag.moved=true;
      const bound=(scale-1)*420;
      offset=at.map((value,i)=>Math.max(-bound,Math.min(bound,drag.offset[i]+value-drag.at[i])));
      plot();
    });
    board.addEventListener('pointerup',event=>{
      if(!drag||drag.id!==event.pointerId)return;
      const moved=drag.moved;
      drag=null;
      if(moved)return;
      const {factor,origin}=dimensions();
      const p=imagePoint(event).map((value,i)=>(value-origin[i])/factor);
      if(view==='points'){
        let pick=null,nearest=10/Math.sqrt(scale);
        for(const hit of measured){
          const d=Math.hypot(hit.position[0]-p[0],hit.position[1]-p[1]);
          if(d<nearest){nearest=d;pick=hit;}
        }
        info.replaceChildren();
        if(pick){
          info.append(document.createTextNode(data.fieldName(pick.field)+' · '+pick.points+' Punkte · Dart '+pick.dart+' · Aufnahme '+pick.visit+' '));
          if(allSessions.some(item=>item.id===pick.sessionId))info.append(button('Partie öffnen',()=>openSession(allSessions.find(item=>item.id===pick.sessionId)),'secondary'));
        }else info.textContent='Kein gespeicherter Wurf an dieser Stelle.';
        return;
      }
      const label=data.fieldAt(...p),count=counts.get(label)||0,other=counts.get(label.replace(/^[IO]/,''))||0;
      info.textContent=data.fieldName(label)+' · '+count+' von '+hits.length+' · '+(hits.length?percent(count/hits.length):'–')+
        (/^[IO]/.test(label)&&other?' · '+other+' weitere Single-Treffer ohne Ringzuordnung':'');
    });
    board.addEventListener('pointercancel',()=>{drag=null;});
    const area=make('div',undefined,'board-stage');
    const tools=make('label','Zoom ', 'inline-label');
    const zoom=make('input');
    zoom.type='range';zoom.min='1';zoom.max='3.2';zoom.step='.1';zoom.value=scale;
    zoom.setAttribute('aria-label','Dartscheibe vergrößern');
    zoom.oninput=()=>{scale=Number(zoom.value);offset=[0,0];plot();};
    tools.append(zoom);
    area.append(tools,board,info);
    if(a?.aim || a?.mean)area.append(muted('Weißes Kreuz · Zielmittelpunkt. Violetter Kreis · Treffermittelpunkt.'));
    if(view!=='segments'&&!measured.length)area.append(muted('Für diese Auswahl sind keine gemessenen Positionen gespeichert.'));
    if(view==='segments'&&[...counts.keys()].some(key=>/^\d+$/.test(key)&&key!=='25'))area.append(muted('Violett zeigt Singles mit unbekanntem Ring. Die Treffer werden in der Tabelle einmal gezählt.'));
    plot();
    return {area,counts,measured:measured.length};
  }
  function boardView(hits,target){
    const card=panel('Trefferbild');
    const toggle=make('div',undefined,'actions stat-map-buttons');
    for(const [id,title] of [['density','Heatmap'],['points','Trefferpunkte'],['segments','Segmente'],['aim','Zielgenauigkeit']]){
      const el=button(title,()=>{if(id==='aim')return go('accuracy');boardMode=id;draw();});
      el.setAttribute('aria-pressed',String(boardMode===id));toggle.append(el);
    }
    const {area,counts,measured}=drawBoard(hits,target,boardMode);
    card.classList.add('map');card.append(toggle,muted(hits.length+' Würfe · '+measured+' mit Position · '+(counts.get('OUT')||0)+' gemessen außerhalb · '+(counts.get('0')||0)+' Fehlwürfe ohne genaue Lage'),area);
    if(boardMode==='density')area.append(make('small','Wenig                    Häufig','legend'));
    const detected=hits.filter(hit=>hit.detection?.origin==='camera');
    if(detected.length){
      const count=decision=>detected.filter(hit=>hit.detection.decision===decision).length;
      card.append(muted('Kamerawürfe · '+count('automatic')+' automatisch · '+count('confirmed')+' bestätigt · '+count('corrected')+' korrigiert'));
    }
    if(hits.length)card.append(table(['Feld','Treffer','Anteil'],[...counts].sort((a,b)=>b[1]-a[1]).map(([field,count])=>[data.fieldName(field),count,percent(count/hits.length)])));
    content.append(card);
    if(target)content.append(accuracyCard(hits,target));
  }
  function accuracyCard(hits,target){
    const a=data.accuracy(hits,target);
    const card=panel('Ziel '+data.fieldName(target));
    card.append(metrics(['Exakte Treffer',a.success+' von '+a.attempts],['Trefferquote',percent(a.rate)],['Würfe mit Position',a.sample],
      ['Abstand vom Ziel',a.distance===null?'–':fixed(a.distance)+' mm'],['Gruppierung',a.grouping===null?'–':fixed(a.grouping)+' mm']));
    if(a.deviation){
      const [x,y]=a.deviation;
      card.append(muted('Mittlere Abweichung aus Spielersicht: '+fixed(Math.abs(x))+' mm '+(x<0?'links':'rechts')+' und '+fixed(Math.abs(y))+' mm '+(y<0?'oben':'unten')+'.'));
    }
    if(!a.aim)card.append(muted('Dieses Ziel hat keinen eindeutigen Mittelpunkt. Die Gruppierung nutzt den Mittelpunkt der gemessenen Würfe.'));
    if(a.sample<5)card.append(muted(a.sample?'Kleine Stichprobe. Millimeterwerte können stark schwanken.':'Für Millimeterwerte werden kalibrierte Positionen benötigt.'));
    if(a.misses.length)card.append(table(['Häufigste Fehlfelder','Würfe'],a.misses.map(([key,n])=>[data.fieldName(key),n])));
    else if(!a.attempts)card.append(muted('Für dieses Ziel sind keine Versuche dokumentiert. Im Match kannst du ein Ziel angeben. Im Segmenttraining setzt es die Übung.'));
    return card;
  }
  function accuracyView(hits,target){
    if(target){
      const deck=make('div',undefined,'stat-split');
      const map=panel('Ziel- und Treffermittelpunkt');
      map.append(drawBoard(hits,target,'points').area);
      deck.append(map,accuracyCard(hits,target));content.append(deck);
      return;
    }
    const card=panel('Dokumentierte Ziele');
    const labels=[...new Set(hits.flatMap(hit=>hit.target?[hit.target]:[]))];
    if(!labels.length)card.append(muted('Es gibt noch keine Würfe mit dokumentiertem Ziel.'));
    else for(const label of labels){
      const a=data.accuracy(hits,label);
      card.append(button(data.fieldName(label)+' · '+a.success+' von '+a.attempts+' · '+percent(a.rate),()=>{
        controls.target.value=label;draw();
      },'secondary stat-row'));
    }
    content.append(card);
  }
  function chart(points,label,key,format,labelAt=point=>dateText(new Date(point.date))){
    const card=panel(label);
    const series=points.map(point=>key(point));
    const valid=series.filter(value=>value!==null);
    if(!valid.length){card.append(muted('Keine datierten Werte für diese Auswahl.'));return card;}
    const canvas=make('canvas',undefined,'chart');
    canvas.width=680;canvas.height=170;canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label',label+': '+points.map((point,i)=>labelAt(point)+' '+format(series[i])).join(', '));
    const ctx=canvas.getContext('2d');
    const max=format===percent?1:Math.max(1,...valid);
    const left=64,right=666,bottom=142;
    const timeSpan=(points.at(-1).date??0)-(points[0].date??0);
    ctx.font='14px system-ui';ctx.textAlign='right';ctx.textBaseline='middle';
    for(const share of [0,.5,1]){
      const y=bottom-share*112;
      ctx.strokeStyle='#354056';ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();
      ctx.fillStyle='#a0aec0';ctx.fillText(format(share*max),left-8,y);
    }
    ctx.strokeStyle='#bef264';ctx.lineWidth=2;ctx.beginPath();
    let open=false;
    const positions=[];
    series.forEach((value,i)=>{
      if(value===null){open=false;return;}
      const share=timeSpan?(points[i].date-points[0].date)/timeSpan:i/Math.max(1,series.length-1);
      const x=series.length===1?(left+right)/2:left+(right-left)*share;
      const y=bottom-value*112/max;
      if(open)ctx.lineTo(x,y);else ctx.moveTo(x,y);
      positions.push([x,y]);open=true;
    });
    ctx.stroke();ctx.fillStyle='#bef264';
    positions.forEach(([x,y])=>{ctx.beginPath();ctx.arc(x,y,4,0,2*Math.PI);ctx.fill();});
    card.append(canvas,muted(labelAt(points[0])+' bis '+labelAt(points.at(-1))+' · letzter Wert '+format(valid.at(-1))));
    return card;
  }
  function timeUnit(days){return days&&days<=14?'day':days&&days<=90?'week':'month';}
  function checkoutView(selection,hits){
    const grid=make('div',undefined,'doubles-grid');
    const card=panel('Dokumentierte Doppelversuche');
    for(const label of data.doubles){
      const a=data.accuracy(hits,label), el=button(label+' · '+a.success+'/'+a.attempts+' · '+percent(a.rate),()=>openTarget(label),'secondary');
      grid.append(el);
    }
    card.append(muted('Gezählt werden Darts mit ausdrücklich dokumentiertem Ziel. Ein Treffer auf dem Doppelring allein ist kein Doppelversuch.'),grid);
    const finish=panel('Beste Finishes');
    const result=data.summarize(selection.parts,selection.legacy,controls.player.value);
    finish.append(metrics(['Checkout-Quote · pro Aufnahme',percent(result.checkout)],['Gewertete Finish-Aufnahmen',result.finishes+' von '+result.chances]));
    const definition=make('details');
    definition.append(make('summary','Woraus berechnet sich die Checkout-Quote?'),
      muted('Gewonnene Finish-Aufnahmen geteilt durch Aufnahmen, die laut Spielregeln mit bis zu drei Darts gecheckt werden konnten. Das ist eine Aufnahmenquote. Die Doppelübersicht zählt dagegen einzelne Darts mit dokumentiertem Ziel.'));
    finish.append(definition);
    if(result.finishing.length)finish.append(table(['Restscore','Datum','Darts in Aufnahme','Geworfene Aufnahme'],
      result.finishing.slice(0,25).map(row=>[row.checkout,dateText(row.date),row.hits.length,row.hits.map(hit=>hit.label).join(', ')])));
    else finish.append(muted('Für diese Auswahl sind noch keine Finishes gespeichert.'));
    const trend=data.trends(selection.parts,timeUnit(Number(controls.range.value)),'','',selection.legacy,controls.player.value);
    content.append(card,finish,chart(trend,'Checkout-Quote pro Aufnahme',point=>point.checkout,percent));
  }
  function sessionDetails(item,visits){
    const card=panel(sessionTitle(item));
    if(item.legacy){
      card.append(muted('Aus dieser älteren Partie ist nur die Zusammenfassung gespeichert. Würfe und Legs wurden damals nicht archiviert.'));
      if(item.stats?.length)card.append(table(['Spieler','Average','Darts','Höchstes Checkout'],
        item.stats.map((stat,i)=>[item.names[i],fixed(stat.average),stat.darts??'–',stat.bestOut||'–'])));
      return card;
    }
    const rows=visits||[];
    if(!rows.length){card.append(muted('Es sind keine Aufnahmen für diese Auswahl gespeichert.'));return card;}
    if(item.mode==='halfit'){
      const names=[...new Set(rows.map(row=>row.playerName))];
      card.append(table(['Spieler','Erreichter Stand','Halbierungen','Darts'],names.map(name=>{
        const rounds=rows.filter(row=>row.playerName===name);
        return [name,rounds.at(-1)?.ending??40,rounds.filter(row=>row.halved).length,rounds.reduce((n,row)=>n+row.hits.length,0)];
      })));
      if(item.match.winner!==null)card.append(muted(DartGame.winnerLabel(item.match)));
      card.append(table(['Runde','Ziel','Spieler','Darts','Wertung','Punktestand'],rows.map(row=>[
        row.round+1,DartGame.halfItTargetLabel(row.target),row.playerName,row.hits.map(hit=>hit.label).join(', '),
        row.halved?'Halbiert (−'+row.penalty+')':'+'+row.points,row.start+' → '+row.ending])));
      card.append(button('Erneut spielen',()=>Scoreboard.repeatPractice(item.config),'secondary'));
      return card;
    }
    if(DartGame.practiceNames[item.mode]){
      card.append(table(['Aufnahme','Spieler','Darts','Wertung'],rows.map(row=>[row.index,row.playerName,row.hits.map(hit=>hit.label).join(', '),row.points])));
      card.append(button('Erneut spielen',()=>Scoreboard.repeatPractice(item.config),'secondary'));
      return card;
    }
    if(item.mode==='football'){
      const names=[...new Set(rows.map(row=>row.playerName))];
      card.append(table(['Spieler','Tore','Balleroberungen'],names.map(name=>{
        const shots=rows.filter(row=>row.playerName===name).flatMap(row=>row.hits);
        return [name,shots.filter(shot=>shot.credit).length,shots.filter(shot=>shot.recovered).length];
      })));
      if(item.match.winner!==null)card.append(muted(item.names[item.match.winner]+' gewinnt · '+item.config.goals+' Tore zum Sieg'));
      card.append(table(['Aufnahme','Spieler','Darts','Tore'],rows.map(row=>[row.index,row.playerName,row.hits.map(shot=>shot.label+' · '+shot.event).join(', '),row.points])));
      if(item.match.winner!==null)card.append(button('Revanche',()=>window.Scoreboard.repeatPractice(item.config),'secondary'));
      return card;
    }
    if(item.mode==='segment'){
      const hits=data.chooseHits(rows,{dart:controls.dart.value});
      card.append(accuracyCard(hits,item.config.target),drawBoard(hits,item.config.target,'points').area);
      if(item.match.winner!==null)card.append(button('Erneut trainieren',()=>window.Scoreboard.repeatPractice(item.config),'secondary'));
      card.append(table(['Aufnahme','Ziel','Geworfene Darts','Zieltreffer'],rows.map(row=>[row.index,data.fieldName(item.config.target),row.hits.map(hit=>hit.label).join(', '),row.points])));
      return card;
    }
    const legIds=[...new Set(rows.map(row=>row.leg))];
    for(const leg of legIds){
      const part=make('details',undefined,'stat-leg');
      const visits=rows.filter(row=>row.leg===leg);
      part.append(make('summary','Leg '+(leg+1)+' · '+visits.length+' Aufnahmen'));
      part.append(table(['Aufnahme','Spieler','Darts','Wertung','Restscore'],visits.map(row=>[
        row.index,row.playerName,row.hits.map(hit=>hit.label).join(', '),row.bust?'Bust · 0':row.points,row.start+' → '+row.ending
      ])));
      card.append(part);
    }
    if(controls.session.value){
      const scores=make('div',undefined,'stat-split');
      for(const player of new Set(rows.map(row=>row.playerName))){
        const visits=rows.filter(row=>row.playerName===player);
        scores.append(chart(visits,'Restscore · '+player,row=>row.ending,fixed,row=>'Aufnahme '+row.index));
      }
      card.append(scores);
    }
    card.append(drawBoard(data.chooseHits(rows,{target:controls.target.value,dart:controls.dart.value}),controls.target.value,'points').area);
    return card;
  }
  function historyView(selection,target){
    if(tab==='trend'){
    const unit=timeUnit(Number(controls.range.value));
    const trends=data.trends(selection.parts,unit,target,controls.dart.value,selection.legacy,controls.player.value);
    const lines=make('div',undefined,'stat-split');
    lines.append(chart(trends,'3-Dart-Average',point=>point.average,fixed),chart(trends,'First 9',point=>point.firstNine,fixed),
      chart(trends,'Checkout-Quote pro Aufnahme',point=>point.checkout,percent),chart(trends,'Zieltrefferquote'+(target?' · '+data.fieldName(target):''),point=>point.aimRate,percent));
    content.append(lines);
    if(target){
      const comparison=panel('Zeiträume vergleichen · '+data.fieldName(target));
      const range=make('select');
      replaceOptions(range,[[7,'7 Tage'],[30,'30 Tage'],[90,'90 Tage']].map(([n,name])=>[String(n),name]),String(compare));
      range.setAttribute('aria-label','Länge der Vergleichszeiträume');
      range.onchange=()=>{compare=Number(range.value);draw();};
      const current=cutoff(compare), prior=cutoff(compare*2);
      const priorEnd=new Date(current);
      priorEnd.setDate(priorEnd.getDate()-1);
      const get=(since,until)=>data.accuracy(data.chooseHits(data.select(allSessions,{...filter(true),since,until}).visits,{dart:controls.dart.value}),target);
      const first=get(current), before=get(prior,current);
      comparison.append(range,table(['Zeitraum','Treffer','Versuche','Quote'],[
        ['Seit '+dateText(current),first.success,first.attempts,percent(first.rate)],
        [dateText(prior)+' bis '+dateText(priorEnd),before.success,before.attempts,percent(before.rate)]
      ]));
      content.append(comparison);
    }
    return;}
    const list=panel('Matches und Trainings');
    const matches=allSessions.filter(item=>selection.parts.some(part=>part.id===item.id)||selection.legacy.some(part=>part.id===item.id));
    if(!matches.length)list.append(muted('Keine Einträge für diese Auswahl gespeichert.'));
    for(const item of matches)list.append(button(sessionTitle(item),()=>openSession(item),'secondary stat-row'));
    content.append(list);
    const detail=matches.find(item=>item.id===controls.session.value);
    if(detail)content.append(sessionDetails(detail,selection.parts.find(part=>part.id===detail.id)?.visits));
  }
  let allSessions=[];
  function draw(){
    const selection=data.select(allSessions,filter()),target=controls.target.value;
    const total=selection.visits.reduce((sum,row)=>sum+row.hits.length,0);
    const records=selection.parts.filter(item=>item.visits.length).length;
    byId('stat-sample').textContent=total+' Würfe · '+selection.legs+' abgeschlossene Legs · '+records+' Partien mit Wurfdaten'+
      (selection.legacy.length?' · '+selection.legacy.length+' ältere Zusammenfassungen mit vorhandenen Kennzahlen':'');
    byId('stat-shot-controls').hidden=tab==='overview';
    byId('stat-target-label').hidden=tab==='checkout';
    for(const item of byId('stat-tabs').querySelectorAll('button')){
      item.setAttribute('aria-pressed',String(item.dataset.statTab===tab));
    }
    content.replaceChildren();
    const hits=data.chooseHits(selection.visits,{target:(tab==='board'||tab==='accuracy')?target:'',dart:controls.dart.value});
    if(tab==='overview'){overview(selection);const m=content.firstChild;boardView(hits,'');m.after(content.querySelector('.map'));}
    if(tab==='board')boardView(hits,target);
    if(tab==='accuracy')accuracyView(hits,target);
    if(tab==='checkout')checkoutView(selection,hits);
    if(tab==='history'||tab==='trend')historyView(selection,target);
  }
  for(const item of byId('stat-tabs').querySelectorAll('button'))item.onclick=()=>go(item.dataset.statTab);
  for(const control of Object.values(controls))control.onchange=()=>draw();
  window.CrazyStats={live:hits=>drawBoard(hits,'','live').area.querySelector('canvas'),focusSession(id){pendingSession=id;},render(records){
    allSessions=data.sessions(records,window.Scoreboard.game,window.Scoreboard.actions);
    replaceOptions(controls.player,[['','Alle Spieler'],...[...new Set([...window.Scoreboard.game.config.names,...allSessions.flatMap(item=>item.names)])].map(name=>[name,name])]);
    replaceOptions(controls.mode,[['','Alle Modi'],['x01-301','301'],['x01-501','501'],['x01-701','701'],['segment','Segmenttraining'],['football','Fußball-Darts'],...Object.entries(DartGame.practiceNames)]);
    replaceOptions(controls.session,[['','Alle Partien'],...allSessions.map(item=>[item.id,sessionTitle(item)])]);
    if(pendingSession&&allSessions.some(item=>item.id===pendingSession)){
      for(const control of Object.values(controls))control.value='';
      controls.session.value=pendingSession;tab='history';
    }
    pendingSession=null;
    draw();
  }};
}

