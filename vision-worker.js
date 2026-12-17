'use strict';
// Heavy connected-component search stays off the browser UI thread.
importScripts('vision.js?v=16.10');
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
    const shape=Darts.findDart(change,width,height,threshold,direction,{...options,
      accept:shape=>!options.tracks.some(dart=>{
        if(!dart.displaced)return false;
        const [along,across]=Darts.positionAlong(shape.point,dart);
        if(Math.hypot(along,across)<=(shape.partial?7:3.5))return true;
        return along < -Math.max(7,dart.length*.18) && along >= -dart.length-7 &&
          Math.abs(across)<=Math.max(8,dart.frontWidth*2);
      })
    });
    const transfers=[change.buffer,options.novel.buffer];
    if(ArrayBuffer.isView(shape?.pixels))transfers.push(shape.pixels.buffer);
    self.postMessage({request,shape,change,novel:options.novel},transfers);
  }catch(error){self.postMessage({request,error:String(error.message||error)});}
};
