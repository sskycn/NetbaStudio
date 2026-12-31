import {encoder,rawOffset} from './ranges.js';
import {isPage} from './tabs.js';
import {button} from './workbench-ui.js';
const $=id=>document.getElementById(id);

export async function runDiagnostics({code,tab,tree,src,tabs,changed,notice,jump,active,switchMode,art,fail,signal}){
  const btn=$('diagnose');
  btn.disabled=true;
  art.finish();
  $('output').hidden=false;
  const original=tab?.text;
  const edits=changed().map(({entry,digest,text})=>({entry,digest,text}));
  let count=0;
  const valid=()=>!signal.aborted && (!tab || tabs.get(tab.entry)===tab) && tab?.text===original && changed().length===edits.length && edits.every(e=>tabs.get(e.entry)?.text===e.text);
  function report(msg,level,where){
    if(level==='warning' && ++count>60)return;
    notice(msg,level);
    if(!where?.file)return;
    const path=where.file.replaceAll('\\','/');
    const entry=[...tabs.keys(),...tree.files.filter(f=>f.editable).map(f=>f.entry)].find(p=>p===path || path.endsWith('/'+src+'/'+p) || path===src+'/'+p);
    if(!entry)return;
    $('log').firstChild.append(button('定位 '+entry+' · '+(where.line || 1),async()=>{
      if(!valid())return notice('源码已变化，请重新诊断','warning');
      await jump(entry,where.line || 1,where.column || 1);
      const current=active();
      if(current?.entry===entry && isPage(entry)){
        current.pos=where.start ?? encoder.encode(current.text.slice(0,rawOffset(current.text,code.selectionStart))).length;
        current.reveal=current.pos;
        switchMode('split');
      }
    }));
  }
  try{
    const {diagnose}=await import('./diagnostics.js');
    notice('正在分析草稿和临时产物…');
    await diagnose({tab,tree,edits,report,valid});
    if(count>60)notice('已显示前 60 条警告，共 '+count+' 条','build');
  }catch(e){fail(e);}finally{btn.disabled=false;}
}
