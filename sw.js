const CACHE="colloexpres-v58";
const CORE=["./","./index.html","./styles.css?v=27","./app.js?v=26","./pepa-musica.js?v=2","./manifest.webmanifest"];
self.addEventListener("install",event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 await Promise.all(CORE.map(async url=>{try{const response=await fetch(url,{cache:"reload"});if(response.ok)await cache.put(url,response);}catch(_){}}));
 await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(key=>key.startsWith("colloexpres-")&&key!==CACHE).map(key=>caches.delete(key)));
 await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
 const request=event.request;
 if(request.method!=="GET"||new URL(request.url).origin!==self.location.origin)return;
 const url=new URL(request.url);
 const isCore=url.pathname.endsWith("/")||/\\.(html|css|js|webmanifest)$/.test(url.pathname);
 if(!isCore)return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  try{
   const fresh=await fetch(request,{cache:"no-store"});
   if(fresh.ok)await cache.put(request,fresh.clone());
   return fresh;
  }catch(error){
   const cached=await cache.match(request);
   if(cached)return cached;
   if(request.mode==="navigate"){
    const shell=await cache.match("./index.html");
    if(shell)return shell;
   }
   throw error;
  }
 })());
});
