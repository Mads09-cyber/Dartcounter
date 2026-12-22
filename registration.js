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
      if(Math.max(r,g)<b+8||Math.abs(r-g)<12)return 0;
      return (r-g)/Math.max(92,r+g);
    }
    function scan(angle,radius){
      const dx=Math.sin(angle),dy=-Math.cos(angle);
      const project=d=>fit.project(dx*(radius+d),dy*(radius+d));
      const a=project(-4),b=project(4);
      if(Math.hypot(a[0]-b[0],a[1]-b[1])<4)return null;
      const samples=[];
      for(let k=-36;k<=36;k++)samples.push(chroma(...project(k/4)));
      // Compare with the neighbouring single beds (also the surround at D).
      const edge=median([...samples.slice(0,5),...samples.slice(-5)]);
      const center=median(samples.slice(30,43))-edge;
      if(Math.abs(center)<.13)return null;
      const sign=Math.sign(center),threshold=Math.max(.105,Math.abs(center)*.50);
      const match=i=>(samples[i]-edge)*sign>=threshold&&samples[i]*sign>.075;
      let mid=36;
      if(!match(mid)){
        mid=[35,37,34,38,33,39].find(match);
        if(mid===undefined)return null;
      }
      let lo=mid,hi=mid;
      while(lo>0&&match(lo-1))lo--;
      while(hi<72&&match(hi+1))hi++;
      const span=(hi-lo+1)/4,offset=(lo+hi-72)/8;
      if(lo===0||hi===72||span<4.75||span>11||Math.abs(offset)>3)return null;
      return {sign,offset,span};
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
      return row.map((bed,i)=>{
        const left=row[(i+19)%20],right=row[(i+1)%20];
        // Ignore isolated coloured clutter. Trust a local bed when at least
        // one neighbouring sector has a plausible opposite colour.
        const adjacent=[left,right].filter(n=>n&&bed&&n.sign!==bed.sign&&Math.abs(n.center-bed.center)<=2);
        let offset=0,half=4,pad=.25;
        if(adjacent.length){
          count++;
          const avg=adjacent.reduce((sum,n)=>sum+n.center,0)/adjacent.length;
          offset=clamp(.8*bed.center+.2*avg,-2.5,2.5);
          half=clamp(bed.span/2,3.8,4.7);
          pad=.45;
        }
        // Slight allowance at the single wires. Never add padding on
        // the miss side of the outer double wire.
        return [radius+offset-half-pad,radius+offset+half+(radius===103?pad:0)];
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
