const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const DartFallModel = require('../dart-fall-model.js');
const Darts = require('../vision.js');
const fusion = require('../fusion.js');
const w=480, h=480, cx=240, cy=240;
const source = fs.readFileSync('camera.js','utf8');
const workerCode = fs.readFileSync('vision-worker.js','utf8');
const html = fs.readFileSync('index.html','utf8');
const Worker = class {
  constructor() {
    this.self = {postMessage: (data,transfer=[]) => this.onmessage({data:structuredClone(data,{transfer})})};
    vm.runInNewContext(workerCode,{Darts, self:this.self, importScripts(){}});
  }
  postMessage(data,transfer){
    this.self.onmessage({data:structuredClone(data,{transfer})});
  }
  terminate(){}
};
const project=(x,y)=>[x+cx,y+cy], map=(x,y)=>[x-cx,y-cy];
function scene(darts,shift=0,colored=false){
  const image=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const [dx,dy]=map(x,y);
    const [value,label]=Darts.score(dx,dy);
    const tile=Number(label.replace(/[DT]/,''))||0;
    const base=label==='Fehlwurf'?76:(tile%2?108:145)+(value===25?15:0)+((x*13+y*7)%7);
    const i=4*(y*w+x);
    const color=colored&&/^[TD]/.test(label)?[159,35,28]:[base,base,base];
    image[i]=color[0]+shift;image[i+1]=color[1]+shift;image[i+2]=color[2]+shift;image[i+3]=255;
  }
  for(const [x,y,length,width=3] of darts){
    for(let d=0;d<length;d++){
      const radius=d<5?0:Math.floor(width/2);
      for(let dx=-radius;dx<=radius;dx++){
        const i=4*((y+d)*w+x+dx);
        image[i]=224+shift;image[i+1]=40+shift;image[i+2]=12+shift;
      }
    }
  }
  return image;
}
function camera(mapper=map,projector=project,fallModel){
  let now=1000, locked=false, watch=false, hits=[], clears=0;
  const clearObservations=[],knocks=[];
  const elements=new Map(), listeners={};
  function element(){
    return {textContent:'',value:'normal',width:w,height:h,dataset:{},style:{},hidden:false,
      add(){},append(){},insertBefore(){},after(){},addEventListener(){},setAttribute(){},
      parentElement:{after(){}},
      getContext(){return {};},
    };
  }
  const document={
    getElementById(id){
      if(!elements.has(id))elements.set(id,element());
      return elements.get(id);
    },
    createElement:element,addEventListener(){},
  };
  Object.assign(document.getElementById('sender-preview'),{videoWidth:w,videoHeight:h});
  document.getElementById('direction').value='0,-1';
  const window={DartClearModel:require("../clear-model.js"),DartFallModel:fallModel,addEventListener(event,fn){listeners[event]=fn;}};
  const globals={document,window,readOnly:false,location:{search:'?camera=1'},URLSearchParams,Option:class {},
    Darts,Worker,crypto,setTimeout,clearTimeout,setInterval:()=>{},performance:{now:()=>now},console
  };
  const anchor='if(phone){\n  const options=m=>';
  assert.ok(source.includes(anchor));
  const injected=source.replace(anchor,`
    return {
      setup(image){
        fit={map:MAP,project:PROJECT,rms:0,residuals:Array(9).fill(0)};
        points=anchors.map(anchor=>fit.project(...anchor.board));
        if(!installCalibration())throw Error('Testkalibrierung fehlgeschlagen');
        setReference(image);previous=image;
      },
      async frame(image){
        await observe(image,raw.width,raw.height,analysisEpoch);previous=image;
      },
      useGeometry(image){geometry=signature(image);},
      verify(image){return verifyGeometry(image);},
      stage(){return {tracked:tracked.length,armed:canSetEmptyReference,txt:cameraState.textContent};},
      check(){rearmButton.onclick();}
    };
    ${anchor}`);
  vm.runInNewContext(injected,{...globals,MAP:mapper,PROJECT:projector});
  const engine=window.makePhoneCamera({testing:false,get watchClear(){return watch||locked;},locked:()=>locked,turn:()=>1,
    knock:fallModel?(_,event)=>{knocks.push(event);return true;}:undefined,
    hit(_,hit){hits.push(hit);},clear(_,removed,turn){clears++;clearObservations.push({removed,turn});},occupied(){},feed(){},notice(){}});
  return {engine,hits,knocks,clearObservations,watch(){watch=true;},get clears(){return clears;},lock(){locked=true;},
    async frames(frame,n=7){for(let i=0;i<n;i++){now+=130;await engine.frame(frame);}}};
}

