(function(root){
  // The frame features are also used by the video replay before fitting.
  function appearance(image,reference,empty,pixels,width){
    let active=0,dense=0,novel=0,samples=0;
    const stride=Math.max(1,Math.floor(pixels.length/3500));
    const deltas=[-2,2,-2*width,2*width];
    const delta=(a,b,i)=>Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
    for(let n=0;n<pixels.length;n+=stride){
      samples++;
      const i=pixels[n]*4;
      if(delta(image,reference,i)<42)continue;
      active++;
      if(delta(empty,reference,i)<22&&delta(image,empty,i)>=42)novel++;
      if(deltas.filter(d=>delta(image,reference,i+d*4)>=42).length>=3)dense++;
    }
    return [active/samples,dense/samples,novel/samples];
  }
  function features(samples){
    const peak=channel=>Math.max(0,...samples.map(row=>row[channel]));
    return [100*peak(0),100*peak(1),100*peak(2),
      100*samples.reduce((total,row)=>total+row[1],0)/Math.max(1,samples.length)];
  }
  const weights=[-1.08252132, -1.09758938, -0.47499822, -0.42372125];
  const bias=12.93284342;
  function probability(samples){
    const x=features(samples);
    return 1/(1+Math.exp(-(bias+weights.reduce((sum,w,i)=>sum+w*x[i],0))));
  }
  const model={appearance,features,probability};
  if(typeof module!=='undefined')module.exports=model;
  else root.DartFallModel=model;
})(globalThis);
