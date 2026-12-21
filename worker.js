'use strict';
// Dedicated, local DeepDarts-D2 inference. No camera data leaves this worker.
importScripts('ort.wasm.min.js');
ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;
ort.env.wasm.wasmPaths=new URL('./',self.location.href).href;
let session;
const N=800,S=N*N, rgb=new Float32Array(S*3);
function rectify(image,w,h,grid){
  // A 41 x 41 projection grid includes the game's local wire corrections.
  // Normalised double radius is 300 px, with the 20 at the top.
  if(image.length!==4*w*h||grid.length!==3362)throw Error('Ungültiges Bild');
  for(let y=0;y<N;y++){
    const j=Math.floor(y/20), b=(y%20)/20;
    for(let x=0;x<N;x++){
      const k=2*(j*41+Math.floor(x/20)),a=(x%20)/20;
      const X=(grid[k]*(1-a)+grid[k+2]*a)*(1-b)+(grid[k+82]*(1-a)+grid[k+84]*a)*b;
      const Y=(grid[k+1]*(1-a)+grid[k+3]*a)*(1-b)+(grid[k+83]*(1-a)+grid[k+85]*a)*b;
      const dst=y*N+x;
      if(!(X>=0&&X<w-1&&Y>=0&&Y<h-1)){rgb[dst]=rgb[dst+S]=rgb[dst+S*2]=0;continue;}
      const u=X|0,v=Y|0,fx=X-u,fy=Y-v,i=4*(v*w+u),l=i+4*w;
      for(let c=0;c<3;c++)rgb[dst+c*S]=((image[i+c]*(1-fx)+image[i+c+4]*fx)*(1-fy)+(image[l+c]*(1-fx)+image[l+c+4]*fx)*fy)/255;
    }
  }
}
function decode(outputs){
  const found=[];
  for(const name of ['head50','head25']){
    const t=outputs[name],d=t.data;
    for(let i=0;i<d.length;i+=10){
      if(d[i+4]<.15)continue;
      let cls=0;
      for(let j=1;j<5;j++)if(d[i+5+j]>d[i+5+cls])cls=j;
      const conf=d[i+4]*d[i+5+cls];
      if(!(conf>=.15&&conf<=1))continue;
      const point=[(d[i]*800-400)*17/30,(d[i+1]*800-400)*17/30];
      if(Math.hypot(...point)<=195)found.push({point,conf,cls});
    }
  }
  found.sort((a,b)=>b.conf-a.conf);
  const out=[];
  for(const p of found){
    if(out.some(q=>q.cls===p.cls&&(p.cls!==0||Math.hypot(q.point[0]-p.point[0],q.point[1]-p.point[1])<5)))continue;
    if(p.cls!==0||out.filter(q=>q.cls===0).length<3)out.push(p);
  }
  return out;
}
self.onmessage=async({data})=>{
  const {id,image,w,h,grid}=data;
  try{
    if(data.init){
      const response=await fetch('d2.onnx');
      if(!response.ok)throw Error('DeepDarts '+response.status);
      const model=await response.arrayBuffer();
      const sum=new Uint8Array(await crypto.subtle.digest('SHA-256',model));
      if(Array.from(sum,x=>x.toString(16).padStart(2,'0')).join('')!=='d9dd54344d0d0c359a6e140fc30bbb82c98186552eb502601e198e2581eeed6b')throw Error('DeepDarts-Datei unvollständig');
      session=await ort.InferenceSession.create(model,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
      postMessage({ready:true});return;
    }
    rectify(image,w,h,grid);
    const input=new ort.Tensor('float32',rgb,[1,3,N,N]);
    let outputs;
    try{
      outputs=await session.run({'0':input});
      postMessage({id,found:decode(outputs)});
    }finally{
      input.dispose();if(outputs)for(const t of Object.values(outputs))t.dispose();
    }
  }catch(e){postMessage({id,error:String(e.message||e)})}
};
