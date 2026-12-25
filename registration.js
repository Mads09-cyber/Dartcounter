'use strict';
(function(root){
  const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
  // Fit both bed edges in camera space. Map them to the shared, nominal
  // board so field probabilities, phone reports and two-camera fusion agree.
  function refine(fit,image,width,height){
    const step=Math.PI/10,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
    function chroma(x,y){
      if(!(x>=0&&y>=0&&x<width-1&&y<height-1))return 0;
      const u=Math.floor(x),v=Math.floor(y),fx=x-u,fy=y-v;
      const k=4*(u+width*v),row=4*width;
      function channel(c){
        const i=k+c;
        return (image[i]*(1-fx)+image[i+4]*fx)*(1-fy)+
          (image[i+row]*(1-fx)+image[i+row+4]*fx)*fy;
      }
      const r=channel(0),g=channel(1),b=channel(2);
      if(Math.max(r,g)<b+4||Math.abs(r-g)<8)return 0;
      return (r-g)/Math.max(92,r+g);
    }
    function scan(angle,radius){
      const dx=Math.sin(angle),dy=-Math.cos(angle);
      const project=d=>fit.project(dx*(radius+d),dy*(radius+d));
      const a=project(-4),b=project(4);
      if(Math.hypot(a[0]-b[0],a[1]-b[1])<4)return null;
      const samples=[];
      for(let k=-48;k<=48;k++)samples.push(chroma(...project(k/4)));
      // Independently locate the two physical edges instead of assuming
      // the nominal centre is already inside the coloured bed.
      const background=median([...samples.slice(0,5),...samples.slice(-5)]);
      let best=null;
      for(const sign of [-1,1]){
        const strengths=samples.map(v=>(v-background)*sign);
        const peak=Math.max(...strengths.slice(16,-16));
        if(peak<.075)continue;
        const threshold=Math.max(.055,peak*.40);
        const match=i=>strengths[i]>=threshold&&samples[i]*sign>.04;
        for(let i=1;i<96;i++){
          if(!match(i))continue;
          const lo=i;while(i<96&&match(i+1))i++;
          const hi=i,span=(hi-lo+1)/4,offset=(lo+hi-96)/8;
          if(lo<=1||hi>=95||span<4.5||span>11||Math.abs(offset)>6)continue;
          const quality=peak*span/(1+Math.abs(offset)*.12);
          if(!best||quality>best.quality)best={sign,offset,span,quality};
        }
      }
      return best;
    }
    function measure(radius,i){
      const rays=[-.105,-.07,-.035,0,.035,.07,.105]
        .map(skew=>scan(i*step+skew,radius)).filter(Boolean);
      if(rays.length<4)return null;
      const sign=median(rays.map(r=>r.sign));
      const same=rays.filter(r=>r.sign===sign);
      if(same.length<4)return null;
      const center=median(same.map(r=>r.offset)),span=median(same.map(r=>r.span));
      const valid=same.filter(r=>Math.abs(center-r.offset)<=1&&Math.abs(span-r.span)<=1.5);
      if(valid.length<4)return null;
      return {center:median(valid.map(r=>r.offset)),span:median(valid.map(r=>r.span)),sign};
    }
    let count=0;
    const rings=[103,166].map(radius=>{
      const row=Array.from({length:20},(_,i)=>measure(radius,i));
      const supported=row.map((bed,i)=>{
        const adjacent=[row[(i+19)%20],row[(i+1)%20]].filter(n=>n&&bed&&n.sign!==bed.sign&&Math.abs(n.center-bed.center)<=3.5);
        return adjacent.length?bed:null;
      });
      const trusted=supported.filter(Boolean);
      return supported.map((bed,i)=>{
        if(bed)count++;
        else if(trusted.length>=8){
          const neighbours=[];
          for(let gap=1;gap<=3;gap++)for(const j of [(i+20-gap)%20,(i+gap)%20])if(supported[j])neighbours.push(supported[j]);
          const pool=neighbours.length>=2?neighbours:trusted;
          bed={center:median(pool.map(n=>n.center)),span:median(pool.map(n=>n.span))};
        }
        const offset=bed?clamp(bed.center,-5,5):0,half=bed?clamp(bed.span/2,2.75,5):4;
        return [radius+offset-half,radius+offset+half];
      });
    });
    const target=[20,99,107,162,170,190];
    function correct(x,y,forward){
      const r=Math.hypot(x,y);
      if(r<=20||r>=190||!Number.isFinite(r))return [x,y];
      const sector=(Math.atan2(x,-y)/step+20)%20,i=Math.floor(sector)%20;
      // Retain the local width inside each bed and blend across sector wires.
      const t=clamp((sector-Math.floor(sector)-.32)/.36,0,1);
      const measured=[20];
      for(const row of rings){
        const a=row[i],b=row[(i+1)%20];
        measured.push(a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]));
      }
      measured.push(190);
      const from=forward?target:measured,to=forward?measured:target;
      let j=1;
      while(r>from[j])j++;
      const scale=(to[j-1]+(r-from[j-1])*(to[j]-to[j-1])/(from[j]-from[j-1]))/r;
      return [x*scale,y*scale];
    }
    return {...fit,count,map:(x,y)=>correct(...fit.map(x,y),false),
      project:(x,y)=>fit.project(...correct(x,y,true))};
  }
  // Estimate translation from high-contrast board edges in different quadrants.
  function tracker(empty,width,height,pixels){
    const samples=[];
    const stride=Math.max(1,Math.floor(pixels.length/5000));
    for(let n=0;n<pixels.length;n+=stride){
      const i=pixels[n],x=i%width,y=Math.floor(i/width),k=i*4+1;
      if(x<6||y<6||x>=width-6||y>=height-6)continue;
      const horizontal=empty[k+4]-empty[k-4],vertical=empty[k+4*width]-empty[k-4*width];
      if(Math.max(Math.abs(horizontal),Math.abs(vertical))>45)samples.push([k,horizontal,vertical]);
    }
    return image=>{
      if(samples.length<65)return image;
      function cost(dx,dy){
        let sum=0;
        const shift=(dy*width+dx)*4;
        for(const [k,h,v] of samples){
          const p=k+shift;
          sum+=Math.min(140,Math.abs(image[p+4]-image[p-4]-h)+Math.abs(image[p+4*width]-image[p-4*width]-v));
        }
        return sum/samples.length;
      }
      const initial=cost(0,0);
      if(initial<32)return image;
      let best=initial,offset=0;
      for(let y=-3;y<=3;y++)for(let x=-3;x<=3;x++){
        const error=cost(x,y);
        if(error<best){best=error;offset=(y*width+x)*4;}
      }
      if(best>55||best>initial*.62)return image;
      image.copyWithin(Math.max(0,-offset),Math.max(0,offset));
      return image;
    };
  }
  root.BoardRegistration={refine,tracker};
})(globalThis);

