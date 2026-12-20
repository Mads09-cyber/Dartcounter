'use strict';
(function(root){
  // Fit on clips 2149–2154, tuned on 2156–2158.
  const coefficients=[-2.55188002, -1.6266707, -0.36354368, 0.79985004, 0.26863057, -0.17213438, 0.13603321, 0.14910926, -0.30734776, -0.45401105, 0.66475109, -0.26048948, -0.18259514, 1.10206669, 0.10096197, -0.22269557, 0.73755547, -0.27452557, -0.6263619, 0.39863255, -0.19347625, -0.88221507, -0.5751631, -0.86254661, -1.33949251, -0.03590128];
  const intercept=1.943354267940221;
  const penalty=0.045;
  const limit=6;
  function tipCandidates(point,axis,along,across,signal){
    const [u,v]=axis, points=[];
    function features(x,y,forward,side){
      const sample=(a,b)=>signal(x+u*a/along-v*b/across,y+v*a/along+u*b/across);
      // Compare the thin shaft behind the proposed point with the area ahead of it.
      const values=[Math.abs(forward)/14,Math.abs(side)/5];
      for(const a of [-14,-9,-5,-2,0,2,5,9]){
        const center=sample(a,0);
        const inner=(sample(a,-1.7)+sample(a,1.7))/2;
        const flanks=(sample(a,-4)+sample(a,4))/2;
        values.push(center,(center+inner)/2,(center+inner)/2-flanks);
      }
      return values;
    }
    for(const a of [-5,-3,-1.5,0,1.5,3,5]){
      for(const b of [-5,-3,-1.5,0,1.5,3,5]){
        if(Math.abs(a)+Math.abs(b)>limit)continue;
        const x=point[0]+u*a/along-v*b/across;
        const y=point[1]+v*a/along+u*b/across;
        points.push({x,y,a,b,values:features(x,y,a,b)});
      }
    }
    return points;
  }

  function candidates(before,after,width,height,tip,axis,map){
    const board=map(...tip);
    const scale=(dx,dy)=>{
      const p=map(tip[0]+dx,tip[1]+dy);
      return Math.hypot(p[0]-board[0],p[1]-board[1]);
    };
    const [u,v]=axis;
    const along=scale(u,v), across=scale(-v,u);
    if(!(along>=.15&&along<=5&&across>=.15&&across<=5))return [];
    const signal=(x,y)=>{
      x=Math.round(x);y=Math.round(y);
      if(x<0||x>=width||y<0||y>=height)return 0;
      const i=4*(y*width+x);
      return Math.min(1,Math.max(
        Math.abs(after[i]-before[i]),Math.abs(after[i+1]-before[i+1]),
        Math.abs(after[i+2]-before[i+2]))/75);
    };
    return tipCandidates(tip,axis,along,across,signal).map(candidate=>({
      point:map(candidate.x,candidate.y), values:candidate.values, offset:Math.abs(candidate.a)+Math.abs(candidate.b)
    })).filter(candidate=>candidate.point.every(Number.isFinite));
  }
  function validWeights(weights){
    return Array.isArray(weights)&&weights.length===coefficients.length&&weights.every(v=>Number.isFinite(v)&&Math.abs(v)<=30);
  }
  function choose(list,weights=null){
    if(weights&&!validWeights(weights))return null;
    let best=null, bestScore=-Infinity;
    for(const candidate of list){
      const coeff=weights||coefficients;
      const logit=candidate.values.reduce((sum,value,i)=>sum+coeff[i]*value,intercept);
      const score=weights?logit-.075*candidate.offset:1/(1+Math.exp(-logit))-penalty*candidate.offset;
      if(score>bestScore){bestScore=score;best=candidate;}
    }
    return best?best.point:null;
  }
  function suggest(before,after,width,height,tip,axis,map,weights=null){
    return choose(candidates(before,after,width,height,tip,axis,map),weights);
  }
  const api={suggest,candidates,choose,validWeights,initialWeights:()=>coefficients.slice()};
  if(typeof module==='object')module.exports=api;
  else root.DartTipModel=api;
})(globalThis);
