'use strict';
// Recover a planar homography from the bull and two concentric coloured rings.
// All coordinates refer to the unmirrored stream, not CSS display pixels.
(function(root){
 const TAU=2*Math.PI, step=TAU/20;
 const ray=(a,r)=>[Math.sin(a)*r,-Math.cos(a)*r];
 const median=x=>x.sort((a,b)=>a-b)[x.length>>1];
 const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 const fail=()=>{throw Error('Ringe nicht eindeutig. Ganze Scheibe zeigen oder manuell markieren.')};
 function solve(pairs,n){
   const m=Array.from({length:n},()=>new Float64Array(n+1));
   for(const [row,y] of pairs)for(let i=0;i<n;i++){
     for(let j=0;j<n;j++)m[i][j]+=row[i]*row[j];
     m[i][n]+=row[i]*y;
   }
   for(let i=0;i<n;i++){
     let p=i;for(let j=i+1;j<n;j++)if(Math.abs(m[j][i])>Math.abs(m[p][i]))p=j;
     [m[p],m[i]]=[m[i],m[p]];
     const d=m[i][i];if(Math.abs(d)<1e-10)fail();
     for(let j=i;j<=n;j++)m[i][j]/=d;
     for(let k=0;k<n;k++)if(k!==i){
       const f=m[k][i];for(let j=i;j<=n;j++)m[k][j]-=f*m[i][j];
     }
   }
   return m.map(r=>r[n]);
 }
 function mask(data,w,h,greenRatio,tolerant=false){
   const a=new Int8Array(w*h);
   for(let i=0;i<a.length;i++){
     const r=data[4*i],g=data[4*i+1],b=data[4*i+2];
     if(tolerant?r-g>Math.max(9,(r+g)*.055)&&r>b+8&&g-b<(r-g)*1.25&&r>42:r>g*1.27+8&&r>b*1.12+5&&r>50)a[i]=1;
     else if(tolerant?g-r>Math.max(8,(g+r)*.045)&&g>=b*.91&&g>37:g>r*1.17+8&&g>b*greenRatio+3&&g>42)a[i]=-1;
   }
   return a;
 }
 function bulls(m,w,h,tolerant=false){
   const q=new Int32Array(m.length),seen=new Uint8Array(m.length),out=[];
   for(let i=0;i<m.length;i++){
     if(seen[i]||m[i]!==1)continue;
     let count=1,x=0,y=0,l=w,r=0,t=h,b=0;seen[i]=1;q[0]=i;
     for(let j=0;j<count;j++){
       const k=q[j],u=k%w,v=(k/w)|0;
       x+=u;y+=v;l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
       for(const next of [u>0?k-1:-1,u<w-1?k+1:-1,k-w,k+w])if(next>=0&&next<m.length&&m[next]===1&&!seen[next]){seen[next]=1;q[count++]=next}
     }
     if(count<(tolerant?4:6)||count>w*h*.01||count<.36*(r-l+1)*(b-t+1))continue;
     x/=count;y/=count;
     if(Math.min(x,w-x,y,h-y)<w*.04)continue;
     let hits=0;
     for(let j=0;j<32;j++){
       const a=j*TAU/32;
       for(let s=.65;s<=1.35;s+=.14){
         const u=Math.round(x+(r-l+1)*s*Math.cos(a)),v=Math.round(y+(b-t+1)*s*Math.sin(a));
         if(u>=0&&u<w&&v>=0&&v<h&&m[v*w+u]===-1){hits++;break}
       }
     }
     if(hits>=(tolerant?9:13))out.push({x,y,hits,count});
   }
   return out.sort((a,b)=>b.hits-a.hits||b.count-a.count).slice(0,4)
 }
 function initial(m,w,h,bull){
   const {x:cx,y:cy}=bull,scale=Math.min(w,h);
   const coords=[];
   for(let j=0;j<540;j++){
     const a=j*TAU/540,dx=Math.sin(a),dy=-Math.cos(a);
     let last=0,start=0;const runs=[];
     for(let d=Math.max(9,scale*.035)|0;d<Math.max(w,h);d++){
       const x=Math.round(cx+d*dx),y=Math.round(cy+d*dy);
       if(x<0||y<0||x>=w||y>=h)break;
       const v=m[y*w+x];if(v===last)continue;
       if(last&&d-start>=2)runs.push({s:last,r:(start+d-1)/2,width:d-start});
       last=v;start=d;
     }
     let best,qual=0;
     for(const u of runs)for(const v of runs){
       const z=u.r/v.r;
       if(u.s!==v.s||z<.45||z>.79||v.r<scale*.1||v.width/v.r>.17)continue;
       const k=Math.min(u.width,v.width)/(1+5*Math.abs(z-.62));
       if(k>qual){best=v;qual=k}
     }
     if(best)coords.push([best.r*dx/scale,best.r*dy/scale,best.s]);
   }
   if(coords.length<145)fail();
   let kept=coords,coeff;
   for(const tol of [.26,.12,.065,.045]){
     coeff=solve(kept.map(([x,y])=>[[x*x,2*x*y,y*y,2*x,2*y],1]),5);
     const [a,b,c,u,v]=coeff;
     kept=coords.filter(([x,y])=>Math.abs(a*x*x+2*b*x*y+c*y*y+2*u*x+2*v*y-1)<tol);
     if(kept.length<120)fail()
   }
   const [a,b,c,u,v]=coeff,A=Math.sqrt(a+u*u),B=(b+u*v)/A,C=Math.sqrt(c+v*v-B*B);
   if(!(A>0&&C>0))fail();
   let real=0,imag=0;
   for(const [x,y,s] of kept){
     const phi=10*Math.atan2(A*x+B*y,-C*y);
     real+=s*Math.cos(phi);imag+=s*Math.sin(phi)
   }
   if(Math.hypot(real,imag)<.27*kept.length)fail();
   const angle=Math.atan2(imag,real)/10;
   function project(x,y){
     const U=(x*Math.cos(angle)-y*Math.sin(angle))/166,V=(x*Math.sin(angle)+y*Math.cos(angle))/166;
     const Y=V/C,X=(U-B*Y)/A,k=scale/(1+u*X+v*Y);
     return [cx+X*k,cy+Y*k];
   }
   return project;
 }
 function inspect(m,w,h,project,final){
   const at=(a,r)=>{
     const [x,y]=project(...ray(a,r)).map(Math.round);
     return x<0||x>=w||y<0||y>=h?0:m[y*w+x];
   };
   const rows=[],intersections=[];
   let error=0;
   for(let i=0;i<20;i++)for(const r of [103,166]){
     const sign=i%2?-1:1,center=step*i;
     const low=[],high=[];
     for(let j=-5;j<=5;j++){
       const a=center+j*.024,hits=[];
       for(let k=-8;k<=8;k+=.25)if(at(a,r+k)===sign)hits.push(k);
       if(hits.length<10||hits.length>48||hits.at(-1)-hits[0]>12)continue;
       low.push(hits[0]);high.push(hits.at(-1));
     }
     if(low.length>=5){
       const dr=(median(low)+median(high))/2;
       if(Math.abs(dr)<5)rows.push({r,a:center,dr,axis:0});
     }
     const a=center+step/2,shifts=[];
     for(let d=-2;d<=2;d++){
       let from=null,to=null;
       for(let k=-8;k<=8;k+=.25){
         const col=at(a+k/r,r+d);
         if(col===sign)from=k;
         if(col===-sign&&to===null)to=k;
       }
       if(from!=null&&to!=null&&to>=from&&to-from<7)shifts.push((from+to)/2);
     }
     if(shifts.length>=3){
       const ds=median(shifts);
       if(Math.abs(ds)<5){
         rows.push({r,a,dr:ds,axis:1});
         if(low.length>=5)for(const rr of [r-4,r+4])intersections.push(ray(a,rr));
       }
     }
   }
   if(rows.filter(q=>q.axis===1).length<19||rows.filter(q=>!q.axis).length<(final?24:18))fail();
   // Normal equations for small projective updates in board space. Each
   // ring constrains radius; colour transitions independently constrain angle.
   const pairs=[];
   for(const {a,r,axis,dr} of rows){
     const [x,y]=ray(a,r/170),[u,v]=ray(a+axis*Math.PI/2,1),p=x*u+y*v;
     const weight=1/Math.sqrt(1+(dr/2)**2);
     pairs.push([[x*u,y*u,u,x*v,y*v,v,-x*p,-y*p].map(t=>t*weight),dr*weight]);
     error+=dr*dr;
   }
   const [a,b,c,d,e,f,g,k]=solve(pairs,8);
   const adjust=(x,y)=>{
     const u=x/170,v=y/170,q=1+(g*u+k*v)/170;
     return project((x+a*u+b*v+c)/q,(y+d*u+e*v+f)/q)
   };
   const rms=Math.sqrt(error/rows.length);
   return {adjust,rms,count:intersections.length+1,rows:rows.length};
 }
 function rotated(project,offset){
   const c=Math.cos(offset*step),s=Math.sin(offset*step);
   return (x,y)=>project(c*x-s*y,s*x+c*y);
 }
 function measure(data,w,h,ratio,tolerant=false){
   if(data?.length!==4*w*h||Math.min(w,h)<120)fail();
   const m=mask(data,w,h,ratio,tolerant),centers=bulls(m,w,h,tolerant);
   let best=null;
   for(const bull of centers)try{
     let project=initial(m,w,h,bull),report;
     for(let pass=0;pass<4;pass++){
       report=inspect(m,w,h,project,pass===3);
       if(pass<3)project=report.adjust;
     }
     const {rms,count,rows}=report;
     if(!(rms<2.1&&count>=35))continue;
     const center=project(0,0);
     if(distance(center,[bull.x,bull.y])>Math.max(3,Math.sqrt(bull.count)*.55))continue;
     const up=Array.from({length:10},(_,i)=>i*2).sort((a,b)=>{
       const score=i=>{const [x,y]=project(...ray(i*step,166));return (y-center[1])/distance(center,[x,y])};
       return score(a)-score(b);
     })[0];
     project=rotated(project,up);
     const edge=Array.from({length:80},(_,i)=>project(...ray(i*TAU/80,170)));
     if(!edge.every(([x,y])=>x>=1&&y>=1&&x<w-1&&y<h-1))continue;
     if(Math.min(...edge.slice(0,40).map((p,i)=>distance(p,edge[i+40])))<105)continue;
     if(!best||rows>best.rows)best={project,rms,count,rows};
   }catch{}
   if(!best)fail();
   const points=(offset=0)=>{
     const f=rotated(best.project,offset);
     return [...[170,107].flatMap(r=>[0,5,10,15].map(i=>f(...ray((i+.5)*step,r)))),f(0,0)];
   };
   return {points,count:best.count,rms:best.rms};
 }
 function detect(data,w,h){
   // Try a more tolerant colour mask for a cold, strongly lit board only
   // if strict detection failed. Keep the final geometric checks unchanged.
   try{return measure(data,w,h,1.01)}
   catch{try{return measure(data,w,h,.95)}catch{return measure(data,w,h,.91,true)}}
 }
 const api={detect};if(typeof module==='object')module.exports=api;else root.FrogAutoBoard=api;
})(globalThis);
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
  self.onmessage=({data:{image,w,h}})=>{
    try{
      const info=FrogAutoBoard.detect(image,w,h);
      self.postMessage({sets:Array.from({length:20},(_,i)=>info.points(i)),count:info.count,rms:info.rms});
    }catch(error){self.postMessage({error:error.message})}
  };
}

