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
    let attempts=0;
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
      if(++attempts===config.limit)g.winner=0;
      g.hits.push({...hit,id:action.id,credit,source:action.source});
    }
    g.live=g.hits.length?{leg:0,player:0,hits:g.hits,points:g.hits.filter(hit=>hit.credit).length}:null;
    return g;
  }

  const practiceNames={clock:'Around the Clock',cricket:'Cricket',finish:'Checkout-Training'};
  const targets=['20','19','18','17','16','15','Bull'];
  function practice(config,actions){
    const g=fresh(config);
    const cricket=config.mode==='cricket',clock=config.mode==='clock';
    g.rest.fill(cricket?0:clock?1:config.start);
    g.marks=g.rest.map(()=>Array(7).fill(0));
    g.finishes=0;
    let points=0,done=false;
    function visit(){
      return {leg:0,player:g.player,hits:g.hits,points,start:config.start,completed:done||g.hits.length===3};
    }
    for(const action of actions){
      if(g.winner!==null||action.key!==key(g))throw Error('Diese Korrektur würde spätere Aufnahmen ändern.');
      const player=g.player;
      if(action.type==='end'&&g.hits.length){
        g.rows.push(visit());
        g.turn++;
        g.player=g.turn%config.names.length;
        if(!clock&&!cricket)g.rest[0]=config.start;
        g.hits=[];points=0;done=false;g.bust=false;
        continue;
      }
      const hit=parseHit(action.label);
      if(!hit||action.type!=='hit'||done||g.hits.length>=3)throw Error('Aufnahme beendet.');
      const bull=hit.label==='25'||hit.label==='Bull';
      const field=bull?'Bull':hit.label.replace(/^[DT]/,'');
      let credit=0,event='';
      if(cricket){
        const index=targets.indexOf(field);
        if(index!==-1){
          const marks=hit.double?2:hit.label.startsWith('T')?3:1;
          const closed=Math.min(marks,3-g.marks[player][index]);
          g.marks[player][index]+=closed;
          if(g.marks.some(row=>row[index]<3))credit=(marks-closed)*(bull?25:Number(field));
          g.rest[player]+=credit;
          event=credit?'+'+credit:closed?closed+' ×':'Zu';
          if(g.marks[player].every(n=>n===3)&&g.rest[player]===Math.max(...g.rest))g.winner=player;
        }
      }else if(clock){
        const target=g.rest[player]===21?'Bull':String(g.rest[player]);
        if(field===target){
          credit=1;
          event='Weiter';
          if(++g.rest[player]===22)g.winner=player;
        }
      }else{
        const rest=g.rest[0]-hit.points;
        if(rest<0||rest===1||(rest===0&&!hit.double)){
          g.bust=done=true;
          points=0;
          g.rest[0]=config.start;
        }else{
          g.rest[0]=rest;
          credit=hit.points;
          if(rest===0){
            event='Finish';
            done=true;
            if(++g.finishes===3)g.winner=0;
          }
        }
      }
      g.hits.push({...hit,id:action.id,source:action.source,event,credit});
      points+=credit;
    }
    g.live=g.hits.length?visit():null;
    g.visitDone=done;
    return g;
  }
  function botShot(g,random=Math.random){
    const spread=[0,32,19,10][g.config.bot];
    const left=g.rest[g.player];
    const route=checkout(left,3-g.hits.length,g.config.doubleOut);
    const aim=!g.entered[g.player]?'D16':route[0]||(left===169?'T19':'T20');
    const order=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
    const angle=order.indexOf(Number(aim.replace(/^[DT]/,'')))*Math.PI/10;
    const r=aim==='Bull'?0:aim==='25'?11:aim.startsWith('D')?166:aim.startsWith('T')?103:134;
    const distance=spread*Math.sqrt(-2*Math.log(Math.max(.0000001,random())));
    const direction=random()*2*Math.PI;
    const x=r*Math.sin(angle)+distance*Math.cos(direction);
    const y=-r*Math.cos(angle)+distance*Math.sin(direction);
    const [value,label]=root.Darts.score(x,y);
    return value===0?'0':value===25?'25':label;
  }

  function play(config,actions) {
    if(Object.hasOwn(practiceNames,config.mode))return practice(config,actions);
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
      if(game.config.mode&&game.config.mode!=='x01')continue;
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
  const api={practiceNames,targets,botShot,parseHit,play,key,statistics,checkout};
  if(typeof module!=='undefined')module.exports=api;
  else root.DartGame=api;
})(globalThis);
