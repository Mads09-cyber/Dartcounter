function drawTrainingBoard(football){
  const board=byId('training-board');
  const ctx=board.getContext('2d');
  if(!ctx)return;
  const owner=game.ball?.player===game.player;
  const color=game.ball?.color;
  const open=game.winner===null&&game.hits.length<3;
  const target=config.target;
  board.setAttribute('aria-label',football?byId('game-status').textContent:'Dartscheibe · Ziel '+target);
  ctx.setTransform(1,0,0,1,180,180);
  ctx.clearRect(-180,-180,360,360);
  function sector(inner,outer,angle,end,fill){
    ctx.beginPath();ctx.arc(0,0,outer,angle,end);
    if(inner)ctx.arc(0,0,inner,end,angle,true);else ctx.lineTo(0,0);
    ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle='#46536a';ctx.stroke();
  }
  const lime='#bef264';
  [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5].forEach((value,i)=>{
    const angle=(i-.5)*Math.PI/10-Math.PI/2,end=angle+Math.PI/10;
    const base=i%2?'#29354a':'#141d2a';
    const ring=DartFootball.color('D'+value);
    const double=football?(open&&owner&&ring===color?ring==='red'?'#ff8087':'#86e69b':base):target==='D'+value?lime:base;
    sector(14,86,angle,end,target===String(value)&&!football?lime:base);
    sector(86,94,angle,end,target==='T'+value&&!football?lime:base);
    sector(94,143,angle,end,target===String(value)&&!football?lime:base);
    sector(143,151,angle,end,double);
    ctx.fillStyle='#f8fafc';ctx.font='13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
    const center=(angle+end)/2;ctx.fillText(String(value),Math.cos(center)*164,Math.sin(center)*164);
  });
  sector(5.5,14,0,2*Math.PI,football?open&&!owner?'#86e69b':'#29354a':target==='25'?lime:'#29354a');
  sector(0,5.5,0,2*Math.PI,football?open&&!owner?'#ff8087':'#29354a':target==='Bull'?lime:'#29354a');
}
