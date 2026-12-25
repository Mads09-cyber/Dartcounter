function drawTrainingBoard(football){
  const board=byId('training-board');
  const ctx=board.getContext('2d');
  if(!ctx)return;
  const owner=game.ball?.player===game.player;
  const color=game.ball?.color;
  const open=game.winner===null&&game.hits.length<3;
  const half=config.mode==='halfit',target=half?game.halfTarget:config.target;
  const active=label=>half?!!DartGame.halfItCredit(target,DartGame.parseHit(label)):target===label;
  board.setAttribute('aria-label',football?byId('game-status').textContent:'Dartscheibe · Ziel '+(half?DartGame.halfItTargetLabel(target):target));
  ctx.setTransform(1,0,0,1,180,180);
  ctx.clearRect(-180,-180,360,360);
  function sector(inner,outer,angle,end,fill){
    ctx.beginPath();ctx.arc(0,0,outer,angle,end);
    if(inner)ctx.arc(0,0,inner,end,angle,true);else ctx.lineTo(0,0);
    ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle='#677c70';ctx.stroke();
  }
  const lime='#B5F34A';
  [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5].forEach((value,i)=>{
    const angle=(i-.5)*Math.PI/10-Math.PI/2,end=angle+Math.PI/10;
    const base=i%2?'#394940':'#141e19';
    const ring=DartFootball.color('D'+value);
    const double=football?(open&&owner&&ring===color?ring==='red'?'#ff8087':'#86e69b':base):active('D'+value)?lime:base;
    sector(14,86,angle,end,active(String(value))&&!football?lime:base);
    sector(86,94,angle,end,active('T'+value)&&!football?lime:base);
    sector(94,143,angle,end,active(String(value))&&!football?lime:base);
    sector(143,151,angle,end,double);
    ctx.fillStyle='#f8fafc';ctx.font='13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
    const center=(angle+end)/2;ctx.fillText(String(value),Math.cos(center)*164,Math.sin(center)*164);
  });
  sector(5.5,14,0,2*Math.PI,football?open&&!owner?'#86e69b':'#394940':active('25')?lime:'#394940');
  sector(0,5.5,0,2*Math.PI,football?open&&!owner?'#ff8087':'#394940':active('Bull')?lime:'#394940');

  game.hits.forEach((hit,i)=>{
    const point=actions.find(a=>a.id===hit.id)?.position;
    if(!point)return;
    const [x,y]=point.map(v=>v*151/170);
    ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);
    ctx.fillStyle=['#b5f34a','#61daff','#ffbb45'][i];ctx.fill();
    ctx.strokeStyle='#0d1210';ctx.stroke();
    ctx.fillStyle='#0d1210';ctx.font='bold 9px system-ui';ctx.fillText(String(i+1),x,y);
  });
}

