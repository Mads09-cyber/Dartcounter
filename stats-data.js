(function(root){
  const game=typeof module==='undefined'?root.DartGame:require('./game.js');
  const vision=typeof module==='undefined'?root.Darts:require('./vision.js');
  const sectors=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
  const doubles=Array.from({length:20},(_,i)=>'D'+(i+1)).concat('Bull');
  const targets=Array.from({length:20},(_,i)=>[String(i+1),'D'+(i+1),'T'+(i+1)]).flat().concat('25','Bull');
  function parseDate(value){return value&&Number.isFinite(Date.parse(value))?new Date(value):null;}
  function ray(angle,r){return [Math.sin(angle)*r,-Math.cos(angle)*r];}
  function center(label){
    if(label==='Bull')return [0,0];
    if(/^\d+$/.test(label))return null;
    const sector=sectors.indexOf(Number(label.replace(/^[DTOI]/,'')));
    const radii={D:166,T:103,I:57.45,O:134.5};
    return sector<0?null:ray(sector*Math.PI/10,radii[label[0]]);
  }
  function fieldName(label){
    if(!label||label==='0')return 'Fehlwurf';
    if(label==='OUT')return 'Außerhalb';
    if(label==='Bull'||label==='25')return label;
    if(/^I/.test(label))return 'Inneres Single '+label.slice(1);
    if(/^O/.test(label))return 'Äußeres Single '+label.slice(1);
    return /^\d+$/.test(label)?'Single '+label:label;
  }
  function fieldAt(x,y){
    const r=Math.hypot(x,y);
    const [value,label]=vision.score(x,y);
    if(!value)return 'OUT';
    if(value===25 && label==='Outer Bull')return '25';
    return /^\d+$/.test(label)?(r<99?'I':'O')+label:label;
  }
  function hitField(label,position){
    if(!position)return label;
    const field=fieldAt(...position);
    if(field==='OUT')return label==='0'?'OUT':label;
    return field.replace(/^[IO]/,'')===label?field:label;
  }
  function finishSequence(gameState){return [...gameState.rows,...(gameState.live?[gameState.live]:[])];}
  function session(record){
    if(!record.config||!Array.isArray(record.actions))return {...record,legacy:true,mode:record.mode||'x01',date:parseDate(record.savedAt),visits:[]};
    const match=game.play(record.config,record.actions);
    const actions=new Map(record.actions.filter(action=>action.type==='hit').map(action=>[action.id,action]));
    const last=record.actions.at(-1);
    const date=parseDate(record.savedAt)||parseDate(last?.at);
    const mode=record.config.mode||'x01';
    const visits=finishSequence(match).map((visit,index)=>{
      const hits=visit.hits.map((hit,dart)=>{
        const event=actions.get(hit.id), candidate=event?.position;
        const position=Array.isArray(candidate)&&candidate.length===2&&candidate.every(Number.isFinite)?candidate:null;
        const target=game.parseHit(event?.target||'')?.label;
        return {...hit,position,target:target&&target!=='0'?target:null,field:hitField(hit.label,position),dart:dart+1,
          date:parseDate(event?.at),visit:index+1,leg:visit.leg,sessionId:record.id,player:record.config.names[visit.player]};
      });
      return {...visit,hits,index:index+1,date:hits.at(-1)?.date||date,completed:index<match.rows.length||visit.hits.length===3||visit.bust||Boolean(visit.checkout),
        sessionId:record.id,mode,playerName:record.config.names[visit.player],ending:mode==='x01'?visit.start-visit.points:mode==='halfit'?visit.ending:null};
    });
    return {...record,mode,date,visits,names:record.config.names,match,start:record.config.start};
  }
  function sessions(archive,gameState,actions){
    const id=actions.find(a=>a.type==='hit')?.id;
    const raw=[...archive];
    if(id){
      const existing=raw.findIndex(record=>record.id===id);
      const current={id,config:gameState.config,actions,savedAt:existing>=0?raw[existing].savedAt:null,active:gameState.winner===null};
      if(existing>=0)raw[existing]={...raw[existing],...current};else raw.unshift(current);
    }
    const converted=[];
    for(const entry of raw){
      try{converted.push(session(entry));}
      catch{converted.push({...entry,legacy:true,visits:[],date:parseDate(entry.savedAt)});}
    }
    return converted.sort((a,b)=>(b.date?.valueOf()||0)-(a.date?.valueOf()||0));
  }
  function select(all,filter){
    const matches=all.filter(item=>
      (!filter.player||item.names.includes(filter.player)) &&
      (!filter.mode||filter.mode===modeKey(item)) &&
      (!filter.session||filter.session===item.id) &&
      (!filter.since||(item.date&&item.date>=filter.since)) &&
      (!filter.until||(item.date&&item.date<filter.until)));
    const finishedRows=item=>[
      ...item.visits.filter(visit=>visit.checkout).map(visit=>({date:visit.date,key:item.id+'/'+visit.leg})),
      ...(item.match?.bullHistory||[]).filter(b=>b.reason==='limit'&&b.winner!==null).map(b=>({date:parseDate(b.at)||item.date,key:item.id+'/'+b.leg}))
    ];
    const chosen=new Set();
    if(filter.legs){
      const ordered=matches.flatMap(finishedRows)
        .sort((a,b)=>(b.date?.valueOf()||0)-(a.date?.valueOf()||0));
      for(const row of ordered.slice(0,filter.legs))chosen.add(row.key);
    }
    const parts=matches.filter(item=>!item.legacy).map(item=>({...item,visits:item.visits.filter(visit=>
      (!filter.player||visit.playerName===filter.player)&&(!filter.legs||chosen.has(item.id+'/'+visit.leg)))}));
    const visits=parts.flatMap(item=>item.visits);
    const finished=new Set(matches.flatMap(finishedRows).map(row=>row.key));
    const legs=new Set(visits.map(visit=>visit.sessionId+'/'+visit.leg).filter(key=>finished.has(key))).size;
    return {parts,legacy:filter.legs?[]:matches.filter(item=>item.legacy),visits,legs};
  }
  function modeKey(item){return item.mode==='x01'?'x01-'+item.start:item.mode;}
  function summarize(parts,legacy=[],player=''){
    const summary={points:0,darts:0,firstPoints:0,firstDarts:0,finishes:0,chances:0,bestOut:0,bestLeg:null,breaks:{},finishing:[],archivedDarts:0};
    const thresholds=[60,100,140,170,180];
    thresholds.forEach(value=>summary.breaks[value]=0);
    for(const part of parts.filter(item=>item.mode==='x01')){
      const {visits,config}=part;
      for(const stat of game.statistics({config,rows:visits,live:null})){
        for(const key of ['points','darts','firstPoints','firstDarts','finishes','chances'])summary[key]+=stat[key];
      }
      for(const visit of visits){
        if(!visit.completed)continue;
        for(const value of thresholds)if(visit.points>=value)summary.breaks[value]++;
        if(!visit.checkout)continue;
        summary.bestOut=Math.max(summary.bestOut,visit.checkout);
        const length=visits.filter(row=>row.leg===visit.leg&&row.player===visit.player&&row.index<=visit.index)
          .reduce((count,row)=>count+row.hits.length,0);
        summary.bestLeg=summary.bestLeg===null?length:Math.min(length,summary.bestLeg);
        summary.finishing.push({...visit,legDarts:length});
      }
    }
    for(const entry of legacy.filter(item=>item.mode==='x01')){
      for(const [index,stat] of (entry.stats||[]).entries()){
        if(player&&entry.names[index]!==player)continue;
        if(Number.isFinite(stat.darts))summary.archivedDarts+=stat.darts;
        for(const [numerator,denominator] of [['points','darts'],['firstPoints','firstDarts'],['finishes','chances']]){
          if(Number.isFinite(stat[numerator])&&Number.isFinite(stat[denominator])){
            summary[numerator]+=stat[numerator];summary[denominator]+=stat[denominator];
          }
        }
        summary.bestOut=Math.max(summary.bestOut,stat.bestOut||0);
        for(const [threshold,key] of [[60,'over60'],[100,'over100'],[140,'over140'],[180,'max']])summary.breaks[threshold]+=stat[key]||0;
      }
    }
    summary.average=rate(summary.points*3,summary.darts);
    summary.firstNine=rate(summary.firstPoints*3,summary.firstDarts);
    summary.checkout=rate(summary.finishes,summary.chances);
    summary.finishing.sort((a,b)=>b.checkout-a.checkout);
    return summary;
  }
  function rate(n,d){return d?n/d:null;}
  function chooseHits(visits,{target,dart}={}){
    return visits.flatMap(visit=>visit.hits).filter(hit=>(!target||hit.target===target)&&(!dart||hit.dart===Number(dart)));
  }
  function accuracy(hits,target){
    const attempts=hits.filter(hit=>hit.target===target);
    const success=attempts.filter(hit=>hit.label===target).length;
    const positions=attempts.flatMap(hit=>hit.position?[hit.position]:[]);
    const misses=new Map();
    for(const hit of attempts.filter(hit=>hit.label!==target))misses.set(hit.field,(misses.get(hit.field)||0)+1);
    const avg=(values,index)=>values.reduce((sum,item)=>sum+item[index],0)/values.length;
    const mean=positions.length?[avg(positions,0),avg(positions,1)]:null;
    const aim=center(target);
    const gap=(points,to)=>points.reduce((sum,[x,y])=>sum+Math.hypot(x-to[0],y-to[1]),0)/points.length;
    return {attempts:attempts.length,success,rate:rate(success,attempts.length),sample:positions.length,
      aim,mean,deviation:mean&&aim?[mean[0]-aim[0],mean[1]-aim[1]]:null,
      distance:mean&&aim?gap(positions,aim):null,grouping:positions.length>=2?gap(positions,mean):null,
      misses:[...misses].sort((a,b)=>b[1]-a[1])};
  }
  function bucket(date,unit){
    const d=new Date(date);
    d.setHours(0,0,0,0);
    if(unit==='week')d.setDate(d.getDate()-(d.getDay()+6)%7);
    if(unit==='month')d.setDate(1);
    return d.valueOf();
  }
  function trends(parts,unit,target,dart,legacy=[],player=''){
    const map=new Map();
    for(const part of [...parts,...legacy]){
      if(!part.date||(!part.legacy&&!part.visits.length))continue;
      const key=bucket(part.date,unit);
      if(!map.has(key))map.set(key,[]);
      map.get(key).push(part);
    }
    return [...map].sort((a,b)=>a[0]-b[0]).map(([date,items])=>{
      const total=summarize(items.filter(item=>!item.legacy),items.filter(item=>item.legacy),player);
      const throws=chooseHits(items.flatMap(item=>item.visits),{dart});
      const documented=throws.filter(hit=>hit.target&&(!target||hit.target===target));
      return {date,...total,aimRate:rate(documented.filter(hit=>hit.label===hit.target).length,documented.length)};
    });
  }
  const api={sectors,doubles,targets,center,ray,fieldName,fieldAt,sessions,select,summarize,chooseHits,accuracy,modeKey,trends};
  if(typeof module!=='undefined')module.exports=api;else root.CrazyStatsData=api;
})(globalThis);

