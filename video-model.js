'use strict';
(function(root){
  const node=typeof module==='object'&&module.exports;
  const darts=node?require('./vision.js'):root.Darts;
  const tips=node?require('./dart-tip-model.js'):root.DartTipModel;
  const sectors=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
  const anchors=[...[170,107].flatMap((r,k)=>[0,5,10,15].map(i=>{
    const a=(i+.5)*Math.PI/10;
    return {text:(k?'Äußerer Triple-Draht':'Äußerer Double-Draht')+' zwischen '+sectors[i]+' und '+sectors[i+1],
      point:[r*Math.sin(a),-r*Math.cos(a)]};
  })),{text:'Mitte des Bulls',point:[0,0]}];
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const label=p=>{
    if(!p||!p.every(Number.isFinite))return null;
    const h=darts.score(...p);
    return h[0]===0?'0':h[0]===25?'25':h[1];
  };
  const labels=['0','25','Bull',...Array.from({length:20},(_,i)=>String(i+1)),
    ...Array.from({length:20},(_,i)=>'D'+(i+1)),...Array.from({length:20},(_,i)=>'T'+(i+1))];
  function calibration(points,w,h){
    if(points.length!==9||!points.every(p=>Array.isArray(p)&&p.length===2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&p[0]>=0&&p[0]<w&&p[1]>=0&&p[1]<h))throw Error('Markiere alle neun Punkte im Bild.');
    const fit=darts.fitBoard(anchors.map(a=>a.point),points);
    if(Math.max(...fit.residuals)>5)throw Error('Kalibrierung weicht um mehr als 5 mm ab. Prüfe die Markierungen.');
    const spans=Array.from({length:12},(_,i)=>{
      const a=i*Math.PI/12, p=[170*Math.sin(a),170*Math.cos(a)];
      return distance(fit.project(...p),fit.project(-p[0],-p[1]));
    });
    if(!spans.every(Number.isFinite)||Math.min(...spans)<100)throw Error('Die Scheibe ist zu klein oder die Perspektive unplausibel.');
    return fit;
  }
  function pose(points,w,h){
    return {aspect:w/h,xy:points.flatMap(([x,y])=>[Math.round(x/w*1000),Math.round(y/h*1000)])};
  }
  function validPose(p){
    return !!p&&Number.isFinite(p.aspect)&&p.aspect>.1&&p.aspect<10&&Array.isArray(p.xy)&&p.xy.length===18&&
      p.xy.every(v=>Number.isInteger(v)&&v>=0&&v<=1000);
  }
  function poseMatches(a,b){return validPose(a)&&validPose(b)&&Math.abs(a.aspect/b.aspect-1)<.015&&a.xy.every((v,i)=>Math.abs(v-b.xy[i])<=20)}
  function validModel(m){return !!m&&m.version===1&&tips.validWeights(m.weights)&&Array.isArray(m.poses)&&m.poses.length>0&&m.poses.length<=16&&m.poses.every(validPose)}
  function usableWeights(m,points,w,h){
    if(!validModel(m)||!Array.isArray(points)||points.length!==9||!points.every(p=>p?.length===2))return null;
    const live=pose(points,w,h);
    return m.poses.some(p=>poseMatches(p,live))?m.weights:null;
  }
  function analyse(before,after,w,h,fit,direction){
    if(before.length!==w*h*4||after.length!==before.length)throw Error('Bildgröße geändert. Neue Kalibrierung nötig.');
    const shift=[0,0,0].map((_,c)=>{
      const values=[];
      for(let i=0;i<w*h;i+=Math.max(1,Math.floor(w*h/1600)))values.push(after[4*i+c]-before[4*i+c]);
      values.sort((a,b)=>a-b);return values[Math.floor(values.length/2)];
    });
    const signal=new Uint8Array(w*h);
    let count=0,threshold=18;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      const v=Math.max(Math.abs(after[i]-before[i]-shift[0]),Math.abs(after[i+1]-before[i+1]-shift[1]),Math.abs(after[i+2]-before[i+2]-shift[2]));
      if(v<threshold)continue;
      const p=fit.map(x,y);
      if(!p.every(Number.isFinite)||Math.hypot(...p)>195)continue;
      signal[y*w+x]=v;count++;
    }
    if(count>w*h*.045)return {candidates:[],reason:'Große Bildänderung. Kameraschnitt, Hand oder Beleuchtungswechsel prüfen.'};
    if(count<12)return {candidates:[],reason:'Keine eindeutige Bildänderung zwischen den Aufnahmen.'};
    // Same component search as the live engine, simplified to two confirmed still frames.
    const options={minPixels:16,minLength:11,ratio:2.6,alignment:.28,accept:s=>{
      const p=fit.map(...s.point);return p.every(Number.isFinite)&&Math.hypot(...p)<=190;
    }};
    const shape=darts.findDart(signal,w,h,threshold,direction,options);
    if(!shape)return {candidates:[],reason:'Kein eindeutiger neuer Dart erkannt. Die Markierung kann trotzdem als Prüfbeispiel gespeichert werden.'};
    const round=n=>Math.round(n*1000)/1000;
    const candidates=tips.candidates(before,after,w,h,shape.point,shape.axis,fit.map).map(c=>({
      point:c.point.map(round),values:c.values.map(round),offset:round(c.offset)
    }));
    return {basePoint:fit.map(...shape.point),candidates,reason:candidates.length?'Spitzenkandidaten gefunden.':'Spitze außerhalb des trainierbaren Bereichs.'};
  }
  function validRow(r){
    return r&&typeof r.id==='string'&&typeof r.clip==='string'&&['train','A','B'].includes(r.role)&&validPose(r.pose)&&
      Array.isArray(r.target)&&r.target.length===2&&r.target.every(Number.isFinite)&&Math.hypot(...r.target)<=195&&labels.includes(r.field)&&
      Array.isArray(r.candidates)&&r.candidates.length<=60&&r.candidates.every(c=>Array.isArray(c.point)&&c.point.length===2&&c.point.every(Number.isFinite)&&
        Array.isArray(c.values)&&c.values.length===26&&c.values.every(v=>Number.isFinite(v)&&Math.abs(v)<=2)&&Number.isFinite(c.offset)&&c.offset>=0&&c.offset<=6.01);
  }
  function fit(rows){
    const checked=rows.filter(validRow);
    const roles=new Map();
    for(const r of checked){
      if(!roles.has(r.clip))roles.set(r.clip,new Set());
      roles.get(r.clip).add(r.role);
    }
    const clean=checked.filter(r=>roles.get(r.clip).size===1);
    const counts=rows=>new Map([...new Set(rows.map(r=>r.clip))].map(clip=>[clip,rows.filter(r=>r.clip===clip).length]));
    const train=clean.filter(r=>r.role==='train');
    const pairs=[];
    for(const r of train){
      const ranked=r.candidates.map(c=>({c,d:distance(c.point,r.target)})).sort((a,b)=>a.d-b.d);
      if(!ranked.length||ranked[0].d>2.5)continue;
      const best=ranked[0];
      const other=ranked.slice(1).filter(t=>t.d-best.d>=1);
      if(other.length)pairs.push({clip:r.clip,diffs:other.map(t=>best.c.values.map((v,i)=>v-t.c.values[i])),
        offsets:other.map(t=>best.c.offset-t.c.offset)});
    }
    const ready=pairs.length>=30&&[...counts(pairs).values()].filter(n=>n>=5).length>=2;
    const weights=tips.initialWeights(),initial=weights.slice();
    if(ready){
      // Pairwise logistic loss: candidate nearest the manually annotated tip should rank higher.
      // L2 regularisation toward the previous model limits drift.
      for(let epoch=0;epoch<65;epoch++){
        const gradient=new Float64Array(weights.length);
        for(const row of pairs){
          for(let j=0;j<row.diffs.length;j++){
            const diff=row.diffs[j];let z=-.075*row.offsets[j];
            for(let k=0;k<weights.length;k++)z+=weights[k]*diff[k];
            const factor=1/(1+Math.exp(Math.max(-40,Math.min(40,z))))/row.diffs.length;
            for(let k=0;k<weights.length;k++)gradient[k]+=factor*diff[k];
          }
        }
        for(let k=0;k<weights.length;k++)weights[k]=Math.max(-20,Math.min(20,weights[k]+.8*(gradient[k]/pairs.length-.012*(weights[k]-initial[k]))));
      }
    }
    const result={total:rows.length,usable:pairs.length,trainClips:counts(pairs).size,ready,models:{},stats:{}};
    for(const role of ['A','B']){
      const test=clean.filter(r=>r.role===role);
      let baseline=0,trained=0,gains=0,losses=0,oldError=0,newError=0,measured=0;
      const improvedClips=new Set(),poses=[];
      for(const row of test){
        const old=tips.choose(row.candidates),next=ready?tips.choose(row.candidates,weights):old;
        const oldOk=label(old)===row.field,nextOk=label(next)===row.field;
        baseline+=Number(oldOk);trained+=Number(nextOk);
        if(nextOk&&!oldOk){gains++;improvedClips.add(row.clip);}
        if(oldOk&&!nextOk)losses++;
        if(old&&next){oldError+=distance(old,row.target);newError+=distance(next,row.target);measured++;}
        if(!poses.some(p=>poseMatches(p,row.pose)))poses.push(row.pose);
      }
      const pass=ready&&test.length>=20&&[...counts(test).values()].filter(n=>n>=5).length>=2&&
        gains>=2&&improvedClips.size>=2&&losses===0&&measured>=15&&newError<=oldError&&
        test.every(r=>poseMatches(r.pose,test[0].pose));
      result.stats[role]={total:test.length,clips:counts(test).size,baseline,trained,gains,losses,pass,
        oldError:measured?oldError/measured:null,newError:measured?newError/measured:null};
      if(pass)result.models[role]={version:1,weights:weights.map(v=>Math.round(v*1e6)/1e6),poses};
    }
    return result;
  }
  const api={anchors,labels,label,calibration,pose,validPose,poseMatches,validModel,usableWeights,analyse,validRow,fit};
  if(node)module.exports=api;else root.FrogVideoModel=api;
})(globalThis);
