import {post,node,labelled} from './controls.js';
import {normalize} from './ranges.js';
import {field,button} from './workbench-ui.js';

export async function searchWorkspace({code,modal,ask,tabs,active,activate,jump,notice,fail,createTab,editsHistory,signal}){
  const query=field(code.hidden?'':code.value.slice(code.selectionStart,code.selectionEnd));
  const replace=field('');
  replace.required=false;
  if(!await ask('全局搜索替换',[labelled('查找文本',query),labelled('替换为',replace),node('p','','区分大小写，按字面文本匹配。优先搜索未保存草稿。')],'搜索'))return;
  try{
    const what=query.value;
    const found=(await post('work/search',{text:what},signal)).filter(r=>!tabs.has(r.entry));
    for(const t of tabs.values()){
      const i=t.text.indexOf(what);
      if(i<0)continue;
      found.push({entry:t.entry,count:t.text.split(what).length-1,line:normalize(t.text.slice(0,i)).split('\n').length,managed:t.managed,original:t.text});
    }
    if(!found.length)return notice('没有匹配项');
    const list=found.map(({entry,line,count,managed},i)=>button(entry+' · '+line+' 行 · '+count+' 处'+(managed?' · 只读':''),()=>modal.close('go'+i)));
    const result=await ask('搜索结果 · '+found.length+' 个文件',[node('p','','点击文件定位。将 “'+what+'” 替换为 “'+replace.value+'” 时跳过托管文件，保存前仍需审阅。'),...list],'全部替换到草稿');
    if(!result)return;
    if(result.startsWith('go')){
      const r=found[Number(result.slice(2))];
      return jump(r.entry,r.line,1,what);
    }
    const targets=found.filter(r=>!r.managed);
    if(!targets.length || what===replace.value)return;
    if(tabs.size+targets.filter(r=>!tabs.has(r.entry)).length>48)throw new Error('替换范围过大，请缩小搜索范围');
    const prepared=[];
    for(const r of targets){
      const tab=tabs.get(r.entry);
      const data=tab || await post('work/read',{entry:r.entry},signal);
      if(data.managed || data.conflict || (r.original==null && data.text!==(data.base ?? data.text)) || (r.original!=null?data.text!==r.original:data.digest!==r.digest))throw new Error('文件已改变，请重新搜索');
      prepared.push({entry:r.entry,tab,data,before:data.text,text:data.text.replaceAll(what,()=>replace.value)});
    }
    if(signal.aborted || tabs.size+prepared.filter(r=>!r.tab).length>48 || prepared.some(r=>r.data.text!==r.before || r.data.conflict || tabs.get(r.entry)!==r.tab))throw new Error('文件已改变，请重新搜索');
    const edits=prepared.map(({entry,data,text})=>({t:tabs.get(entry) || createTab(entry,data),text}));
    if(!edits.some(e=>e.t===active()))activate(edits[0].t);
    editsHistory.commit(edits);
  }catch(e){fail(e);}
}
