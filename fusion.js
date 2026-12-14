(function(root){
  function fusion({commit,turn,wait=460,late=2200}){
    let pending=[],recent=[],active=new Set(), epoch=turn(),lagB=0;
    const distance=(a,b)=>Math.hypot(a.point[0]-b.point[0],a.point[1]-b.point[1]);
    function reset(now=0){pending=[];recent=recent.filter(hit=>now-hit.at<late);epoch=turn();}
    function submit(hit,now){
      if(epoch!==turn())reset(now);
      if(hit.turn!==epoch || !active.has(hit.camera))return;
      const rawStart=hit.start;
      hit={...hit,rawStart,start:rawStart-(hit.camera==='B'?lagB:0)};
      recent=recent.filter(item=>now-item.at<late);
      const old=recent.find(item=>!item.cameras.has(hit.camera) &&
        Math.abs(item.start-hit.start)<=late && distance(item,hit)<=Math.max(14,item.error+hit.error));
      if(old){old.cameras.add(hit.camera);return;}
      pending.push({...hit,at:now,solo:active.size<2});
      flush(now);
    }
    function flush(now,force=false){
      if(epoch!==turn()){reset(now);return;}
      while(pending.length){
        const first=pending[0];
        const cost=(a,b)=>Math.abs(a.start-b.start)+distance(a,b)*.65;
        const partner=pending.slice(1).filter(hit=>hit.camera!==first.camera &&
          Math.abs(hit.start-first.start)<=900 &&
          (distance(first,hit)<=36 || Math.abs(hit.start-first.start)<=110) &&
          !pending.some(other=>other!==first&&other.camera===first.camera&&cost(other,hit)+90<cost(first,hit)))
          .sort((a,b)=>cost(first,a)-cost(first,b))[0];
        if(!partner&&!first.solo&&!force&&now-first.at<wait)return;
        pending=pending.filter(hit=>hit!==first&&hit!==partner);
        if(partner&&distance(first,partner)<=12&&first.label===partner.label){
          const measured=(partner.rawStart-first.rawStart)*(first.camera==='A'?1:-1);
          lagB=.75*lagB+.25*Math.max(-650,Math.min(650,measured));
        }
        const best=partner&&partner.error<first.error?partner:first;
        const cameras=new Set([first.camera,...(partner?[partner.camera]:[])]);
        const review=partner&&(first.label!==partner.label||distance(first,partner)>12)?
          'Abweichung '+first.camera+' '+first.label+' / '+partner.camera+' '+partner.label:best.review;
        const source='Kamera '+[...cameras].sort().join('+')+(review?' · '+review:'');
        if(commit(best.label,source,best.position))recent.push({...best,at:now,cameras});
      }
    }
    return {submit,flush,reset,setActive:ids=>{active=new Set(ids);},waiting:()=>pending.length>0};
  }
  if(typeof module!=='undefined')module.exports=fusion;
  else root.DartFusion=fusion;
})(globalThis);
