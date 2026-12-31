import {post} from './controls.js';

export function assetCache(tabs,page,signal){
  const assets=new Map();
  // Keep a small amount of parallelism and let a fresh snapshot skip the
  // old backlog. A tab opened while its disk read was queued takes priority.
  let generation=0;
  const lanes=[Promise.resolve(),Promise.resolve()];
  let cursor=0;
  function clear(){
    generation++;
    assets.clear();
    lanes.fill(Promise.resolve());
  }
  signal.addEventListener('abort',clear,{once:true});
  async function asset(url,kind){
    try{
      const base=new URL(page().entry,'https://local.invalid/');
      const u=new URL(url,base);
      if(u.origin!==base.origin) return;
      const entry=decodeURIComponent(u.pathname.slice(1));
      if((kind==='css'||kind==='sheet') && !entry.endsWith('.css')) return;
      if(kind==='image' && !/\.(?:png|jpe?g|webp|avif|gif|svg|ico)$/i.test(entry)) return;
      if(tabs.has(entry)){
        const t=tabs.get(entry);
        return kind==='sheet'?{entry,text:t.text,digest:t.digest,managed:t.managed}:t.text;
      }
      const stamp=generation;
      if(!assets.has(entry)){
        const lane=cursor++%lanes.length;
        const next=lanes[lane].then(()=>{
          if(stamp!==generation || signal.aborted)return;
          return post('work/read',{entry},signal);
        });
        if(assets.size>=128)assets.delete(assets.keys().next().value);
        assets.set(entry,next);
        next.catch(()=>{if(assets.get(entry)===next)assets.delete(entry);});
        lanes[lane]=next.then(()=>{},()=>{});
      }
      const job=assets.get(entry);
      assets.delete(entry);
      assets.set(entry,job);
      const data=await job;
      if(signal.aborted || !data || stamp!==generation)return;
      if(tabs.has(entry)){
        const {text,digest,managed}=tabs.get(entry);
        return kind==='sheet'?{entry,text,digest,managed}:text;
      }
      if(kind==='sheet')return {entry,...data};
      return kind==='css'?data.text:data.image;
    }catch{return;}
  }
  return {asset,clear};
}
