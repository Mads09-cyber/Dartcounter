(function(root){
  const red=new Set([20,18,13,10,2,3,7,8,14,12]);
  function color(label){
    const value=/^D([1-9]|1\d|20)$/.exec(label);
    return value?(red.has(Number(value[1]))?'red':'green'):null;
  }
  function play(config,actions,g,parseHit,key){
    if(config.names.length<2||config.names.length>4||!Number.isSafeInteger(config.goals)||config.goals<1)
      throw Error('Fußball-Darts benötigt zwei bis vier Spieler und eine positive Torzahl.');
    g.rest.fill(0);
    g.ball=null;
    g.recoveries=g.rest.map(()=>0);
    function visit(){
      return {leg:0,player:g.player,hits:g.hits,points:g.hits.reduce((sum,hit)=>sum+hit.credit,0)};
    }
    for(const action of actions){
      if(g.winner!==null)break;
      if(action.key!==key(g))throw Error('Die Aufnahme stimmt nicht mit dem Spielverlauf überein.');
      if(action.type==='end'&&g.hits.length){
        g.rows.push(visit());g.hits=[];g.turn++;g.player=g.turn%g.rest.length;
        continue;
      }
      const hit=parseHit(action.label);
      if(action.type!=='hit'||!hit||g.hits.length===3)throw Error('Ungültiger Dart für diese Aufnahme.');
      let event='Ohne Wirkung',credit=0,recovered=false;
      if(hit.label==='25'||hit.label==='Bull'){
        recovered=g.ball?.player!==g.player;
        event=recovered?'Ball geholt':'Ballfarbe gesetzt';
        if(recovered)g.recoveries[g.player]++;
        g.ball={player:g.player,color:hit.label==='25'?'green':'red'};
      }else if(color(hit.label)){
        if(g.ball?.player!==g.player)event='Ohne Ball';
        else if(color(hit.label)!==g.ball.color)event='Falsche Farbe';
        else{
          credit=1;event='Tor';g.ball=null;
          if(++g.rest[g.player]===config.goals)g.winner=g.player;
        }
      }
      g.hits.push({...hit,id:action.id,source:action.source,event,credit,recovered});
    }
    g.live=g.hits.length?visit():null;
    return g;
  }
  const api={play,color};
  if(typeof module!=='undefined')module.exports=api;else root.DartFootball=api;
})(globalThis);
