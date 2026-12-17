const assert=require('node:assert/strict');
const Darts=require('../vision.js');
const w=480, h=480, c=240;
const project=(x,y)=>[x+c,y+c];
const order=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
function picture(colored=true){
  const pixels=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const label=Darts.score(x-c,y-c)[1];
    let color=[116,116,116];
    if(colored){
      const sector=order.indexOf(Number(label.replace(/[DT]/,'')));
      if(label==='Bull'||(label.match(/^[DT]/)&&sector%2===0))color=[157,31,28];
      else if(label==='Outer Bull'||label.match(/^[DT]/))color=[25,137,72];
      else if(sector>=0)color=sector%2===0?[43,40,37]:[208,197,173];
    }
    const p=(y*w+x)*4;
    pixels.set([...color,255],p);
  }
  return pixels;
}
const img=picture();
const model=Darts.readBoardColors(img,w,h,project);
function correct(physical,geometry,error=3,image=img,colors=model){
  const point=Darts.checkHitColor(image,w,h,project(...physical),geometry,error,colors);
  assert.ok(Math.hypot(point[0]-geometry[0],point[1]-geometry[1])<=3);
  return Darts.score(...point)[1];
}
assert.equal(correct([0,-105],[0,-108]),'T20');
assert.equal(correct([0,-108],[0,-106]),'20');
assert.equal(correct([0,-165],[0,-158]),'20','large calibration errors are not snapped to the ring');
assert.equal(correct([0,-165],[0,-161.8]),'D20');
assert.equal(correct([0,-169],[0,-171]),'Fehlwurf','a miss is not upgraded using color');
assert.equal(correct([0,-121],[0,-128]),'20','clear interior uses geometry');
const plain=picture(false), plainModel=Darts.readBoardColors(plain,w,h,project);
assert.equal(correct([0,-104],[0,-108],3,plain,plainModel),'20','ambiguous palette leaves geometry intact');
const obscured=img.slice();
for(let y=c-105-1;y<=c-105+1;y++)for(let x=c-1;x<=c+1;x++){
  obscured.set([6,55,225,255],(y*w+x)*4);
}
assert.equal(correct([0,-105],[0,-108],3,obscured),'20','unknown color leaves geometry intact');
console.log('Passed: boundary checks for single/triple/double, miss, nonstandard palette and unknown colors');
