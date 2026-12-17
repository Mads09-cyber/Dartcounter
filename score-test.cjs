const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const DartGame=require('../game.js');
const elements=new Map(), listeners=new Map();
class Element {
  children=[];
  dataset={};
  classList={add(){},toggle(){}};
  value='';
  constructor(tag){this.tagName=tag;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(){}
  focus(){}
  select(){}
  close(){this.open=false;}
}
function byId(id){
  if(!elements.has(id))elements.set(id,new Element(id));
  return elements.get(id);
}
const document={
  body:{dataset:{view:'match'},classList:{toggle(){}}},
  getElementById:byId,
  createElement:tag=>new Element(tag),
  querySelectorAll:()=>[],
};
const window={
  addEventListener(type,fn){listeners.set(type,[...(listeners.get(type)||[]),fn]);},
  dispatchEvent(event){for(const fn of listeners.get(event.type)||[])fn(event);}
};
const CustomEvent=class {constructor(type,{detail}){this.type=type;this.detail=detail;}};
let now=1000;
const intervals=[];
const localStorage={getItem(){},setItem(){}};
const context=vm.createContext({window,document,crypto,DartGame,URLSearchParams,location:{search:''},localStorage,CustomEvent,Event,
  DartFusion:require('../fusion.js'),performance:{now:()=>now},setInterval(fn){intervals.push(fn);}});
vm.runInContext(fs.readFileSync('score.js','utf8'),context);
vm.runInContext(fs.readFileSync('duo.js','utf8'),context);
const scoreboard=window.Scoreboard;
scoreboard.add('20','Kamera A',[0,-108],{origin:'camera',reason:'Nahe am Draht',decision:'automatic'});
assert.equal(byId('darts').children[0].disabled,true);
assert.equal(byId('review-status').hidden,true);
scoreboard.add('17');
scoreboard.add('0');
assert.equal(byId('darts').children[0].disabled,false);
assert.equal(byId('review-status').hidden,false);
assert.equal(scoreboard.game.rest[0],464);
window.DuoDarts.feed('A',true);
window.DuoDarts.feed('B',true);
window.DuoDarts.clear('A');
assert.equal(scoreboard.game.player,0);
window.DuoDarts.clear('B');
assert.equal(scoreboard.game.player,1);
assert.equal(byId('darts').children[0].children[0].textContent,'S20');
assert.equal(byId('darts').children[0].disabled,false);
assert.equal(byId('review-status').hidden,false);
byId('darts').children[0].onclick();
byId('hit').value='T20';
byId('manual').onsubmit({preventDefault(){}});
assert.equal(scoreboard.game.rest[0],424);
assert.equal(byId('darts').children[0].children[0].textContent,'T20');
assert.equal(byId('review-status').hidden,true);
console.log('Passed: immediate booking, correction after the visit, both cameras must clear, last visit stays editable, score recalculates');

const duo=window.DuoDarts;
const step=(ms=80)=>{now+=ms;for(const tick of intervals)tick();};
const cameraHit=(label,id='A',reason)=>duo.hit(id,{turn:duo.turn(),label,
  start:now,error:1,point:[0,-103],position:[0,-103],review:reason});

duo.disconnect('B');
duo.feed('A',true);
cameraHit('20','A','Nahe am Draht');
cameraHit('17');
const openTurn=duo.turn();
duo.clear('A',false);
assert.equal(scoreboard.missingDarts,false,'empty view without a removal does not end the visit');
duo.clear('A',true);
assert.equal(scoreboard.missingDarts,true);
assert.equal(byId('missing-count').textContent,'2 von 3 Darts erfasst');
assert.equal(byId('missing-visit').hidden,false);
assert.equal(byId('darts').children[0].disabled,false,'a physically ended visit allows corrections');
cameraHit('D17');
assert.equal(scoreboard.game.hits.length,2,'camera scoring pauses until the open dart is accounted for');

let openRequests=0;
window.openEntry=()=>{openRequests++;byId('input-sheet').open=true;};
byId('missing-hit').onclick();
assert.equal(openRequests,1);
byId('hit').value='T20';
byId('manual').onsubmit({preventDefault(){}});
step();
assert.equal(scoreboard.game.player,0,'an open entry sheet cannot block a clear board');
assert.equal(byId('input-sheet').open,false);
byId('input-sheet').open=false;
step();
assert.equal(scoreboard.game.player,0);
assert.equal(scoreboard.game.rows.at(-1).hits.at(-1).label,'T20');
assert.equal(scoreboard.game.rows.at(-1).points,97);
assert.equal(byId('missing-visit').hidden,true);
duo.clear('A',true,openTurn);
step();
assert.equal(scoreboard.game.player,0,'ignore stale or repeated clearance');

duo.feed('A',true);
cameraHit('19');
cameraHit('3');
duo.clear('A',true);
assert.equal(scoreboard.missingDarts,true);
byId('missing-miss').onclick();
step();
assert.equal(scoreboard.game.player,1);
assert.equal(scoreboard.game.rows.at(-1).hits.at(-1).label,'0');

for(let i=0;i<10;i++){
  const playing=scoreboard.game.player;
  const before=scoreboard.game.turn;
  duo.feed('A',true);
  cameraHit('1','A','Draht');
  cameraHit('2');
  cameraHit('3');
  duo.feed('B',true);
  duo.feed('B',false);
  duo.clear('A',true);
  step();
  assert.equal(scoreboard.game.player,playing,'wait while a second camera is briefly obscured');

  if(i===0){
    byId('darts').children[0].onclick();
    const beforeEdit=duo.turn();
    byId('hit').value='2';
    byId('manual').onsubmit({preventDefault(){}});
    assert.equal(duo.turn(),beforeEdit,'a field correction preserves clearance for the same visit');
    byId('darts').children[0].onclick();
    assert.equal(byId('input-sheet').open,true);
  }
  duo.feed('B',true);
  duo.clear('B');
  assert.equal(scoreboard.game.turn,before+1);
  assert.notEqual(scoreboard.game.player,playing);
  step();
  assert.equal(scoreboard.game.turn,before+1,'exactly one switch per visit');
  if(i===0){
    assert.equal(byId('input-sheet').open,true,'an existing correction remains open after automatic advance');
    byId('hit').value='4';
    byId('manual').onsubmit({preventDefault(){}});
    assert.equal(scoreboard.game.rows.at(-1).hits[0].label,'4','correction still belongs to the ended visit');
  }
  duo.disconnect('B');
}
assert.equal(byId('previous-review').hidden,true,'last visit stays in the main row until a new dart is booked');
duo.feed('A',true);
cameraHit('1');
assert.equal(byId('previous-review').hidden,false);
assert.equal(byId('previous-darts').children.length,3);
assert.equal(byId('previous-darts').children[0].disabled,false);

function newMatch(start,legs=3){
  byId('start').value=start;
  byId('legs').value=legs;
  context.confirm=()=>true;
  byId('settings').onsubmit({preventDefault(){}});
  duo.feed('A',true);
}
newMatch(40);
cameraHit('T20');
assert.equal(scoreboard.game.bust,true);
duo.clear('A',true);
assert.equal(scoreboard.game.player,1,'bust advances with one dart');
newMatch(40);
cameraHit('D20');
assert.equal(scoreboard.game.legWinner,0);
duo.clear('A',true);
assert.equal(scoreboard.game.leg,1,'checkout advances to the next leg');
newMatch(40,1);
let resultTransitions=0;
window.addEventListener('camera-match-cleared',()=>resultTransitions++);
cameraHit('D20');
assert.equal(scoreboard.game.winner,0);
assert.equal(resultTransitions,0);
duo.clear('A',true);
duo.clear('A',true);
step(1000);
assert.equal(resultTransitions,1,'final checkout waits for clearance and shows results once');
console.log('Passed: 10 exact-once switches, both missing-dart actions, stale messages, blocked cameras, corrections during removal and next visit, bust and checkout');
newMatch(501);
const trial=[];
window.addEventListener('camera-trial',event=>trial.push(event.detail));
assert.equal(duo.test(true),true);
function reportWithModel(){
  duo.hit('A',{turn:duo.turn(),label:'20',modelLabel:'T20',start:now,error:2,
    point:[0,-108],position:[0,-108],review:'Nahe am Draht'});
}
reportWithModel();
assert.match(trial.at(-1),/KI T20/);
assert.equal(scoreboard.game.hits.length,0);
duo.test(false);
reportWithModel();
assert.equal(scoreboard.game.hits[0].label,'20');
assert.match(scoreboard.actions.at(-1).detection.reason,/KI-Vorschlag T20/);
scoreboard.add('1');
scoreboard.add('2');
byId('darts').children[0].onclick();
assert.match(byId('entry-status').textContent,/KI-Vorschlag T20/);
assert.equal(byId('accept-model-tip').hidden,false);
byId('manual').requestSubmit=()=>byId('manual').onsubmit({preventDefault(){}});
byId('accept-model-tip').onclick();
assert.equal(scoreboard.game.hits[0].label,'T20');
assert.equal(byId('accept-model-tip').hidden,true);

console.log('Passed: model is visible in both modes and does not change automatic scoring');
newMatch(501);
const uncertain={label:'17',point:[-52,103],position:[-52,103],error:9,partial:true,confirmation:true,
  odds:[{label:'17',share:.52},{label:'D17',share:.34}],review:'Spitze verdeckt'};
function report(camera,shot){duo.hit(camera,{turn:duo.turn(),start:now,...shot});}
report('A',uncertain);
assert.equal(scoreboard.game.hits.length,0);
assert.equal(byId('pending-dart').hidden,false);
assert.match(byId('pending-title').textContent,/1 von 3/);
assert.match(byId('pending-options').children[0].textContent,/52/);
step(1000);
cameraHit('12');
step(1000);
duo.feed('A',true);
cameraHit('18');
assert.equal(scoreboard.game.hits.length,0,'later detections wait in shot order');
assert.match(byId('pending-title').textContent,/3 von 3/);
assert.equal(duo.hold,true);
duo.clear('A',true);
assert.equal(scoreboard.game.player,0,'no automatic score on an ambiguous field');
byId('pending-options').children[1].onclick();
assert.equal(scoreboard.game.player,1);
assert.deepEqual(Array.from(scoreboard.game.rows.at(-1).hits,h=>h.label),['D17','12','18']);
assert.equal(byId('pending-dart').hidden,true);

newMatch(501);
report('A',uncertain);
assert.equal(duo.resolve(null),true);
assert.equal(scoreboard.game.hits.length,0,'discarding a detection does not create a miss');
assert.equal(duo.pending,null);
step(700);
duo.feed('A',true);
duo.feed('B',true);
report('A',uncertain);
step(500);
assert.ok(duo.pending);
report('B',{...uncertain,label:'D17',partial:false,confirmation:false,start:now-480});
assert.equal(duo.pending,null,'late clear view can confirm a pending shot');
assert.equal(scoreboard.game.hits[0].label,'D17');
console.log('Passed: probability panel, shot ordering, discard, late second view and clear-board advance');

function startKnockoutTest(){
  newMatch(501);
  duo.disconnect('B');
  duo.feed('A',true);
}
function knockout(shotIds,automatic=false){
  return duo.knock('A',{turn:duo.turn(),shotIds,automatic});
}
const visitLabels=()=>Array.from(scoreboard.game.hits,hit=>hit.label);
startKnockoutTest();
report('A',{...uncertain,label:'4',shotId:'first',confirmation:false});
assert.equal(knockout(['first'],true),true);
assert.deepEqual(visitLabels(),['0','0']);
assert.equal(scoreboard.game.rest[0],501);
assert.equal(knockout(['first'],true),false,'a duplicate loss must not consume the third dart');
duo.clear('A',false);
assert.equal(scoreboard.missingDarts,false,'two fallen darts leave the third throw available');
assert.equal(scoreboard.game.player,0);
cameraHit('13');
duo.clear('A',true);
assert.equal(scoreboard.game.player,1);
assert.equal(scoreboard.game.rows.at(-1).points,13);

startKnockoutTest();
report('A',{...uncertain,label:'4',shotId:'first',confirmation:false});
report('A',{...uncertain,label:'4',shotId:'second'});
assert.equal(knockout(['first','second']),true);
assert.equal(byId('knockout').hidden,false,'both physically fallen shots supersede the uncertain field');
assert.equal(byId('pending-dart').hidden,true);
duo.clear('A',false);
assert.deepEqual(visitLabels(),['4'],'clearance waits while the cause is uncertain');
assert.equal(duo.resolveKnockout('0'),true);
assert.deepEqual(Array.from(scoreboard.game.rows.at(-1).hits,hit=>hit.label),['0','0','0']);
assert.equal(scoreboard.game.player,1);

startKnockoutTest();
report('A',{...uncertain,label:'20',shotId:'first',confirmation:false});
report('A',{...uncertain,label:'4',shotId:'second',confirmation:false});
assert.equal(knockout(['second']),true);
assert.equal(duo.resolveKnockout('13'),true);
assert.deepEqual(visitLabels(),['20','0','13']);
assert.equal(scoreboard.game.rest[0],468,'a standing old dart and new dart keep their points');
byId('undo').onclick();
assert.deepEqual(visitLabels(),['20','4'],'the knockout score edits are one undoable change');

startKnockoutTest();
report('A',{...uncertain,label:'4',shotId:'first',confirmation:false});
assert.equal(knockout(['first']),true);
duo.clear('A',false);
byId('knockout-removed').onclick();
assert.deepEqual(visitLabels(),['4'],'pulling darts early preserves already scored darts');
assert.equal(scoreboard.missingDarts,true);
console.log('Passed: knockout of one or two old darts, stable third throw, normal retrieval and undo');
