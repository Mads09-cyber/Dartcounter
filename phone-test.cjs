const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const Darts=require('../vision.js');
const code=fs.readFileSync('phone.js','utf8');
const records=[], pending=[];
function channel(){
  return {label:'crazyfrog-sensor-16',readyState:'open',bufferedAmount:0,
    send(data){pending.push(()=>this.other.onmessage({data}));}};
}
function flush(){while(pending.length)pending.shift()();}
const receiverChannel=channel(), senderChannel=channel();
receiverChannel.other=senderChannel;
senderChannel.other=receiverChannel;
let currentTurn='1:0/0/0', watch=true, hold=false, now=200, phoneEngine;
const score={locked:()=>false};
const target={
  DuoDarts:{
    turn:()=>currentTurn,get watchClear(){return watch;},get hold(){return hold;},
    testing:false,disconnect(){},feed(id,ready){records.push(['feed',id,ready]);},
    clear(id,removed,turn){records.push(['clear',id,removed,turn]);},
    occupied(id){records.push(['occupied',id]);},hit(id,hit){records.push(['hit',id,hit]);},
    knock(id,event){records.push(['knock',id,event]);}
  },
  addEventListener(){}
};
const sender={
  makePhoneCamera(hub){
    phoneEngine=hub;
    return {start(){},stop(){},options(){}};
  }
};
const common={crypto,Darts,Scoreboard:score,queueMicrotask,performance:{now:()=>now},
  document:{getElementById:()=>({}),createElement:()=>({getContext:()=>({})})},setInterval(){}};
vm.runInNewContext(code,{...common,window:target});
vm.runInNewContext(code,{...common,window:sender});
const a=sender.FrogPhone.sender({videoWidth:640,videoHeight:480});
const b=target.FrogPhone.receiver('B',{
  needPreview:()=>false,options:()=>({}),link(){},heartbeat(){},mark(){},
  paint(){},state(){},lost(){},failed(){assert.fail('expected successful camera link');}
});
a.accept(senderChannel);b.attach(receiverChannel);flush();
assert.ok(b.active);
assert.ok(b.start({points:[],w:640,h:480}));flush();
assert.equal(phoneEngine.watchClear,true);
phoneEngine.clear('A',true,currentTurn);
flush();
assert.deepEqual(records,[],'clearance requires a ready feed');
phoneEngine.feed('A',true);flush();
phoneEngine.clear('A',false,currentTurn);
phoneEngine.clear('A',true,currentTurn);
flush();
assert.deepEqual(records.slice(-2),[['clear','B',false,currentTurn],['clear','B',true,currentTurn]]);
hold=true;
b.sync();flush();
assert.equal(phoneEngine.hold,true);
const previousTurn=currentTurn;
currentTurn='2:0/1/1';
watch=false;hold=false;now=350;b.sync();flush();
phoneEngine.clear('A',true,previousTurn);
flush();
assert.equal(records.filter(r=>r[0]==='clear').length,2,'stale clearance must not cross a turn change');
const shotId=crypto.randomUUID();
target.FrogAdaptive=require('../adaptive.js');
const patch={pose:Array(18).fill(400),image:Buffer.alloc(512).toString('base64')};
phoneEngine.hit('A',{shotId,patch,point:[0,-103],error:2,start:120});
flush();
assert.equal(records.at(-1)[2].patch,undefined);
target.DuoDarts.learning=true;
b.sync();flush();
assert.equal(phoneEngine.learning,true);
phoneEngine.hit('A',{shotId,patch,point:[0,-103],error:2,start:120});
flush();
assert.equal(records.at(-1)[2].patch.image,patch.image);
phoneEngine.hit('A',{shotId,point:[0,-103],error:2,start:120,modelLabel:'20',confirmation:true,odds:[{label:'20',share:.57},{label:'X',share:1}]});
flush();
assert.equal(records.at(-1)[2].modelLabel,'20');
assert.equal(records.at(-1)[2].label,'T20');
assert.equal(records.at(-1)[2].confirmation,true);
assert.equal(records.at(-1)[2].odds.length,1);
assert.equal(records.at(-1)[2].odds[0].share,.57);
assert.equal(records.at(-1)[2].shotId,shotId);
assert.equal(phoneEngine.knock('A',{turn:currentTurn,shotIds:[shotId],automatic:true}),true);
phoneEngine.knock('A',{turn:previousTurn,shotIds:[shotId],automatic:true});
phoneEngine.knock('A',{turn:currentTurn,shotIds:[shotId,shotId],automatic:true});
flush();
const knocks=records.filter(r=>r[0]==='knock');
assert.equal(knocks.length,1);
assert.equal(knocks[0][1],'B');
assert.equal(knocks[0][2].shotIds[0],shotId);
assert.equal(knocks[0][2].automatic,true);
assert.equal(phoneEngine.hold,false);
assert.equal(phoneEngine.watchClear,false);
console.log('Passed: WebRTC sender and receiver pass readiness, removal evidence, hold and watching; stale clearance rejected');
