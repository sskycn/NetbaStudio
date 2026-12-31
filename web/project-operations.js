import {node,post,labelled} from './controls.js';
import {field} from './workbench-ui.js';

export function projectOperations({state,selectedDir,ask,review,notice,fail,signal}){
  function historyLabel(record){
    return (record.interrupted?'未完成 · ':'')+new Date(Number(record.id.split('-')[0])).toLocaleString()+' · '+record.files.length+' 项 · '+(record.files[0] || '目录');
  }
  async function projectHistory(){
    try{
      const records=await post('work/history',{},signal);
      if(!records.length)return notice('还没有工程历史');
      const list=node('select','');
      for(const item of records)list.add(new Option(historyLabel(item),item.id));
      const files=node('pre','');
      list.onchange=()=>{files.textContent=records[list.selectedIndex].files.join('\n');};
      list.onchange();
      if(await ask('工程历史',[labelled('恢复到操作前',list),files,node('p','','只撤销选中的操作。后续手写修改和其他窗口草稿会阻止覆盖。')],'审阅恢复')){
        return review({kind:'restore',id:list.value});
      }
    }catch(e){fail(e);}
  }
  async function operation(kind){
    const {selectedFile:from,project,tree}=state();
    if(kind==='remove'){
      try{
        const owners=(await post('work/uses',{},signal))[from];
        if(owners?.length)throw Error('文件仍由以下文件引用 · '+owners.join('、'));
        const file=await post('work/read',{entry:from},signal);
        if(state().selectedFile!==from || state().tree!==tree)return notice('工作区已更新，请重新选择文件','warning');
        return review({kind:'remove',entry:from,digest:file.digest});
      }catch(e){return fail(e);}
    }
    const path=field(kind==='mkdir'?selectedDir()+'new-folder':from);
    const label=({mkdir:'新建目录',copy:'复制',move:'移动',rename:'重命名'})[kind];
    if(!await ask(label,[labelled('目标路径',path),node('p','','相对于 '+project.src+'。可确定的静态引用将列入同一份审阅。')],'审阅'))return;
    const to=path.value.trim();
    return review(kind==='mkdir'?{kind,to}:{kind:kind==='rename'?'move':kind,from,to});
  }
  return {projectHistory,operation};
}
