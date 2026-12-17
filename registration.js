'use strict';
(function(root){
  const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
  // Measure the coloured beds on both sides of each radial wire. A local
  // radial correction can absorb smooth lens errors left by the homography.
  function refine(fit,image,width,height){
    const step=Math.PI/10;
    function coloured(angle,radius){
      const xy=fit.project(radius*Math.sin(angle),-radius*Math.cos(angle));
      const [x,y]=xy.map(Math.round);
      if(x<0||y<0||x>=width||y>=height)return false;
      const i=4*(y*width+x);
      const r=image[i],g=image[i+1],b=image[i+2];
      return Math.abs(r-g)>Math.max(20,(r+g)*.15)&&Math.max(r,g)>b+12;
    }
    const rings=[103,166].map(radius=>{
      const offsets=Array.from({length:20},(_,sector)=>{
        const centers=[];
        for(const skew of [-.09,-.045,0,.045,.09]){
          const hits=[];
          for(let d=-7;d<=7;d+=.5)if(coloured(sector*step+skew,radius+d))hits.push(d);
          const span=hits.at(-1)-hits[0];
          if(span>=4&&span<=10&&hits.length>=8)centers.push((hits[0]+hits.at(-1))/2);
        }
        if(centers.length<3)return null;
        const center=median(centers);
        return Math.abs(center)<=3&&centers.filter(c=>Math.abs(center-c)<=1).length>=3?center:null;
      });
      return offsets.map((value,i)=>{
        const nearby=[offsets[(i+19)%20],value,offsets[(i+1)%20]].filter(v=>v!==null);
        return nearby.length>=2?Math.max(-2,Math.min(2,median(nearby))):null;
      });
    });
    const count=rings.flat().filter(x=>x!==null).length;
    if(count<20)return fit;
    function correct(x,y,sign){
      const radius=Math.hypot(x,y);
      if(radius<20)return [x,y];
      const sector=(Math.atan2(x,-y)/step+20)%20;
      const i=Math.floor(sector),t=sector-i;
      const [triple,double]=rings.map(row=>(row[i]??0)*(1-t)+(row[(i+1)%20]??0)*t);
      const delta=radius<103?triple*(radius-20)/83:triple+(double-triple)*Math.min(1,(radius-103)/63);
      const scale=1+sign*delta/radius;
      return [x*scale,y*scale];
    }
    return {...fit,count,map:(x,y)=>correct(...fit.map(x,y),-1),
      project:(x,y)=>fit.project(...correct(x,y,1))};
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
