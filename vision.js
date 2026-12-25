(function (root) {
  const sectors = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
  // The four points are at outer double wire, in the order 20, 6, 3, 11.
  function calibrate(points,targets=[[0,-170],[170,0],[0,170],[-170,0]]) {
    if(points.length!==targets.length||points.length<4||[...points,...targets].some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))throw Error('Ungültige Kalibrierpunkte.');
    // Center and scale both coordinate systems before solving. This avoids
    // unstable normal equations with large pixel coordinates or oblique cameras.
    function norm(list){
      const center=list.reduce((a,p)=>[a[0]+p[0]/list.length,a[1]+p[1]/list.length],[0,0]);
      const rms=Math.sqrt(list.reduce((a,p)=>a+(p[0]-center[0])**2+(p[1]-center[1])**2,0)/list.length);
      if(rms<1e-8)throw Error('Kalibrierpunkte liegen zu nah beieinander.');
      const factor=Math.SQRT2/rms;
      return {points:list.map(p=>p.map((v,i)=>(v-center[i])*factor)),center,factor};
    }
    const a=norm(points),b=norm(targets),map=solve(a.points,b.points);
    return (x,y)=>map((x-a.center[0])*a.factor,(y-a.center[1])*a.factor).map((v,i)=>v/b.factor+b.center[i]);
  }
  function solve(points,targets) {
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
    if(!Number.isFinite(radius)||radius>170) return [0,'Fehlwurf',false];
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
    const probes=[[0,-170],[170,0],[0,170],[-170,0]];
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
  function boardColor(image,width,height,x,y){
    x=Math.round(x);y=Math.round(y);
    if(x<0||x>=width||y<0||y>=height)return null;
    const i=4*(y*width+x);
    const r=image[i],g=image[i+1],b=image[i+2];
    const light=r+g+b, norm=Math.max(100,light);
    return [(r-g)/norm,(g-b)/norm,.45*light/765];
  }
  function readBoardColors(image,width,height,project){
    const samples=new Map();
    const sample=(x,y)=>{
      const color=boardColor(image,width,height,...project(x,y));
      if(!color)return;
      const label=score(x,y)[1];
      if(!samples.has(label))samples.set(label,[]);
      samples.get(label).push(color);
    };
    for(let i=0;i<20;i++){
      for(const offset of [-.045,0,.045]){
        const angle=i*Math.PI/10+offset;
        for(const radius of [59,140,102,104,165,167,174,177]){
          sample(Math.sin(angle)*radius,-Math.cos(angle)*radius);
        }
      }
    }
    for(let i=0;i<8;i++){
      const angle=i*Math.PI/4;
      for(const radius of [3,11])sample(Math.sin(angle)*radius,Math.cos(angle)*radius);
    }
    const colors=new Map();
    for(const [label,values] of samples){
      if(values.length<4)continue;
      const median=[0,1,2].map(c=>values.map(v=>v[c]).sort((a,b)=>a-b)[Math.floor(values.length/2)]);
      if(values.filter(color=>colorDistance(color,median)<.075).length>=values.length*.75)colors.set(label,median);
    }
    return colors;
  }
  function colorDistance(a,b){return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);}
  function fieldLikelihoods(point,axis,map,margin,{shaftOnly=false,partial=false}={}){
    const [u,v]=axis;
    const center=map(...point);
    const localScale=(x,y)=>{
      const p=map(point[0]+x,point[1]+y);
      return Math.hypot(p[0]-center[0],p[1]-center[1]);
    };
    const axial=localScale(u,v), across=localScale(-v,u);
    if(!(axial>0&&across>0&&Number.isFinite(axial+across+margin)))return [];
    // Sample an uncertainty ellipse in image space, then score each projected position.
    // The shares describe the geometry model, not an empirically calibrated hit probability.
    const axialSpread=Math.min(32,Math.max(shaftOnly?10:partial?3:1,margin/axial)*(shaftOnly ? .85 : .65));
    const crossSpread=Math.min(20,Math.max(shaftOnly?3:1,margin/across)*.65);
    const fields=new Map();
    let total=0;
    for(let i=-6;i<=6;i++)for(let j=-6;j<=6;j++){
      const spread=(i*i+j*j)/9;
      if(spread>4)continue;
      const weight=Math.exp(-spread/2);
      const a=i/3*axialSpread,b=j/3*crossSpread;
      const p=map(point[0]+u*a-v*b,point[1]+v*a+u*b);
      if(!p.every(Number.isFinite))continue;
      const [points,sector]=score(...p);
      const label=points===0?'0':points===25?'25':sector;
      const field=fields.get(label)||{label,weight:0,point:p,best:-1};
      field.weight+=weight;
      if(weight>field.best){field.point=p;field.best=weight;}
      fields.set(label,field);
      total+=weight;
    }
    return [...fields.values()].sort((a,b)=>b.weight-a.weight).map(({label,weight,point})=>
      ({label,share:weight/total,point}));
  }
  function checkHitColor(image,width,height,tip,point,margin,colors){
    if(!colors)return point;
    const limit=Math.min(3,margin);
    const original=score(...point);
    if(wireDistance(...point)>limit||!colors.has(original[1]))return point;
    const choices=new Map([[original[1],{point,distance:0,points:[{point,distance:0}]}]]);
    for(let x=-limit;x<=limit;x+=.5)for(let y=-limit;y<=limit;y+=.5){
      const distance=Math.hypot(x,y);
      if(distance>limit)continue;
      const option=[point[0]+x,point[1]+y];
      const [points,label]=score(...option);
      if(!choices.has(label))choices.set(label,{point:option,distance,points:[]});
      const entry=choices.get(label);entry.points.push({point:option,distance});
      if(distance<entry.distance)Object.assign(entry,{point:option,distance});
    }
    // At crossings and on unusual boards, all plausible fields must have a usable sample.
    if(choices.size<2||[...choices.keys()].some(label=>!colors.has(label)))return point;
    const votes=new Map();
    for(const [dx,dy] of [[0,0],[-1,0],[1,0],[0,-1],[0,1]]){
      const color=boardColor(image,width,height,tip[0]+dx,tip[1]+dy);
      if(!color)continue;
      const matches=[...choices.keys()].map(label=>[label,colorDistance(color,colors.get(label))])
        .sort((a,b)=>a[1]-b[1]);
      const [[label,distance],[,runnerUp]]=matches;
      if(distance<.08&&runnerUp-distance>.055){
        votes.set(label,(votes.get(label)||0)+(dx===0&&dy===0?2:1));
      }
    }
    for(const [label,count] of votes){
      if(label!==original[1]&&count>=4){
        // A strong colour vote supports the interior of this physical bed,
        // not a point exactly on the nearest mathematical wire. Stay within
        // the original measured uncertainty and no more than 1 mm deeper.
        const entry=choices.get(label);
        return entry.points.filter(p=>p.distance<=entry.distance+1)
          .sort((a,b)=>Math.min(1,wireDistance(...b.point))-Math.min(1,wireDistance(...a.point))||a.distance-b.distance)[0].point;
      }
    }
    return point;
  }
  // Component results are copied before posting to the camera. Keep the queue
  // inside the worker instead of allocating a full image for every search.
  let todo=new Int32Array(0);
  function regions(change,width,height,threshold,minPixels) {
    if(todo.length<change.length)todo=new Int32Array(change.length);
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
  function findDart(change,width,height,threshold,direction,options={}) {
    const minPixels=options.minPixels??22;
    const minLength=options.minLength??12;
    const novel=options.novel;
    const tracks=options.tracks||[];
    const components=regions(change,width,height,threshold,novel?4:minPixels);
    const fits=components.map(pixels=>componentTip(pixels,width,direction,{...options,minLength:novel?5:minLength})).filter(Boolean);
    let best=null, bestQuality=-Infinity;
    for(const shape of fits){
      const full=shape.pixels.length>=minPixels && shape.length>=minLength;
      if(!novel && !full)continue;
      if(novel && shape.frontWidth>Math.max(7,shape.length*.38))continue;
      const continuation=full && novel ? fits.filter(part=>{
        if(part===shape || part.width>Math.max(5,shape.frontWidth) || part.length>shape.length*.7)return false;
        const [along,across]=positionAlong(part.point,shape);
        const alignment=part.axis[0]*shape.axis[0]+part.axis[1]*shape.axis[1];
        return along>=2 && along<=Math.min(24,shape.length*.7) && Math.abs(across)<=Math.max(3,shape.frontWidth*.55) && alignment>.65 &&
          freshFront(part,novel,width);
      }).sort((a,b)=>positionAlong(b.point,shape)[0]-positionAlong(a.point,shape)[0])[0] : null;
      const combined=continuation?{...shape,...continuation,length:shape.length+positionAlong(continuation.point,shape)[0],
        pixels:[...shape.pixels,...continuation.pixels]}:shape;
      const narrowExtension=!full && novel && tracks.some(track=>nearTrackedTip(combined,track));
      if(!full && !narrowExtension)continue;
      if(novel && !freshFront(combined,novel,width))continue;
      const observation=narrowExtension?{...combined,partial:true}:hiddenTip(combined,tracks)||combined;
      if(options.accept && !options.accept(observation))continue;
      const quality=combined.length+Math.sqrt(combined.pixels.length)-combined.frontWidth*2;
      if(quality>bestQuality){best=observation;bestQuality=quality;}
    }
    if(best||!novel||!tracks.length)return best;

    // At an overlap, the new shaft can share a component with pixels that
    // moved on the old dart. Look again using only newly covered pixels.
    const novelMask=Uint8Array.from(novel,v=>v?threshold:0);
    let hidden=null;
    for(const pixels of regions(novelMask,width,height,threshold,7)){
      const part=componentTip(pixels,width,direction,{minLength:6,ratio:4,alignment:options.alignment});
      if(!part)continue;
      if(tracks.some(track=>nearTrackedTip(part,track))){
        const observation={...part,partial:true};
        if(options.accept&&!options.accept(observation))continue;
        const quality=part.length+Math.sqrt(pixels.length)-part.frontWidth*2;
        if(quality>bestQuality){best=observation;bestQuality=quality;}
      }else if(!hidden||part.length>hidden.length){
        const observation=hiddenTip(part,tracks);
        if(observation&&(!options.accept||options.accept(observation)))hidden=observation;
      }
    }
    return best||hidden;
  }
  function hiddenTip(part,tracks){
    if(part.pixels.length<14||part.length<11||part.frontWidth>Math.max(4,part.length*.35))return null;
    let best=null,lowest=Infinity;
    for(const track of tracks){
      if(track.displaced||track.shaftOnly)continue;
      const [along,across]=positionAlong(part.point,track);
      const alignment=part.axis[0]*track.axis[0]+part.axis[1]*track.axis[1];
      if(alignment<.8||along> -5||along< -Math.min(32,track.length*.65)||
        Math.abs(across)<3||Math.abs(across)>Math.max(10,track.frontWidth*1.6))continue;
      const gap=-along/alignment;
      const lengthGap=track.length-part.length;
      const advance=lengthGap>0&&Math.abs(lengthGap-gap)<6 ? .75*gap+.25*lengthGap:gap;
      const cost=Math.abs(across)+20*(1-alignment)+.2*Math.abs(lengthGap-gap);
      if(cost>=lowest)continue;
      lowest=cost;
      const point=part.point.map((value,i)=>value+advance*part.axis[i]);
      best={...part,point,visibleEnd:part.point,partial:true,shaftOnly:true};
    }
    return best;
  }
  function nearTrackedTip(shape,track){
    const [along,across]=positionAlong(shape.point,track);
    const axisMatch=shape.axis[0]*track.axis[0]+shape.axis[1]*track.axis[1];
    return shape.pixels.length>=7&&shape.length>=6&&shape.frontWidth<=Math.max(3,shape.length*.3)&&
      Math.hypot(along,across)>=2.5&&along>=-Math.min(10,track.length*.25)&&along<=24&&
      Math.abs(across)<=Math.max(10,track.frontWidth*2)&&axisMatch>.7;
  }
  function positionAlong(point,shape){
    const dx=point[0]-shape.point[0],dy=point[1]-shape.point[1];
    const [ux,uy]=shape.axis;
    return [dx*ux+dy*uy,-dx*uy+dy*ux];
  }
  function freshFront(shape,novel,width){
    let front=0,fresh=0;
    for(const i of shape.pixels){
      const [along]=positionAlong([i%width,Math.floor(i/width)],shape);
      if(along>=-Math.min(7,shape.length*.36)){
        front++;
        if(novel[i])fresh++;
      }
    }
    return fresh>=Math.max(3,front*.34);
  }
  function tip(change,width,height,threshold,direction,options={}) {
    const shape=findDart(change,width,height,threshold,direction,options);
    if(shape){options.onComponent?.(shape.pixels);return shape.point;}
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
    const lateral=[],tipPixels=[];
    let bodyLow=Infinity,bodyHigh=-Infinity;
    let front=-Infinity;
    for(const p of points){
      const dx=p%width-x,dy=Math.floor(p/width)-y;
      const along=dx*ux+dy*uy;
      const across=-dx*uy+dy*ux;
      bodyLow=Math.min(bodyLow,across);bodyHigh=Math.max(bodyHigh,across);
      if(along>=edge-Math.min(5,(edge-tail)*.19)){
        lateral.push(across);
        front=Math.max(front,along);
        tipPixels.push([along,across]);
      }
    }
    lateral.sort((a,b)=>a-b);
    const offset=lateral[Math.floor(lateral.length/2)];
    const q=fraction=>lateral[Math.floor((lateral.length-1)*fraction)];
    const frontWidth=q(.94)-q(.06)+1;
    const supported=tipPixels.filter(([,across])=>Math.abs(across-offset)<=Math.max(1.25,frontWidth*.31));
    if(supported.length>=2)front=Math.max(...supported.map(([along])=>along));
    const atTip=supported.filter(([along])=>along>=front-1.6).map(([,across])=>across).sort((a,b)=>a-b);
    const tipOffset=atTip.length?atTip[Math.floor((atTip.length-1)/2)]:offset;
    return {point:[x+front*ux-tipOffset*uy,y+front*uy+tipOffset*ux],axis:[ux,uy],length:edge-tail,
      frontWidth,width:bodyHigh-bodyLow+1,pixels:points};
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
  // The same shape search is used in the worker and as a temporary fallback
  // if the browser suspends or cannot restart workers.
  function createFrameSearch(){
    let retryMask,retryNovel;
    return function searchFrame(change,width,height,threshold,direction,options){
    // Ignore isolated compression speckles without erasing thin dart tips.
    for(let i=width+1;i<change.length-width-1;i++){
      if(change[i]<threshold)continue;
      if(change[i-1]<threshold&&change[i+1]<threshold&&
        change[i-width]<threshold&&change[i+width]<threshold&&
        change[i-width-1]<threshold&&change[i-width+1]<threshold&&
        change[i+width-1]<threshold&&change[i+width+1]<threshold)change[i]=0;
    }
    const retry=threshold<24&&change.length===width*height;
    if(retry){
      if(retryMask?.length!==change.length){
        retryMask=new Uint8Array(change.length);
        retryNovel=new Uint8Array(change.length);
      }
      retryMask.set(change);
      retryNovel.set(options.novel);
    }
    const settings={...options,
      accept:shape=>!options.tracks.some(dart=>{
        if(!dart.displaced)return false;
        const [along,across]=positionAlong(shape.point,dart);
        if(Math.hypot(along,across)<=(shape.partial?7:3.5)){
          // A slight displacement of an old shaft is not another hit.
          // An independent long, thin fresh segment may be a new occluded dart.
          const fresh=shape.pixels.reduce((n,i)=>n+Number(Boolean(options.novel[i])),0);
          return !(shape.partial&&shape.length>=12&&fresh>=Math.max(9,shape.pixels.length*.72)&&Math.abs(across)>=2.5);
        }
        return along < -Math.max(7,dart.length*.18) && along >= -dart.length-7 &&
          Math.abs(across)<=Math.max(8,dart.frontWidth*2);
      })
    };
    let shape=findDart(change,width,height,threshold,direction,settings);
    if(!shape&&retry){
      // A low contrast halo can join a thin shaft to an unrelated component.
      shape=findDart(retryMask,width,height,24,direction,{...settings,novel:retryNovel});
      if(shape)shape.recovered=true;
    }
    return {shape,change,novel:options.novel};
    };
  }
  const api={calibrate,fitBoard,wireDistance,score,fieldLikelihoods,readBoardColors,checkHitColor,tip,findDart,positionAlong,createFrameSearch,initial,put,next};
  if(typeof module!=='undefined') module.exports=api;
  else root.Darts=api;
})(globalThis);

