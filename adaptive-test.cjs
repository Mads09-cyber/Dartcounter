const assert=require('node:assert/strict');
const model=require('../adaptive.js');
const a=new Uint8ClampedArray(64*64*4);
const b=a.slice();
b.fill(180,8000,8900);
const patch=model.capture(a,b,64,64,[32,32],Array(9).fill([25,30]),1);
assert.ok(model.valid(patch));
assert.equal(atob(patch.image).length,512);
const query={camera:'A',position:[1,-106],base:'20',choices:['20','T20'],partial:false,patch};
const rows=Array.from({length:18},(_,id)=>({...query,id,visit:Math.floor(id/3),field:'T20'}));
assert.equal(model.fit(rows.slice(0,8)).active,false);
assert.equal(model.fit(rows.map(r=>({...r,visit:1}))).active,false);
const trained=model.fit(rows);
assert.equal(trained.active,true);
assert.equal(trained.predict(query),'T20');
assert.equal(trained.predict({...query,camera:'B'}),'20');
assert.equal(trained.predict({...query,choices:['20']}),'20');
assert.equal(trained.predict({...query,position:[0,-120]}),'20');
assert.equal(trained.predict({...query,patch:{...patch,pose:Array(18).fill(280)}}),'20');
const reversed=rows.map((r,i)=>i<12?r:{...r,field:'20'});
assert.equal(model.fit(reversed).active,false);
assert.equal(model.fit([]).active,false);
console.log('PASS adaptive crop, visit split, promotion, camera isolation, fallback');
const vm=require('node:vm');
const fs=require('node:fs');
const controls={},store=new Map(),events={};
let button,timer;
const game={hits:[],rows:[]};
const ctx={readOnly:false,game,FrogAdaptive:model,confirm:()=>true,
  document:{body:{classList:{contains:()=>false},dataset:{view:'setup'}},addEventListener(){}},
  localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
  byId:id=>controls[id]??={after(el){button=el;}},make:()=>({}),
  Scoreboard:{game,actions:[],locked:()=>true},DuoDarts:{phase:'ready'},
  addEventListener:(k,fn)=>(events[k]??=[]).push(fn),MutationObserver:class{observe(){}},
  clearTimeout(){},setTimeout:fn=>{timer=fn;}};
ctx.window=ctx;
vm.runInNewContext(fs.readFileSync(require.resolve('../match-tools.js'),'utf8'),ctx);
const learner=ctx.DartLearning;
const saved=()=>JSON.parse(store.get('crazyfrog-samples-17')||'[]');
assert.equal(learner.enabled,false);
controls.learn.checked=true;
controls.learn.onchange();
controls.personal.checked=true;
controls.personal.onchange();
function read(id){
  const r={...query,label:'20',odds:[{label:'T20'}],shotId:String(id)};
  learner.prepare(r);
  assert.ok(!('patch' in r));
  return r;
}
for(let i=0;i<6;i++){
  const hits=[0,1,2].map(n=>{
    const id=String(i*3+n);
    return {type:'hit',id,key:i,label:'T20',detection:{origin:'camera',readings:[read(id)]}};
  });
  game.live={hits};
  ctx.Scoreboard.actions.push(...hits);
  events['score-render'][0]();
  assert.equal(saved().length,i*3);
  assert.equal(button.hidden,false);
  button.onclick();
  assert.equal(button.hidden,true);
}
timer();
assert.equal(saved().length,18);
assert.equal(read(20).personal,'T20');
controls['learn-delete'].onclick();
assert.equal(saved().length,0);
assert.equal(read(21).personal,undefined);
controls.learn.checked=false;
controls.learn.onchange();
assert.equal(learner.enabled,false);
console.log('PASS voluntary visit confirmation, storage, suggestion, deletion and opt-out');
