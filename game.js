(function (root) {
  const football=typeof module==='undefined'?root.DartFootball:require('./football.js');
  function parseHit(text) {
    const value=String(text).trim().toUpperCase();
    if(['0','MISS','FEHLWURF'].includes(value)) return {label:'0',points:0,double:false};
    if(['50','BULL','DB'].includes(value)) return {label:'Bull',points:50,double:true};
    if(['25','SB'].includes(value)) return {label:'25',points:25,double:false};
    const parts=/^([SDT]?)([1-9]|1\d|20)$/.exec(value);
    if(!parts) return null;
    const [,ring,number]=parts;
    return {label:(ring==='S'?'':ring)+number,points:Number(number)*(ring==='D'?2:ring==='T'?3:1),double:ring==='D'};
  }

  function fresh(config) {
    const count=config.names.length;
    return {config,leg:0,set:0,turn:0,player:0,rest:Array(count).fill(config.mode==='segment'?0:config.start),
      entered:Array(count).fill(!config.doubleIn),legs:Array(count).fill(0),
      totalLegs:Array(count).fill(0),sets:Array(count).fill(0),
      hits:[],rows:[],winner:null,legWinner:null,setWinner:null,bust:false};
  }

  function key(game) {
    return [game.leg,game.turn,game.player].join('/');
  }

  function train(config,actions) {
    const g=fresh(config);
    function close(){
      if(g.hits.length)g.rows.push({leg:0,player:0,hits:g.hits,points:g.hits.filter(hit=>hit.credit).length});
      g.hits=[];g.turn++;
    }
    for(const action of actions){
      if(g.winner!==null||action.key!==key(g))throw Error('Diese Korrektur würde den Trainingsablauf ändern.');
      if(action.type==='finish'){close();g.winner=0;continue;}
      if(action.type==='end'){close();continue;}
      const hit=parseHit(action.label);
      if(!hit||g.hits.length>=3)throw Error('Diese Trainingsaufnahme ist beendet.');
      const credit=Number(hit.label===config.target);
      g.rest[0]+=credit;
      g.hits.push({...hit,id:action.id,credit,source:action.source});
    }
    g.live=g.hits.length?{leg:0,player:0,hits:g.hits,points:g.hits.filter(hit=>hit.credit).length}:null;
    return g;
  }

  function play(config,actions) {
    if(config.mode==='football')return football.play(config,actions,fresh(config),parseHit,key);
    if(config.mode==='segment')return train(config,actions);
    const g=fresh(config);
    let atStart=config.start, wasEntered=!config.doubleIn, earned=0;

    function resetVisit() {
      g.hits=[]; g.bust=false;
      atStart=g.rest[g.player]; wasEntered=g.entered[g.player]; earned=0;
    }

    function finishLeg() {
      g.leg++;
      if(g.setWinner!==null){
        g.set++;
        g.legs.fill(0);
      }
      g.rest.fill(config.start);
      g.entered.fill(!config.doubleIn);
      g.player=g.leg%config.names.length;
      g.legWinner=null;g.setWinner=null;
    }

    for(const action of actions) {
      if(action.key!==key(g) || g.winner!==null) throw Error('Diese Korrektur würde den Verlauf späterer Würfe ändern. Mache die späteren Schritte zuerst rückgängig.');
      const p=g.player;
      if(action.type==='end'){
        if(!g.hits.length) throw Error('Diese Aufnahme hat noch keinen Dart.');
        g.rows.push({leg:g.leg,player:p,hits:g.hits,points:g.bust?0:earned,start:atStart,bust:g.bust,checkout:g.legWinner===p?atStart:0});
        if(g.legWinner!==null) finishLeg();
        else g.player=(p+1)%config.names.length;
        g.turn++;
        resetVisit();
        continue;
      }

      if(g.hits.length===3 || g.bust || g.legWinner!==null) throw Error('Die Aufnahme ist beendet.');
      const hit=parseHit(action.label);
      if(!hit) throw Error('Ungültiger Dart.');
      if(hit.double) g.entered[p]=true;
      const credit=g.entered[p]?hit.points:0;
      const remaining=g.rest[p]-credit;
      g.hits.push({...hit,id:action.id,credit,source:action.source});
      if(remaining<0 || (config.doubleOut && (remaining===1 || (remaining===0 && !hit.double)))){
        g.bust=true;
        g.rest[p]=atStart;
        g.entered[p]=wasEntered;
        continue;
      }
      g.rest[p]=remaining;
      earned+=credit;
      if(remaining===0){
        g.legWinner=p;
        g.legs[p]++;
        g.totalLegs[p]++;
        if(g.legs[p]>=config.legs){
          g.setWinner=p;
          g.sets[p]++;
          if(g.sets[p]>=config.sets)g.winner=p;
        }
      }
    }
    g.live=g.hits.length ? {leg:g.leg,player:g.player,hits:g.hits,points:g.bust?0:earned,start:atStart,bust:g.bust,checkout:g.legWinner===g.player?atStart:0} : null;
    return g;
  }

  function statistics(game) {
    const results=game.config.names.map(()=>({darts:0,points:0,firstDarts:0,firstPoints:0,high:0,bestOut:0,finishes:0,chances:0,busts:0,over60:0,over100:0,over140:0,max:0}));
    const legDarts=game.config.names.map(()=>new Map());
    for(const visit of [...game.rows,...(game.live?[game.live]:[])]){
      const stat=results[visit.player], counts=legDarts[visit.player];
      const prior=counts.get(visit.leg)||0;
      const first=visit.hits.slice(0,Math.max(0,9-prior));
      counts.set(visit.leg,prior+visit.hits.length);
      stat.darts+=visit.hits.length;
      stat.points+=visit.points;
      stat.firstDarts+=first.length;
      if(!visit.bust) stat.firstPoints+=first.reduce((sum,hit)=>sum+hit.credit,0);
      if(game.config.mode==='segment'||game.config.mode==='football')continue;
      stat.high=Math.max(stat.high,visit.points);
      stat.bestOut=Math.max(stat.bestOut,visit.checkout);
      if(visit.checkout)stat.finishes++;
      if(visit.checkout || checkout(visit.start,3,game.config.doubleOut).length)stat.chances++;
      if(visit.bust)stat.busts++;
      if(visit.points>=60)stat.over60++;
      if(visit.points>=100)stat.over100++;
      if(visit.points>=140)stat.over140++;
      if(visit.points===180)stat.max++;
    }
    return results.map(stat=>({...stat,average:stat.darts?stat.points*3/stat.darts:0,firstNine:stat.firstDarts?stat.firstPoints*3/stat.firstDarts:0}));
  }

  const shots=[...Array.from({length:20},(_,i)=>'T'+(20-i)),...Array.from({length:20},(_,i)=>String(20-i)),
    ...Array.from({length:20},(_,i)=>'D'+(20-i)),'25','Bull'].map(parseHit);
  const routeCache=new Map();
  function checkout(points,darts,doubleOut) {
    const id=[points,darts,doubleOut].join('/');
    if(!routeCache.has(id))routeCache.set(id,findCheckout(points,darts,doubleOut));
    return routeCache.get(id);
  }
  function findCheckout(points,darts,doubleOut) {
    if(points<1 || points>60*darts || darts<1 || (doubleOut&&points===1))return [];
    const direct=shots.find(shot=>shot.points===points && (!doubleOut||shot.double));
    if(direct)return [direct.label];
    if(darts===1)return [];
    for(const shot of shots){
      const remaining=points-shot.points;
      if(remaining<1 || (doubleOut&&remaining===1))continue;
      const route=checkout(remaining,darts-1,doubleOut);
      if(route.length)return [shot.label,...route];
    }
    return [];
  }
  const api={parseHit,play,key,statistics,checkout};
  if(typeof module!=='undefined')module.exports=api;
  else root.DartGame=api;
})(globalThis);
