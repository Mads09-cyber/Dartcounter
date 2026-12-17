'use strict';
(function(root){
  // Logistic ranker fitted on annotated before/after frames from the original and new training clips.
  const coefficients=[-2.15721732,-1.77145081,-0.31232463,-0.34480567,0.29091273,-0.6840863,0.66245741,0.00230017,-0.91473927,4.51381344,-0.52219386,-0.35516155,2.51481278,0.19562102,0.01476653,0.2168511,0.3910182,0.25815822,-1.34499312,0.10595423,-0.25479745,-2.58455005,-1.12059497,-2.0967883,-1.7825851,-0.68887188];
  const intercept=1.19309355;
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

  function suggest(before,after,width,height,tip,axis,map){
    const board=map(...tip);
    const scale=(dx,dy)=>{
      const p=map(tip[0]+dx,tip[1]+dy);
      return Math.hypot(p[0]-board[0],p[1]-board[1]);
    };
    const [u,v]=axis;
    const along=scale(u,v), across=scale(-v,u);
    if(!(along>=.15&&along<=5&&across>=.15&&across<=5))return null;
    const signal=(x,y)=>{
      x=Math.round(x);y=Math.round(y);
      if(x<0||x>=width||y<0||y>=height)return 0;
      const i=4*(y*width+x);
      return Math.min(1,Math.max(
        Math.abs(after[i]-before[i]),Math.abs(after[i+1]-before[i+1]),
        Math.abs(after[i+2]-before[i+2]))/75);
    };
    const candidates=tipCandidates(tip,axis,along,across,signal);
    let best=null, bestScore=-Infinity;
    for(const candidate of candidates){
      const offset=Math.abs(candidate.a)+Math.abs(candidate.b);
      const logit=candidate.values.reduce((sum,value,i)=>sum+coefficients[i]*value,intercept);
      const score=1/(1+Math.exp(-logit))-penalty*offset;
      if(score>bestScore){bestScore=score;best=candidate;}
    }
    return best?map(best.x,best.y):null;
  }
  if(typeof module==='object')module.exports={suggest};
  else root.DartTipModel={suggest};
})(globalThis);
