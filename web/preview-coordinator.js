import {post} from './controls.js';
import {indexStyles} from './styles.js';
import {encoder,decoder,normalize} from './ranges.js';

// Design scans and temporary builds share one lifetime per visible page.
export function previewCoordinator({signal,state,art,runtime,changed,tabs,asset,jump,fit,notice,fail}){
  let pending,scanTimer;
  function cancel(){
    clearTimeout(scanTimer);
    pending?.abort();
  }
  signal.addEventListener('abort',cancel,{once:true});
  return function scan(delay=0){
    if(signal.aborted)return;
    cancel();
    const {mode,documentTab:t,tree,project,layout,storageKey}=state();
    art.invalidate();
    pending=new AbortController();
    const request=pending.signal;
    if(mode==='preview' && t){
      art.show(null);
      runtime.render({t,signal:request,changed,tree,project,layout,fit}).catch(e=>{if(!request.aborted)fail(e);});
      return;
    }
    if(!t || mode==='code'){
      art.show(null);
      return;
    }
    const render=async()=>{
      if(request.aborted)return;
      try{
        const {entry,text}=t;
        const data=t.parsed?.text===text?t.parsed.data:await post('work/scan',{entry,text},request);
        if(request.aborted) return;
        data.key=storageKey;
        data.entry=entry;
        data.source=(sheet,offset)=>{
          if(request.aborted || t.text!==text)return;
          const css=tabs.get(sheet.entry);
          if(sheet.entry && css && css.text!==sheet.text)return;
          const bytes=encoder.encode(sheet.text);
          const line=normalize((sheet.entry?'':decoder.decode(encoder.encode(text).subarray(0,sheet.start)))+decoder.decode(bytes.subarray(0,offset))).split('\n').length;
          jump(sheet.entry || entry,line);
        };
        await indexStyles(data,href=>request.aborted?undefined:asset(href,'sheet'),(...args)=>{if(!request.aborted)notice(...args);});
        if(request.aborted)return;
        t.parsed={text,data};
        art.show(data,text,t.pos,state().current!==t || t.managed);
        if(t.reveal!=null){
          art.locate(t.reveal);
          delete t.reveal;
        }
        if(data.blocked)notice('存在不完整标签，请在源码模式中修正','warning');
      }catch(e){if(!request.aborted) fail(e);}
    };
    // Let visual changes publish their rebased spans before dispatch. Start
    // the next parse ahead of the project journal's queued write.
    if(delay)scanTimer=setTimeout(render,delay);
    else queueMicrotask(render);
  };
}
