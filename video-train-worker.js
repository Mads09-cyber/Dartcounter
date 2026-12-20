'use strict';
importScripts('vision.js?v=18.1','dart-tip-model.js?v=21.0','video-model.js?v=21.0');
self.onmessage=({data})=>{
  try{self.postMessage({result:FrogVideoModel.fit(data)});}
  catch(error){self.postMessage({error:String(error?.message||error)});}
};