(async()=>{
  assert.equal(Darts.score(0,-103)[1],'T20');
  assert.equal(Darts.score(0,-108)[1],'20');
  assert.equal(Darts.score(0,-170)[1],'D20');
  assert.equal(Darts.score(0,-171)[0],0);
  const a=camera();
  const empty=scene([]);
  a.engine.setup(empty);
  const t20=[240,137,48,3];
  await a.frames(scene([t20]));
  assert.equal(a.hits.length,1);
  assert.equal(a.hits[0].label,'T20');
  await a.frames(scene([t20]));
  assert.equal(a.hits.length,1,'standing dart must not count twice');
  const short=[244,136,9,1];
  await a.frames(scene([t20,short]));
  assert.equal(a.hits.length,2,'a close, partly visible subsequent dart is booked');
  assert.equal(a.hits[1].label,'T20');
  assert.equal(a.hits[1].partial,true);
  const border=[240,68,31,3];
  await a.frames(scene([t20,short,border]));
  assert.equal(a.hits.length,3);
  assert.equal(a.hits[2].label,'0');
  a.lock();
  await a.frames(scene([short,border],8));
  assert.equal(a.clears,0,'remaining darts keep the board occupied');
  await a.frames(scene([],8),6);
  assert.equal(a.clears,1,'overlapping darts clear with uniform exposure change');
  assert.equal(a.engine.stage().tracked,0);

  const interrupted=camera();
  interrupted.engine.setup(empty);
  await interrupted.frames(scene([t20]),2);
  assert.equal(interrupted.engine.stage().txt,'Treffer wird geprüft');
  await interrupted.frames(empty,2);
  assert.equal(interrupted.engine.stage().txt,'Erkennung bereit');
  assert.equal(interrupted.hits.length,0);
  await interrupted.frames(scene([t20]));
  assert.equal(interrupted.hits.length,1);
  interrupted.lock();
  const drift=empty.slice();
  for(let y=128;y<134;y++)for(let x=130;x<136;x++){
    drift[4*(y*w+x)+1]+=34;
  }
  await interrupted.frames(drift,9);
  assert.ok(interrupted.clears>0,'small residual changes after removal must not block clearance');
  assert.equal(interrupted.engine.stage().tracked,0);

  const b=camera();
  b.engine.setup(scene([t20]));
  b.engine.check();
  await b.frames(empty,6);
  assert.equal(b.clears,0,'a mismatched reference is not taken automatically on request');
  assert.equal(b.engine.stage().armed,true);
  b.engine.check();
  await b.frames(empty,7);
  assert.equal(b.clears,1,'a confirmed free board can replace a contaminated reference');
  await b.frames(scene([t20]));
  assert.equal(b.hits[0]?.label,'T20','play can continue with the new reference');

  const c=camera();
  c.engine.setup(empty);
  const d13=[398,189,39,3];
  await c.frames(scene([d13]));
  assert.equal(c.hits[0]?.label,'D13');
  await c.frames(scene([[399,190,39,3]]));
  assert.equal(c.hits.length,1,'a slight movement of a standing dart does not add a hit');

  const noHits=camera();
  noHits.engine.setup(empty);
  noHits.watch();
  await noHits.frames(empty,6);
  assert.deepEqual(noHits.clearObservations[0],{removed:false,turn:1},'a second view can clear without a detected dart');
  const handling=camera();
  handling.engine.setup(empty);
  const marked=empty.slice();
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    marked[4*(y*w+x)+1]=(Math.floor(x/2)+Math.floor(y/2))%2?40:210;
  }
  handling.engine.useGeometry(marked);
  handling.watch();
  const hand = new Uint8ClampedArray(w*h*4).fill(161);
  for(let i=0;i<14;i++)assert.equal(handling.engine.verify(hand),false);
  assert.equal(handling.engine.verify(marked),true,'an obscured view must recover without erasing calibration');
  await handling.frames(scene([t20]));
  await handling.frames(empty,6);
  assert.equal(handling.clearObservations.at(-1)?.removed,true,'short visit reports positive removal evidence');

  const colorCamera=camera((x,y)=>map(x,y-3),(x,y)=>project(x,y+3));
  colorCamera.engine.setup(scene([],0,true));
  await colorCamera.frames(scene([[240,135,37,3]],0,true));
  assert.equal(colorCamera.hits[0]?.label,'T20','real observation can use the calibrated color near a wire');
  assert.match(colorCamera.hits[0].review,/Farbhinweis/);
  assert.equal(Darts.score(...colorCamera.hits[0].point)[1],'T20','transmitted position reproduces the label on the iPad');

  const hidden=camera();
  hidden.engine.setup(empty);
  await hidden.frames(scene([t20]));
  // Only a parallel section behind the tracked tip appears in the second view.
  await hidden.frames(scene([t20,[247,154,28,3]]),8);
  assert.equal(hidden.hits.length,2,'a stable new exposed shaft can be detected');
  assert.equal(hidden.hits[1].confirmation,true,'the hidden tip needs confirmation even with a clear favorite');
  assert.match(hidden.hits[1].review,/Spitze verdeckt/);
  assert.ok(hidden.hits[1].odds.length>1,'a hidden tip returns alternative fields');
  const atWire=Darts.fieldLikelihoods([240,133], [0,-1],map,3);
  assert.ok(atWire.some(v=>v.label==='20')&&atWire.some(v=>v.label==='T20'));
  assert.ok(Math.abs(atWire.reduce((sum,v)=>sum+v.share,0)-1)<1e-12);
  await hidden.frames(scene([t20,[247,154,28,3]]),8);
  assert.equal(hidden.hits.length,2,'the same visible shaft is not reported twice');

  const shadows=camera();
  shadows.engine.setup(empty);
  const shaded=empty.slice();
  for(let y=138;y<174;y++)for(let x=239;x<=241;x++){
    const i=4*(y*w+x);
    for(let channel=0;channel<3;channel++)shaded[i+channel]-=32;
  }
  await shadows.frames(shaded);
  assert.equal(shadows.hits.length,0,'a stable soft shadow is not a dart');
  await shadows.frames(scene([t20]));
  assert.equal(shadows.hits[0]?.label,'T20','a real throw after a shadow is still detected');

  const pull=camera();
  pull.engine.setup(empty);
  await pull.frames(scene([t20]));
  const parked=[278,216,40,3];
  await pull.frames(scene([t20,parked]));
  assert.equal(pull.hits.length,2);
  await pull.frames(scene([[286,218,40,3]]));
  assert.equal(pull.hits.length,2,'a moving dart during partial removal must not be booked');
  await pull.frames(empty,6);
  assert.equal(pull.clears,1,'waiting for removal does not block the board-clear path');

  const duel=[];
  const delayed=fusion({turn:()=>1,commit(label){duel.push(label);return true;}});
  delayed.setActive(['A','B']);
  const reading=(camera,label,start,point)=>({camera,label,start,point,turn:1,error:2});
  delayed.submit(reading('A','13',100,[150,-34]),100);
  delayed.flush(580);
  delayed.submit(reading('B','4',220,[138,-52]),620);
  delayed.flush(1100);
  assert.deepEqual(duel,['13'],'same impact arriving late from the second camera is not booked twice');
  delayed.submit(reading('B','4',1150,[138,-52]),1190);
  delayed.flush(1700);
  assert.deepEqual(duel,['13','4'],'a later separate throw still counts');

  const accepted=[];
  const pair=fusion({turn:()=>1,commit(label,source,position,detail){accepted.push({label,source,detail});return true;}});
  pair.setActive(['A','B']);
  pair.submit({turn:1,camera:'A',start:100,label:'13',point:[158,-49],error:2,partial:true},120);
  pair.submit({turn:1,camera:'B',start:123,label:'D13',point:[158,-51],error:4},140);
  assert.equal(accepted.length,1);
  assert.equal(accepted[0].label,'D13');
  assert.equal(accepted[0].source,'Kamera A+B');
  assert.equal(accepted[0].detail.reason,'Kameras weichen ab');

  const fall=camera(map,project,{...DartFallModel,probability:()=>.99});
  fall.engine.setup(empty);
  fall.watch();
  await fall.frames(scene([t20]));
  await fall.frames(scene([t20,[251,144,90,9]]),1);
  await fall.frames(empty,10);
  assert.equal(fall.knocks.length,1);
  assert.equal(fall.knocks[0].shotIds[0],fall.hits[0].shotId);
  assert.equal(fall.knocks[0].automatic,true);
  assert.equal(fall.clearObservations[0].removed,false);
  await fall.frames(scene([parked]));
  assert.equal(fall.hits.length,2,'a following throw can still be counted');
  await fall.frames(empty,8);
  assert.equal(fall.knocks.length,2);
  assert.equal(fall.knocks[1].automatic,false,'a disappearance by itself only requests review');

  assert.ok(html.includes('vision.js?v=17.0'));
  assert.ok(workerCode.includes('vision.js?v=17.0'));
  console.log('Passed: T20/D13 and outer wire, partial overlap, stationary/shifting dart, incomplete removal, clearance after exposure change, reference replacement, two-camera fusion');
})().catch(error=>{console.error(error);process.exitCode=1;});
