const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const D=require('../game.js');
global.Darts=require('../vision.js');
function run(mode,names,start=40){
 const config={mode,names,start,goals:1,legs:1,sets:1,doubleOut:true};
 const actions=[];
 let g=D.play(config,actions);
 return {
   get game(){return g},
   hit(...labels){
     for(const label of labels){
       actions.push({type:label==='-'?'end':'hit',key:D.key(g),label,id:String(actions.length)});
       g=D.play(config,actions);
     }
   }
 };
}
const clock=run('clock',['A']);
for(let i=1;i<=20;i++){
 clock.hit('D'+i);
 if(i%3===0)clock.hit('-');
}
clock.hit('25');
assert.equal(clock.game.winner,0);
const cricket=run('cricket',['A','B']);
cricket.hit('T20','20','T19','-','T20','T20','0','-','T18','T17','T16','-','0','-','T15','Bull','25');
assert.deepEqual(cricket.game.rest,[20,0]);
assert.equal(cricket.game.winner,0);
const finish=run('finish',['A']);
finish.hit('T20','-','D20','-','D20','-','20','D10');
assert.equal(finish.game.finishes,3);
assert.equal(finish.game.winner,0);
const football=run('football',['A','B']);
football.game.config.goals=1;
football.hit('Bull','D20');
assert.equal(football.game.winner,0);
for(let bot=1;bot<=3;bot++){
 const g=run(undefined,['A','B'],501);
 g.game.config.bot=bot;
 for(let n=0;n<100;n++)assert.ok(D.parseHit(D.botShot(g.game)));
}
const storage=new Map();
const harness=fs.readFileSync('tests/score-test.cjs','utf8').split("scoreboard.add('20'")[0]
 .replace('getItem(){},setItem(){}','getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)');
function reload(){
 return new Function('require','storage',harness+';return {scoreboard,duo:window.DuoDarts,byId,context};')(require,storage);
}
let s=reload();
s.duo.feed('A',true);
s.duo.hit('A',{turn:s.duo.turn(),start:1000,label:'4',error:3,point:[0,0],confirmation:true});
s=reload();
assert.ok(s.duo.pending);
s.duo.resolve('D4');
assert.equal(s.scoreboard.game.rest[0],493);
s=reload();
assert.equal(s.duo.pending,null);
assert.equal(s.scoreboard.game.rest[0],493);
s.context.confirm=()=>true;
s.byId('names').value='A';
s.byId('bot').value='1';
s.byId('settings').onsubmit({preventDefault(){}});
s.scoreboard.add('20');
s.scoreboard.advance();
assert.equal(s.scoreboard.botTurn,true);
s.duo.feed('A',true);
s.duo.hit('A',{turn:s.duo.turn(),start:1000,label:'4',error:3,point:[0,0]});
assert.equal(s.scoreboard.game.hits.length,0);
s.scoreboard.add('T20','Bot');
assert.equal(s.scoreboard.game.hits.length,1);
console.log('PASS modes, bot, restore, pending');
