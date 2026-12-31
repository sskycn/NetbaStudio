import {choose,node,labelled} from './controls.js';
import {encoder} from './ranges.js';
import {basename} from './tabs.js';
import {compare,button} from './workbench-ui.js';

export async function restoreVersion({active,drafts,persist,ask,modify,notice,fail}){
  if(!drafts || !active())return notice('当前没有可用的草稿存储','warning');
  const t=active();
  try{
    await persist();
    const versions=(await drafts.history(t.entry)).filter(Boolean);
    if(active()!==t)return;
    const before=t.text,usage=drafts.usage();
    const list=choose('草稿版本',Object.fromEntries(versions.map((v,i)=>[i,new Date(v.time).toLocaleString()+' · '+(v.session?.slice(0,6) || '浏览器')+' · '+(i+1)])),'0',()=>{});
    const diff=node('div','');
    const file=node('input','');
    file.type='file';
    file.accept='.json';
    let selected=versions[0]?.text ?? before;
    list.onchange=()=>{selected=versions[list.value].text;diff.replaceChildren(compare(before,selected));};
    if(versions.length)list.onchange();
    else list.hidden=true;
    file.onchange=async()=>{
      const item=file.files[0];
      if(!item)return;
      try{
        if(item.size>16*1024*1024)throw new Error();
        const data=JSON.parse(await item.text());
        if(data.entry!==t.entry || typeof data.text!=='string' || encoder.encode(data.text).length>4194304)throw new Error();
        selected=data.text;
        list.selectedIndex=-1;
        diff.replaceChildren(compare(before,selected));
      }catch{file.value='';diff.replaceChildren(node('p','','无法导入，请选择此文件的草稿备份'));selected=before;}
    };
    const download=text=>{
      const link=node('a','');
      link.download=basename(t.entry)+'.draft.json';
      link.href=URL.createObjectURL(new Blob([JSON.stringify({entry:t.entry,text})],{type:'application/json'}));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    };
    const stats=usage?'项目草稿 · '+(usage.used/1048576).toFixed(2)+' / '+usage.capacity/1048576+' MiB · '+usage.count+' / '+usage.limit+' 版 · 活动 '+usage.active:'项目同步失败 · 仅浏览器草稿';
    const ok=await ask('恢复草稿版本',[node('p','',stats),list,button('导出当前内容',()=>download(before)),button('导出选中版本',()=>download(selected)),labelled('导入备份',file),diff],'恢复到编辑器',usage?[['prune','清理本文件历史']]:[],true);
    if(t!==active() || before!==t.text)return;
    if(ok==='yes')modify(selected);
    if(ok==='prune' && await ask('清理本文件历史',[node('p','','删除本文件的非活动历史，保留活动冲突版本。建议先导出所需版本。')],'确认清理')){
      if(await drafts.prune(t.entry,usage.stamp))notice('已清理非活动历史，上一代项目索引仍用于异常恢复','build');
    }
  }catch(e){fail(e);}
}
