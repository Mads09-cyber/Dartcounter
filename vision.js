(function (root) {
  const sectors = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
  // The four points are at outer double wire, in the order 20, 6, 3, 11.
  function calibrate(points,targets=[[0,-170],[170,0],[0,170],[-170,0]]) {
    const rows = points.flatMap(([x,y], i) => {
      const [u,v] = targets[i];
      return [[x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v]];
    });
    const matrix=rows.length===8?rows:Array.from({length:8},(_,i)=>
      Array.from({length:9},(_,j)=>rows.reduce((sum,row)=>sum+row[i]*row[j],0)));
    for (let i=0; i<8; i++) {
      let pivot=i;
      for(let j=i+1;j<8;j++) if(Math.abs(matrix[j][i])>Math.abs(matrix[pivot][i])) pivot=j;
      [matrix[i],matrix[pivot]]=[matrix[pivot],matrix[i]];
      const divisor=matrix[i][i];
      if (Math.abs(divisor)<1e-8) throw Error('Kalibrierpunkte liegen zu nah beieinander.');
      matrix[i]=matrix[i].map(value=>value/divisor);
      for(let j=0;j<8;j++) if(j!==i) {
        const factor=matrix[j][i];
        matrix[j]=matrix[j].map((value,k)=>value-factor*matrix[i][k]);
      }
    }
    const a=matrix.map(row=>row[8]);
    return (x,y)=>{
      const denominator=a[6]*x+a[7]*y+1;
      return [(a[0]*x+a[1]*y+a[2])/denominator,(a[3]*x+a[4]*y+a[5])/denominator];
    };
  }
  function score(x,y) {
    const radius=Math.hypot(x,y);
    if(radius>170) return [0,'Fehlwurf',false];
    if(radius<=6.35) return [50,'Bull',true];
    if(radius<=15.9) return [25,'Outer Bull',false];
    const sector=sectors[(Math.round(Math.atan2(x,-y)*10/Math.PI)+20)%20];
    if(radius>=162) return [sector*2,'D'+sector,true];
    if(radius>=99 && radius<=107) return [sector*3,'T'+sector,false];
    return [sector,String(sector),false];
  }
  function fitBoard(board,image) {
    const project=calibrate(board,image);
    const [c,f]=project(0,0);
    // Invert the same projective transform so the overlay and scoring agree.
    const probes=[[0,0],[170,0],[0,170],[-170,-170]];
    const map=calibrate(probes.map(point=>project(...point)),probes);
    const residuals=board.map(([x,y],i)=>{
      const [u,v]=map(...image[i]);
      return Math.hypot(u-x,v-y);
    });
    if(![c,f,...residuals].every(Number.isFinite))throw Error('Kalibrierpunkte ergeben keine gültige Scheibe.');
    return {project,map,residuals,rms:Math.sqrt(residuals.reduce((sum,value)=>sum+value*value,0)/board.length)};
  }
  function wireDistance(x,y) {
    const r=Math.hypot(x,y);
    const ring=Math.min(...[6.35,15.9,99,107,162,170].map(edge=>Math.abs(r-edge)));
    if(r<=15.9 || r>170)return ring;
    const theta=Math.atan2(x,-y);
    const interval=Math.PI/10;
    const angular=Math.abs(theta-(Math.round(theta/interval-.5)+.5)*interval);
    return Math.min(ring,r*Math.sin(angular));
  }
  function regions(change,width,height,threshold,minPixels) {
    const todo=new Int32Array(change.length);
    const found=[];
    for(let i=0;i<change.length;i++) {
      if(change[i]<threshold)continue;
      todo[0]=i;
      change[i]=0;
      let end=1;
      for(let start=0;start<end;start++){
        const pixel=todo[start];
        const x=pixel%width,y=Math.floor(pixel/width);
        for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
          const nx=x+dx,ny=y+dy,next=pixel+dy*width+dx;
          if(nx<0 || nx>=width || ny<0 || ny>=height || change[next]<threshold)continue;
          change[next]=0;
          todo[end++]=next;
        }
      }
      if(end>=minPixels && end<=width*height*.035)found.push(todo.slice(0,end));
    }
    return found.sort((a,b)=>b.length-a.length).slice(0,5);
  }
  function tip(change,width,height,threshold,direction,options={}) {
    const components=regions(change,width,height,threshold,options.minPixels??22);
    for(const points of components){
      const estimate=componentTip(points,width,direction,options);
      if(estimate){
        options.onComponent?.(points);
        return estimate;
      }
    }
    options.report?.('Keine eindeutige neue Dartspitze sichtbar. Prüfe Kontrast, Winkel und Überdeckung.');
    return null;
  }
  function componentTip(points,width,direction,{minLength=12,ratio=3,alignment=.34}={}) {
    let x=0,y=0;
    for(const p of points){x+=p%width;y+=Math.floor(p/width);}
    x/=points.length;y/=points.length;
    let xx=0,yy=0,xy=0;
    for(const p of points) {
      const dx=p%width-x,dy=Math.floor(p/width)-y;
      xx+=dx*dx;yy+=dy*dy;xy+=dx*dy;
    }
    const spread=Math.hypot(xx-yy,2*xy);
    if((xx+yy+spread)<ratio*(xx+yy-spread)) return null;
    const angle=Math.atan2(2*xy,xx-yy)/2;
    let ux=Math.cos(angle),uy=Math.sin(angle);
    const [dx,dy]=direction;
    if(ux*dx+uy*dy<0){ux=-ux;uy=-uy;}
    if(Math.abs(ux*dx+uy*dy)<alignment) return null;
    let edge=-Infinity,tail=Infinity;
    for(const p of points) {
      const projection=(p%width-x)*ux+(Math.floor(p/width)-y)*uy;
      edge=Math.max(edge,projection);tail=Math.min(tail,projection);
    }
    if(edge-tail<minLength) return null;
    const lateral=[];
    let front=-Infinity;
    for(const p of points){
      const dx=p%width-x,dy=Math.floor(p/width)-y;
      const along=dx*ux+dy*uy;
      if(along>=edge-Math.min(5,(edge-tail)*.19)){
        lateral.push(-dx*uy+dy*ux);
        front=Math.max(front,along);
      }
    }
    lateral.sort((a,b)=>a-b);
    const offset=lateral[Math.floor(lateral.length/2)];
    return [x+front*ux-offset*uy,y+front*uy+offset*ux];
  }

  function initial(start=501) {
    return {start,rest:[start,start],player:0,turn:[],latest:null,won:false,bust:false};
  }
  function put(game,hit) {
    if(game.won || game.bust || game.turn.length===3) return game;
    const turn=[...game.turn,hit];
    const rest=[...game.rest];
    const remaining=rest[game.player]-hit[0];
    const won=remaining===0 && hit[2];
    const bust=remaining<0 || remaining===1 || (remaining===0 && !won);
    rest[game.player]=bust ? rest[game.player]+game.turn.reduce((sum,entry)=>sum+entry[0],0) : remaining;
    return {...game,turn,rest,latest:hit,bust,won};
  }
  function next(game) {
    return game.won || !game.turn.length ? game : {...game,player:1-game.player,turn:[],bust:false};
  }
  const api={calibrate,fitBoard,wireDistance,score,tip,initial,put,next};
  if(typeof module!=='undefined') module.exports=api;
  else root.Darts=api;
})(globalThis);
