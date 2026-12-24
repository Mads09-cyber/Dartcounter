'use strict';
// Heavy connected-component search stays off the browser UI thread.
importScripts('vision.js?v=25.0');
let retryMask,retryNovel;
self.onmessage=({data})=>{
  const {request,change,width,height,threshold,direction,options}=data;
  try{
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
        const [along,across]=Darts.positionAlong(shape.point,dart);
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
    let shape=Darts.findDart(change,width,height,threshold,direction,settings);
    if(!shape&&retry){
      // A low contrast halo can join a thin shaft to an unrelated component.
      shape=Darts.findDart(retryMask,width,height,24,direction,{...settings,novel:retryNovel});
      if(shape)shape.recovered=true;
    }
    const transfers=[change.buffer,options.novel.buffer];
    if(ArrayBuffer.isView(shape?.pixels))transfers.push(shape.pixels.buffer);
    self.postMessage({request,shape,change,novel:options.novel},transfers);
  }catch(error){self.postMessage({request,error:String(error.message||error)});}
};

