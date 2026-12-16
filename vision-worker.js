'use strict';
// Heavy connected-component search stays off the browser UI thread.
importScripts('vision.js?v=15.4');
self.onmessage=({data})=>{
  const {request,change,width,height,threshold,direction,options,trackMotion}=data;
  try{
    const shape=Darts.findDart(change,width,height,threshold,direction,{...options,
      accept:shape=>!trackMotion.some(dart=>{
        const [along,across]=Darts.positionAlong(shape.point,dart);
        return along < -Math.max(7,dart.length*.18) && along >= -dart.length-7 &&
          Math.abs(across)<=Math.max(8,dart.frontWidth*2) && dart.displaced;
      })
    });
    const transfers=[change.buffer,options.novel.buffer];
    if(ArrayBuffer.isView(shape?.pixels))transfers.push(shape.pixels.buffer);
    self.postMessage({request,shape,change,novel:options.novel},transfers);
  }catch(error){self.postMessage({request,error:String(error.message||error)});}
};
