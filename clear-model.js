(function(root){
  // Match a small whole-frame wobble before measuring local objects.
  function features(image,empty,pixels,width,offset){
    function difference(i,j){
      const a=i*4,b=j*4;
      return Math.max(Math.abs(image[a]-empty[b]-offset[0]),
        Math.abs(image[a+1]-empty[b+1]-offset[1]),
        Math.abs(image[a+2]-empty[b+2]-offset[2]));
    }
    const scale=Math.max(1,Math.round(Math.sqrt(pixels.length/42000)));
    const stride=Math.max(1,Math.floor(pixels.length/750));
    let best=Infinity,shift=0;
    for(const direction of [0,1,-1,width,-width,width+1,width-1,1-width,-1-width]){
      const delta=direction*scale;
      let cost=0;
      for(let n=0;n<pixels.length;n+=stride){
        cost+=Math.min(55,difference(pixels[n],pixels[n]+delta)||0);
      }
      if(cost<best){best=cost;shift=delta;}
    }
    const tileSize=24*scale;
    const cols=Math.ceil(width/tileSize);
    const tiles=new Uint16Array(cols*Math.ceil(image.length/4/width/tileSize));
    let dense=0,peak=0,strong=0;
    for(const i of pixels){
      if(scale>1&&((i%width)%scale||Math.floor(i/width)%scale))continue;
      const j=i+shift;
      if(j<=width||j>=image.length/4-width-1||i<=width||i>=image.length/4-width-1)continue;
      const diff=difference(i,j);
      if(diff<36)continue;
      // Ignore wire edges whose original colour is still within one pixel.
      if(difference(i,j-scale)<28||difference(i,j+scale)<28||
        difference(i,j-width*scale)<28||difference(i,j+width*scale)<28)continue;
      let around=0;
      for(const d of [-1,1,width,-width])if(difference(i+d*scale,j+d*scale)>=32)around++;
      if(around<2)continue;
      dense++;
      if(diff<65)continue;
      strong++;
      const tile=Math.floor(i/width/tileSize)*cols+Math.floor(i%width/tileSize);
      peak=Math.max(peak,++tiles[tile]);
    }
    return [Math.log1p(peak),Math.log1p(100*peak/(dense+100)),Math.log1p(strong)];
  }
  const weights=[-2.9245643576307137, -2.783742158344497, 0.2179892074742858];
  const bias=11.154575703433148;
  function free(...args){
    const x=features(...args);
    const logOdds=weights.reduce((sum,w,i)=>sum+w*x[i],bias);
    return logOdds>1.5&&x[0]<Math.log(17)&&x[2]<Math.log(400);
  }
  const model={features,free};
  if(typeof module!=='undefined')module.exports=model;
  else root.DartClearModel=model;
})(globalThis);
