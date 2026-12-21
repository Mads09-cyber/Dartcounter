'use strict';
(function(root){
  // Two 16 x 16 luminance patches. Sampling scale follows the projected wire.
  function capture(before,after,width,height,tip,anchors,scale){
    const step=Math.max(1,Math.min(5,Math.round(2/scale)));
    let data='';
    for(const frame of [before,after]){
      for(let y=-8;y<8;y++)for(let x=-8;x<8;x++){
        const u=Math.max(0,Math.min(width-1,Math.round(tip[0]+x*step)));
        const v=Math.max(0,Math.min(height-1,Math.round(tip[1]+y*step)));
        const k=(v*width+u)*4;
        data+=String.fromCharCode((frame[k]*3+frame[k+1]*6+frame[k+2])/10);
      }
    }
    const pose=anchors.flatMap(([x,y])=>[Math.round(x/width*1000),Math.round(y/height*1000)]);
    return {image:btoa(data),pose};
  }
  function valid(patch){
    return patch&&typeof patch.image==='string'&&/^[A-Za-z0-9+/]{683}=$/.test(patch.image)&&
      Array.isArray(patch.pose)&&patch.pose.length===18&&patch.pose.every(n=>Number.isInteger(n)&&n>=0&&n<=1000);
  }
  function describe(row){
    const bytes=atob(row.patch.image);
    const vector=[];
    for(let i=0;i<256;i++){
      const before=bytes.charCodeAt(i);
      vector.push(before/255,(bytes.charCodeAt(256+i)-before)/128);
    }
    return {...row,vector};
  }
  function distance(a,b){
    if(a.camera!==b.camera||a.partial!==b.partial)return Infinity;
    if(a.patch.pose.some((v,i)=>Math.abs(v-b.patch.pose[i])>15))return Infinity;
    const mm=Math.hypot(a.position[0]-b.position[0],a.position[1]-b.position[1]);
    if(mm>12)return Infinity;
    let delta=0;
    for(let i=0;i<a.vector.length;i++)delta+=(a.vector[i]-b.vector[i])**2;
    const rms=Math.sqrt(delta/a.vector.length);
    return rms>.42?Infinity:mm+18*rms;
  }
  function vote(train,query){
    const nearby=[];
    for(const row of train){
      if(row.visit===query.visit||row.id===query.id)continue;
      const gap=distance(row,query);
      if(Number.isFinite(gap))nearby.push({row,gap});
    }
    nearby.sort((a,b)=>a.gap-b.gap);
    const neighbours=nearby.slice(0,5);
    if(neighbours.length<3)return query.base;
    const votes=new Map();
    for(const {row} of neighbours)votes.set(row.field,(votes.get(row.field)||0)+1);
    for(const [field,count] of votes){
      if(count>=3&&count/neighbours.length>=.75&&query.choices.includes(field))return field;
    }
    return query.base;
  }
  function fit(samples){
    // Both views of one dart stay in the same visit and count as one throw.
    // The old single-view format remains usable without a migration.
    const rows=samples.flatMap(row=>Array.isArray(row?.views)?
      row.views.map(view=>({...view,field:row.field,id:row.id,visit:row.visit})):[row])
      .filter(r=>r&&valid(r.patch)&&r.visit!=null&&Array.isArray(r.choices)&&r.choices.length&&
        Array.isArray(r.position)&&r.position.length===2&&r.position.every(Number.isFinite)).map(describe);
    const groups=[...new Set(rows.map(r=>r.visit))];
    const held=new Set(groups.slice(-Math.ceil(groups.length/3)));
    const train=rows.filter(r=>!held.has(r.visit));
    const test=rows.filter(r=>held.has(r.visit));
    const throws=list=>new Set(list.map(r=>r.id)).size;
    const ready=throws(train)>=8&&throws(test)>=4&&held.size>=2;
    let baseline=0,correct=0;
    const improved=new Set(), checks=[];
    if(ready)for(const r of test){
      const prediction=vote(train,r);
      checks.push({r,gain:Number(prediction===r.field)-Number(r.base===r.field)});
      if(r.base===r.field)baseline++;
      if(prediction===r.field){
        correct++;
        if(prediction!==r.base)improved.add(r.visit);
      }
    }
    const active=ready&&correct>=baseline+2&&improved.size>=2&&!checks.some(c=>c.gain<0);
    return {count:rows.length,throws:throws(rows),ready,active,baseline,correct,test:test.length,
      predict(q){
        if(!active||!valid(q.patch))return q.base;
        const query=describe(q);
        const suggestion=vote(train,query);
        if(suggestion===q.base)return q.base;
        // A successful camera or region cannot activate another one.
        const visits=new Set();
        let gain=0;
        for(const item of checks){
          if(!item.gain||!Number.isFinite(distance(item.r,query)))continue;
          gain+=item.gain;
          if(item.gain>0)visits.add(item.r.visit);
        }
        return gain>0&&visits.size>=2?suggestion:q.base;
      }};
  }
  const api={capture,valid,fit};
  if(typeof module==='object')module.exports=api;
  else root.FrogAdaptive=api;
})(globalThis);
