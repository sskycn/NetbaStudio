import {post} from './controls.js';
import {publishTabs,receipt,writeFailure} from './publication.js';
import {reviewDetails} from './build.js';

export function saveFlow({context,state,tabs,changed,persist,setBusy,refresh,ask,activateTab,resolveConflict,
  finish,editsHistory,published,report,notice,fail,explorer}){
  const {signal}=context;
  return async function review(operation,proposal){
    const {busy,drafts,tree,project}=state();
    if(busy || signal.aborted)return;
    finish();
    const assetOnly=['asset','assets'].includes(operation?.kind);
    const pending=assetOnly?[]:changed();
    if(operation && pending.length)return notice('请先保存所有草稿','warning');
    if(!proposal && !operation && !pending.length)return;
    if(proposal && pending.length)throw Error('请先保存其他草稿，再联合生成');
    const conflict=pending.find(t=>t.conflict);
    if(conflict){activateTab(conflict);return resolveConflict(conflict);}
    const edits=proposal?proposal.files.map(({entry,file,text})=>({entry,digest:file?.digest ?? null,text})):pending.map(({entry,digest,text})=>({entry,digest,text}));
    const submitted=new Map(pending.map(t=>[t.entry,t]));
    const unchanged=()=>proposal?!changed().length:pending.length===changed().length && edits.every(e=>{
      const t=tabs.get(e.entry);
      return t && submitted.get(e.entry)===t && !t.conflict && t.text===e.text && t.digest===e.digest;
    });
    let phase='review';
    setBusy(true);
    try{
      const written=await persist();
      if(signal.aborted)return;
      const sync=await drafts.sync();
      if(signal.aborted)return;
      if(!sync.ok)throw new Error('未能核实草稿版本，已阻止写入。请重试或导出草稿。');
      if(written?.ok===false)throw new Error('草稿未能同步，请导出备份或清理空间后重试');
      const shared=pending.find(t=>drafts.peer(t.entry));
      if(shared){activateTab(shared);return await resolveConflict(shared,drafts.peer(shared.entry));}
      const plan=await post('work/plan',{revision:tree.revision,edits,operation,retire:proposal?.retire,version:proposal?.version,draftStamp:sync.stamp},signal);
      if((proposal || ['remove','restore'].includes(operation?.kind)) && plan.changes.some(c=>drafts.peer(c.file.slice(project.src.length+1))))throw Error('涉及其他窗口草稿，请比较后再保存');
      if(!plan.changes.length && !plan.folders?.length)return notice('内容没有变化');
      const info=reviewDetails(plan,project,proposal);
      if(!await ask('审阅变更',info,'确认写入并构建',[],true))return;
      if(signal.aborted)return;
      if(!assetOnly && !unchanged()) throw new Error('草稿已改变，请重新审阅');
      const verified=await drafts.sync();
      if(!assetOnly && !unchanged())throw new Error('草稿已改变，请重新审阅');
      if(!verified.ok || verified.stamp!==sync.stamp)throw new Error('未能确认相同草稿版本，请刷新后重新审阅');
      if(pending.some(t=>drafts.peer(t.entry)))throw new Error('其他窗口新增了草稿，请比较后再保存');
      if(signal.aborted)return;
      phase='applying';
      const result=receipt(await post('apply',{id:plan.id}));
      phase='committed';
      if(signal.aborted)return;
      publishTabs({plan,result,operation,proposal,src:project.src,tabs,history:editsHistory,submitted});
      published(operation,proposal);
      report(result);
      drafts.published();
      context.emit('workspace.published',{entries:plan.changes.map(c=>c.file)});
      if((await persist())?.ok===false)throw Error('草稿未同步，请保留当前窗口并备份');
    }catch(e){
      if(phase==='applying' && !e.rejected)for(const t of pending)t.conflict=true;
      if(!signal.aborted)fail({message:writeFailure(e,phase),diagnostic:e.diagnostic});
    }finally{
      if(!signal.aborted){
        setBusy(false);
        const synced=await refresh(!!operation || !!proposal || state().mode==='preview');
        if(!signal.aborted && !synced && phase==='committed')notice('已写入项目，工作区同步失败。请刷新核对，不要重复提交。','error');
        if(!signal.aborted && !operation && !proposal && state().pane!=='library')explorer();
      }
    }
  };
}
