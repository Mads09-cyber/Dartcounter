'use strict';
// Heavy connected-component search stays off the browser UI thread normally.
importScripts('vision.js?v=25.3');
const searchFrame=Darts.createFrameSearch();
self.onmessage=({data})=>{
  const {request,change,width,height,threshold,direction,options}=data;
  try{
    const result=searchFrame(change,width,height,threshold,direction,options);
    const transfers=[result.change.buffer,result.novel.buffer];
    if(ArrayBuffer.isView(result.shape?.pixels))transfers.push(result.shape.pixels.buffer);
    self.postMessage({request,...result},transfers);
  }catch(error){self.postMessage({request,error:String(error.message||error)});}
};
