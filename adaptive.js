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
  // Learn a camera-specific *tip localisation* bias at an independently
  // validated wire. Never alter the official board radii or infer a target
  // from the player's score. Split by complete visits, not individual views.
  const D=typeof module==='object'?require('./vision.js'):root.Darts;
  const label=p=>{const [n,l]=D.score(...p);return n===0?'0':n===25?'25':l;};
  const edges=[{r:99,ring:'T'},{r:107,ring:'T'},{r:162,ring:'D'},{r:170,ring:'D'}];
  function shifted(point,edge,offset){
    const r=Math.hypot(...point);if(!r)return point.slice();
    const weight=Math.max(0,Math.min(1,(8-Math.abs(r-edge))/4));
    return point.map(v=>v*(r+offset*weight)/r);
  }
  function fitGeometry(samples){
    const groups=new Map();
    for(const row of samples)for(const view of row?.views||[]){
      if(!valid(view.patch)||view.partial||!Array.isArray(view.position)||view.position.length!==2||
          !view.position.every(Number.isFinite)||!['A','B'].includes(view.camera)||!row.visit)continue;
      const key=view.camera+':'+view.patch.pose.join(',');
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push({...view,field:row.field,visit:row.visit});
    }
    const profiles=[];
    for(const group of groups.values()){
      const visits=[...new Set(group.map(v=>v.visit))];
      if(visits.length<6)continue;
      const hold=new Set(visits.slice(-Math.ceil(visits.length/3)));
      for(const {r:edge,ring} of edges){
        // Use only physically adjacent outcomes in the same sector. Gross
        // tip errors do not teach a spurious ring enlargement.
        const usable=group.filter(v=>{
          const r=Math.hypot(...v.position),base=label(v.position);
          if(Math.abs(r-edge)>6||base!==v.base)return false;
          const sector=D.score(...v.position)[1].replace(/^[DT]/,'');
          if(edge===170&&base==='0')return false;
          return /^\d+$/.test(sector)&&[sector,ring+sector,...(edge===170?['0']:[])].includes(v.field);
        });
        const train=usable.filter(v=>!hold.has(v.visit)),test=usable.filter(v=>hold.has(v.visit));
        if(train.length<6||test.length<3||new Set(train.map(v=>v.visit)).size<3||
            new Set(test.map(v=>v.visit)).size<2)continue;
        function evaluate(list,offset){
          let before=0,after=0,loss=0,gain=0;
          for(const row of list){
            const a=row.base===row.field,b=label(shifted(row.position,edge,offset))===row.field;
            before+=Number(a);after+=Number(b);loss+=Number(a&&!b);gain+=Number(!a&&b);
          }
          return {before,after,loss,gain,n:list.length};
        }
        let best=null;
        for(let i=-6;i<=6;i++){
          const offset=i/2,report=evaluate(train,offset);
          const merit=report.gain-2*report.loss-.025*Math.abs(offset);
          if(!best||merit>best.merit)best={offset,report,merit};
        }
        if(!best.offset||best.report.gain<2||best.report.loss>1)continue;
        const checked=evaluate(test,best.offset);
        if(checked.gain<1||checked.loss!==0)continue;
        profiles.push({camera:group[0].camera,pose:group[0].patch.pose.slice(),edge,offset:best.offset,
          train:best.report,test:checked});
      }
    }
    return profiles;
  }
  function validProfile(p){
    return p&&['A','B'].includes(p.camera)&&Array.isArray(p.pose)&&p.pose.length===18&&
      p.pose.every(v=>Number.isInteger(v)&&v>=0&&v<=1000)&&edges.some(e=>e.r===p.edge)&&
      Number.isFinite(p.offset)&&Math.abs(p.offset)<=3&&p.test?.gain>=1&&p.test?.loss===0;
  }
  function correctGeometry(profiles,q){
    if(q.partial||!valid(q.patch)||!Array.isArray(q.position)||!q.position.every(Number.isFinite))return null;
    const r=Math.hypot(...q.position);
    const options=(profiles||[]).filter(p=>validProfile(p)&&p.camera===q.camera&&
      p.pose.every((x,i)=>Math.abs(x-q.patch.pose[i])<=12)&&Math.abs(r-p.edge)<=6)
      .sort((a,b)=>Math.abs(r-a.edge)-Math.abs(r-b.edge)||b.test.n-a.test.n);
    for(const p of options){
      const moved=shifted(q.position,p.edge,p.offset),next=label(moved),base=label(q.position);
      if(next!==base&&base===q.base)return {point:moved,label:next,profile:p};
    }
    return null;
  }
  const api={capture,valid,fit,fitGeometry,correctGeometry,validProfile,shifted};

  if(typeof module==='object')module.exports=api;
  else root.FrogAdaptive=api;
})(globalThis);

