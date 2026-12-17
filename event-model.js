'use strict';
(function(root){
  const trained={"coefficients": [0.31740087655437277, 1.415153515634279, -0.6247521406810684, 1.0229357562170012, 0.8424624999666785], "bias": -2.8833008308018786, "bins": [[0, 89], [13, 34], [71, 73]]};
  // A positive here denotes a persistent physical change in the local patch.
  // Field agreement is evaluated separately, conditional on a tip having been found.
  function evaluate(before,after,width,height,point){
    const [x,y]=point.map(Math.round);
    if(x<16||y<16||x+16>=width||y+16>=height)return null;
    const offsets=[[],[],[]];
    for(let i=-16;i<=16;i+=4)for(let j=-16;j<=16;j+=4){
      const k=4*((y+i)*width+x+j);
      for(let c=0;c<3;c++)offsets[c].push(after[k+c]-before[k+c]);
    }
    const offset=offsets.map(row=>row.sort((a,b)=>a-b)[40]);
    const counts=[0,0,0,0,offset.reduce((sum,v)=>sum+Math.abs(v),0)];
    for(let i=-15;i<=15;i++)for(let j=-15;j<=15;j++){
      const k=4*((y+i)*width+x+j);
      const r=after[k]-offset[0],g=after[k+1]-offset[1],b=after[k+2]-offset[2];
      let v=Infinity;
      for(const p of [k,k-4,k+4,k-width*4,k+width*4]){
        v=Math.min(v,Math.max(Math.abs(r-before[p]),Math.abs(g-before[p+1]),Math.abs(b-before[p+2])));
      }
      if(v>24)counts[0]++;
      if(v>60)counts[1]++;
      if(v>20){
        const dr=r-before[k],dg=g-before[k+1],db=b-before[k+2];
        const max=Math.max(dr,dg,db);
        if(max-Math.min(dr,dg,db)>28)counts[2]++;
        if(max>32)counts[3]++;
      }
    }
    const logit=counts.reduce((sum,n,i)=>sum+trained.coefficients[i]*Math.log1p(n),trained.bias);
    const score=1/(1+Math.exp(-logit));
    const bin=score<.25?0:score<.75?1:2;
    return {bin,observed:trained.bins[bin]};
  }
  function rates(evidence){
    const [positive,total]=trained.bins[evidence.bin];
    const fields=evidence.partial?'Spitze verdeckt':evidence.near?'Feld 6/9':'Feld 11/14';
    return 'Neuer Dart '+positive+'/'+total+' · '+fields;
  }
  root.DartEventModel={evaluate,rates};
})(globalThis);
