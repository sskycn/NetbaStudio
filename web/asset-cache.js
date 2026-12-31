import {post} from './controls.js';

export function assetCache(tabs,page,signal){
  const assets=new Map();
  let reading=Promise.resolve();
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
      if(!assets.has(entry)){
        const next=reading.then(()=>post('work/read',{entry},signal));
        if(assets.size>=128)assets.delete(assets.keys().next().value);
        assets.set(entry,next);
        next.catch(()=>{if(assets.get(entry)===next)assets.delete(entry);});
        reading=next.catch(()=>{});
      }
      const data=await assets.get(entry);
      if(kind==='sheet')return {entry,...data};
      return kind==='css'?data.text:data.image;
    }catch{return;}
  }
  return {asset,clear:()=>assets.clear()};
}
