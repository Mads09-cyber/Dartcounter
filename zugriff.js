(()=>{
 const {url,key}=window.frogProject||{};
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)||!/^sb_publishable_[\w-]+$/.test(key))return;
 window.frogRequest=async(path,data,token,keepalive=false)=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
   const response=await fetch(url+path,{method:'POST',headers:{apikey:key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,keepalive});
   if(!response.ok)throw Error(String(response.status));
   return response.status===204?null:response.json();
  }finally{clearTimeout(timer)}
 };
})();
