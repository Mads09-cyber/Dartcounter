'use strict';
// Board-space likelihoods. These are geometric weights, not measured success rates.
(function(root){
 const D=typeof module==='object'?require('./vision.js'):root.Darts;
 const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 const field=p=>{const [n,l]=D.score(...p);return n===0?'0':n===25?'25':l};
 const clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
 function valid(v){
   return !!v&&Array.isArray(v.center)&&v.center.length===2&&v.center.every(Number.isFinite)&&Math.hypot(...v.center)<=195&&
     ['angle','along','across','cover','cap'].every(k=>Number.isFinite(v[k]))&&Math.abs(v.angle)<=3.15&&
     v.along>=.35&&v.along<=25&&v.across>=.35&&v.across<=15&&v.cover>=0&&v.cover<=1&&v.cap>=0&&v.cap<=1;
 }
 function clean(v){
   if(!valid(v))return null;
   const {angle,along,across,cover,cap}=v;
   return {center:v.center.slice(),angle,along,across,cover,cap};
 }
 function estimate({shape,stable,map,tracks,margin,scatter,weak,base,deep,uncertainty}){
   const [u,v]=shape.axis;
   const from=shape.visibleEnd||stable, a=map(...from),b=map(from[0]+u,from[1]+v);
   const mm=dist(a,b);if(!(mm>=.1&&mm<=6))return null;
   const angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
   // Treat a shaft ending on a previous dart as censored evidence. Match
   // apparent body lengths only when direction, overlap and scale agree.
   let extra=0,cover=shape.shaftOnly ? .82 : shape.partial ? .42 : 0;
   let best=Infinity,spread=0;
   for(const old of tracks){
     if(old.displaced||old.shaftOnly||old.length<20)continue;
     const alignment=u*old.axis[0]+v*old.axis[1];
     const [long,side]=D.positionAlong(from,old);
     if(alignment<.72||long>1||long< -old.length*.78)continue;
     const missing=old.length-shape.length;
     if(missing<2||missing*mm>36||missing>old.length*.51)continue;
     const contact=Math.abs(side);
     if(contact>Math.max(9,old.frontWidth*1.8))continue;
     const rel=Math.abs(u*old.axis[1]-v*old.axis[0]);
     const cost=contact+9*(1-alignment);
     if(cost>=best)continue;
     if(!shape.shaftOnly&&!shape.partial&&(shape.frontWidth<2.1||contact>7||missing<4||rel<.08))continue;
     best=cost;
     const limit=Math.min(32,old.length*.5,12/Math.max(.16,rel));
     const loss=clamp(missing,0,limit);
     extra=loss;spread=clamp((1.7+.24*loss+.08*old.length*(1-alignment))*mm,1.3,14);
     cover=Math.max(cover,clamp(.24+loss/old.length,.24,.8));
   }
   let center=base.slice();
   if(extra>0){
     const n=map(from[0]+extra*u,from[1]+extra*v);
     if(n.every(Number.isFinite)&&Math.hypot(...n)<=190){
       const w=shape.shaftOnly ? .65 : shape.partial ? .75 : .62;
       center=center.map((t,i)=>t*(1-w)+n[i]*w);
     }
   }
   const partial=cover>0;
   const s=Math.hypot(.46,scatter,uncertainty,mm*.55);
   const along=clamp(Math.max(s,margin*.43,spread,shape.shaftOnly?4:partial?1.8:0),.5,20);
   const across=clamp(Math.max(s*.83,margin*.29,partial?1.1:0),.45,12);
   if(deep&&partial&&dist(deep.point,center)<Math.min(4,along)&&deep.conf>.85){
     center=center.map((z,i)=>z*.85+.15*deep.point[i]);
   }
   const cap=weak ? .49 : shape.recovered ? .57 : shape.shaftOnly ? .75 : partial ? .87 : 1;
   return clean({center,angle,along,across,cover,cap});
 }
 function distribution(v){
   const map=new Map(),c=Math.cos(v.angle),s=Math.sin(v.angle);
   let total=0;
   for(let i=-12;i<=12;i++)for(let j=-12;j<=12;j++){
     const x=i/4,y=j/4;if(x*x+y*y>9)continue;
     const point=[v.center[0]+c*x*v.along-s*y*v.across,v.center[1]+s*x*v.along+c*y*v.across];
     if(Math.hypot(...point)>190)continue;
     const label=field(point),weight=Math.exp(-.5*(x*x+y*y));
     let row=map.get(label);
     if(!row){row={label,weight:0,best:0};map.set(label,row)}
     row.weight+=weight;total+=weight;
     if(weight>row.best){row.point=point;row.best=weight}
   }
   return [...map.values()].sort((a,b)=>b.weight-a.weight).map(r=>({label:r.label,point:r.point,share:r.weight/total}));
 }
 function matrix(v){
   const c=Math.cos(v.angle),s=Math.sin(v.angle),a=1/v.along**2,b=1/v.across**2;
   return [c*c*a+s*s*b,c*s*(a-b),s*s*a+c*c*b];
 }
 function combine(a,b){
   const A=matrix(a),B=matrix(b);
   const [xx,xy,yy]=A.map((v,i)=>v+B[i]),det=xx*yy-xy*xy;
   const rhs=(m,p)=>[m[0]*p[0]+m[1]*p[1],m[1]*p[0]+m[2]*p[1]];
   const r=rhs(A,a.center),t=rhs(B,b.center);
   const center=[(yy*(r[0]+t[0])-xy*(r[1]+t[1]))/det,(xx*(r[1]+t[1])-xy*(r[0]+t[0]))/det];
   const diff=Math.hypot(xx-yy,2*xy);
   const cost=(v,m)=>{
     const x=center[0]-v.center[0],y=center[1]-v.center[1];
     return m[0]*x*x+2*m[1]*x*y+m[2]*y*y;
   };
   if(!(cost(a,A)+cost(b,B)<12)||Math.hypot(...center)>190)return null;
   // A common calibration floor prevents two views producing false certainty.
   return {center,angle:.5*Math.atan2(2*xy,xx-yy)+Math.PI/2,
     along:Math.hypot(.5,Math.sqrt(2/(xx+yy-diff))),across:Math.hypot(.5,Math.sqrt(2/(xx+yy+diff))),
     cover:Math.min(a.cover,b.cover),cap:Math.min(a.cap,b.cap)<.55?Math.max(a.cap,b.cap):Math.min(1,Math.max(a.cap,b.cap)+.06)};
 }
 function grade(v,options){
   if(!options.length)return 0;
   return Math.min(v.cap,options[0].share);
 }
 function resolve(first,second){
   const a=first.cloud,b=second?.cloud;
   if(!valid(a)||second&&!valid(b))return null;
   let chosen=first,v=a,conflict=false,joint=false;
   if(second){
     const quality=q=>q.cap/((1+q.cover)*Math.sqrt(q.along*q.across));
     chosen=quality(b)>quality(a)?second:first;
     const other=chosen===first?second:first;
     v=chosen.cloud;
     const both=combine(a,b);
     if(!both){
       conflict=!(!chosen.partial&&other.partial&&!chosen.confirmation&&v.cap>.9);
     }else if(!chosen.partial&&other.partial&&!chosen.confirmation){
       // A clearly visible tip prevails over a length-based guess.
     }else if(Math.min(a.cap,b.cap)>=.55){
       v=both;joint=true;
     }
   }
   const options=distribution(v);
   if(!options.length)return null;
   let top=options[0],certainty=grade(v,options);
   if(conflict)certainty=Math.min(certainty,.49);
   // A narrow distribution alone cannot override ambiguous image evidence.
   if(!joint&&chosen.confirmation)certainty=Math.min(certainty,.59);
   if(joint&&first.label!==second.label&&(!first.partial&&!second.partial||certainty<.8))
     certainty=Math.min(certainty,.59);
   if(!joint&&!chosen.partial){
     const original=options.find(o=>o.label===chosen.label);
     if(original){top=original;certainty=Math.min(certainty,original.share)}
   }
   const point=top.label===chosen.label&&!joint&&!chosen.partial?chosen.point:
     field(v.center)===top.label?v.center:top.point;
   // Do not display a spurious 100% in a conflict. Show the alternatives
   // from both cameras and keep an uncertain shot in the review queue.
   const other=chosen===first?second:first;
   if(second&&other.partial&&!chosen.partial&&D.wireDistance(...chosen.point)<=chosen.error){
     const alternative=distribution(other.cloud)[0];
     if(alternative&&alternative.label!==top.label&&alternative.share>=.6)conflict=true;
   }
   if(second&&joint&&first.confirmation&&second.confirmation&&
     (first.partial!==second.partial||first.label!==second.label))conflict=true;
   if(!second&&chosen.modelLabel&&chosen.modelLabel!==top.label&&
      D.wireDistance(...chosen.point)<=chosen.error)certainty=Math.min(certainty,.59);
   let allOdds=options.map(({label,share})=>({label,share}));
   let odds=allOdds.slice(0,3);
   if(conflict){
     certainty=Math.min(certainty,.49);
     const votes=new Map();
     for(const cloud of [a,b])for(const entry of distribution(cloud)){
       votes.set(entry.label,(votes.get(entry.label)||0)+entry.share*.5);
     }
     allOdds=[...votes].sort((a,b)=>b[1]-a[1]).map(([label,share])=>({label,share}));
     odds=allOdds.slice(0,3);
   }
   const review=conflict?'Kameras weichen ab':certainty<.6?'Feld offen':certainty<.8?'Nach Aufnahme prüfen':
     v.cover>0?'Spitze teilweise verdeckt':certainty<.95?'Nahe am Draht':chosen.review;
   return {...chosen,point,position:point,cloud:clean(v)||chosen.cloud,label:top.label,odds,allOdds,certainty,joint,review,confirmation:certainty<.6};
 }
 const api={valid,clean,estimate,distribution,combine,resolve,grade};
 if(typeof module==='object')module.exports=api;else root.FrogPrecision=api;
})(globalThis);

