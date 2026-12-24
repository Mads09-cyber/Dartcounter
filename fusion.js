(function(root){
  function fusion({commit,turn,onRefine,resolve,wait=460,late=2200}){
    let pending=[],recent=[],active=new Set(),seen=new Set(),epoch=turn(),lagB=0;
    const distance=(a,b)=>Math.hypot(a.point[0]-b.point[0],a.point[1]-b.point[1]);
    function reset(){
      pending=[];
      recent=[];
      seen.clear();
      epoch=turn();
      lagB=0;
    }
    function submit(hit,now){
      if(epoch!==turn())reset();
      if(hit.turn!==epoch || !active.has(hit.camera))return;
      hit={...hit,rawStart:hit.start,start:hit.start-(hit.camera==='B'?lagB:0),at:now};
      recent=recent.filter(item=>now-item.at<late);
      // Exact retransmits must never consume the next throw, even from the same camera.
      if(hit.shotId){const id=hit.camera+':'+hit.shotId;if(seen.has(id))return;seen.add(id);}
      const duplicate=recent.filter(item=>{
        if(item.turn!==hit.turn||item.cameras.has(hit.camera))return false;
        if(pending.some(p=>p.camera!==hit.camera&&Math.abs(p.start-hit.start)+60<Math.abs(item.start-hit.start)))return false;
        const timeGap=Math.abs(item.start-hit.start);
        const separation=distance(item,hit);
        // A delayed report of the same impact can differ by one field in the other view.
        return timeGap<=100||(timeGap<=350&&separation<=Math.max(14,(item.error||0)+(hit.error||0)))||
          (timeGap<=180&&separation<=28);
      }).sort((a,b)=>Math.abs(a.start-hit.start)-Math.abs(b.start-hit.start)||distance(a,hit)-distance(b,hit))[0];
      if(duplicate){
        duplicate.cameras.add(hit.camera);
        duplicate.ids.push([hit.camera,hit.shotId]);
        onRefine?.(duplicate.observation,hit,resolve?.(duplicate.observation,hit));
        return;
      }
      if(recent.some(item=>!item.cameras.has(hit.camera)&&
          Math.abs(item.start-hit.start)<=late&&distance(item,hit)<=14)){
        hit.review='Mögliche Doppelmeldung';
      }
      pending.push(hit);
      flush(now);
    }
    function flush(now){
      if(epoch!==turn()){reset();return;}
      while(pending.length){
        const first=pending[0];
        const gap=hit=>Math.abs(hit.start-first.start);
        const partner=pending.slice(1).filter(hit=>hit.camera!==first.camera&&gap(hit)<=350&&(gap(hit)<=180||distance(hit,first)<=Math.max(20,(hit.error||0)+(first.error||0)))&&
          !pending.some(other=>other.camera===first.camera&&Math.abs(other.start-hit.start)+60<gap(hit)))
          .sort((a,b)=>gap(a)-gap(b))[0];
        if(!partner&&active.size>1&&now-first.at<wait)return;
        pending=pending.filter(hit=>hit!==first&&hit!==partner);
        const readings=partner?[first,partner]:[first];
        const cameras=new Set(readings.map(hit=>hit.camera));
        const conflict=partner&&(first.label!==partner.label||distance(first,partner)>12);
        if(partner&&!conflict){
          const measured=(partner.rawStart-first.rawStart)*(first.camera==='A'?1:-1);
          lagB=.75*lagB+.25*Math.max(-350,Math.min(350,measured));
        }
        const sameVisibility=partner&&Boolean(partner.partial)===Boolean(first.partial);
        const bothUncertain=Boolean(partner?.confirmation)===Boolean(first.confirmation);
        const usePartner=partner&&(sameVisibility?
          (bothUncertain?partner.error<first.error:!partner.confirmation):!partner.partial);
        const resolved=resolve?.(first,partner);
        const best=resolved||(usePartner?partner:first);
        const reason=resolved?resolved.review:conflict?'Kameras weichen ab':readings.find(hit=>hit.review)?.review;
        const source='Kamera '+[...cameras].sort().join('+');
        if(commit(best.label,source,best.position,{readings,picked:best,reason,turn:epoch})){
          recent.push({...best,observation:best,at:now,cameras,ids:readings.map(x=>[x.camera,x.shotId])});
        }
      }
    }
    function disconnect(camera){
      // A report already admitted to the current turn can be valid even if
      // its camera reconnects before the fusion window expires. Keep it
      // briefly, but make an uncorroborated reading require human review.
      pending=pending.map(hit=>hit.camera===camera?
        {...hit,confirmation:true,review:'Kameraverbindung unterbrochen · nach Aufnahme prüfen'}:hit);
      lagB=0;
    }
    return {submit,flush,reset,disconnect,setActive:ids=>{active=new Set(ids);},waiting:()=>pending.length>0};
  }
  if(typeof module!=='undefined')module.exports=fusion;
  else root.DartFusion=fusion;
})(globalThis);


