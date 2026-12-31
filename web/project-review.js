import {action,post} from './controls.js';
import {showChange,showBatchChanges} from './review-diff.js';
import {receipt,writeFailure} from './publication.js';

const $=id=>document.getElementById(id);

// The accepted receipt belongs to this dialog until state synchronization
// succeeds. A retry only requests metadata, never the original write.
export function projectReview({context,batch,batching,prepare,snapshot,complete}){
  const {signal}=context;
  let plan,version=0,task;
  function allowApply() {
    $('apply').disabled = !plan || !plan.changes.length || plan.changes.some(c=>c.kind==='conflict') ||
      (plan.requiresConfirmation && !$('confirm-batch').checked);
  }
  async function review(configOnly = false, documentDraft = null, source = null) {
    if(applying || signal.aborted || $('diff').open)return;
    committed=null;
    const isBatch = !source && !documentDraft && batching();
    const ticket = ++version;
    plan=null;
    $('heading').textContent = isBatch ? configOnly ? '保存清单' : '批量同步预览' : '查看变更';
    $('apply').textContent = isBatch ? configOnly ? '保存清单' : '应用并同步' : '应用到项目';
    $('confirm-behavior').hidden=true;
    $('confirm-batch').checked=false;
    $('changes').replaceChildren();
    $('summary').textContent = '正在检查候选项目…';
    $('apply').disabled = true;
    $(source ? 'source-review' : documentDraft ? 'page-review' : configOnly ? 'batch-save' : 'review').focus({preventScroll:true});
    $('diff').showModal();
    try {
      if (source) {
        const result=await post('source/plan',source,signal);
        if (ticket!==version || signal.aborted || !$('diff').open) return;
        plan=result;
        plan.source=true;
        $('summary').textContent=plan.changes.length ? '仅修改当前页面。请核对源码差异，确认后写入。' : '源码未改变，不写入文件。';
        for (const change of plan.changes) {
          const block=showChange(change);
          block.open=true;
          $('changes').append(block);
        }
        allowApply();
        return;
      }
      if (isBatch) {
        const result=await batch.review(configOnly);
        if (ticket!==version || signal.aborted || !$('diff').open) return;
        plan=result;
        batch.updateCatalogs(result);
        $('summary').textContent=[
          result.configOnly ? '仅保存 netbaui.openapi.json，不更改页面或菜单。' : '将清单、页面、菜单和请求逻辑一起同步。',
          plan.changes.length ? plan.changes.length+' 个文件有变更' : '项目已是最新，没有文件变更',
          plan.changes.some(c=>c.kind==='conflict') ? '检测到手工修改，请先手动合并。此次不会写入。' : '',
          ...plan.notes
        ].filter(Boolean).join('\n');
        showBatchChanges(plan);
        $('changes').append(...plan.changes.map(showChange));
        $('confirm-behavior').hidden=!plan.requiresConfirmation;
        allowApply();
        return;
      }
      const {change,notes}=prepare(documentDraft);
      const result = await post('plan',change,signal);
      if (ticket !== version || signal.aborted || !$('diff').open) return;
      plan = result;
      plan.document = documentDraft;
      const conflict = plan.changes.some(c => c.kind === 'conflict');
      $('summary').textContent = [
        plan.changes.length ? plan.changes.length + ' 个文件有变更' : '项目已是最新，没有文件变更',
        conflict ? '检测到手工修改，请先手动合并。此次不会写入。' : '',
        ...notes,
        ...plan.notes, ...plan.preserved.map(file => '保留   ' + file)
      ].filter(Boolean).join('\n');
      $('changes').replaceChildren(...plan.changes.map(showChange));
      $('apply').disabled = conflict || !plan.changes.length;
    } catch (err) {
      if (ticket!==version || signal.aborted || !$('diff').open) return;
      $('summary').textContent=err.message;
      const issue=err.diagnostic;
      if (source && issue?.file===source.entry && issue.line>0) {
        $('changes').append(action('定位到第 '+issue.line+' 行',()=>{
          $('diff').close();
          const code=$('source-code');
          let start=0;
          for (let i=1;i<issue.line;i++) {
            const next=code.value.indexOf('\n',start);
            if (next<0) break;
            start=next+1;
          }
          const end=code.value.indexOf('\n',start);
          code.focus();
          code.setSelectionRange(start,end<0 ? code.value.length : end);
        }));
      }
    }
  }
  let applying=false,committed;
  function apply(){
    if(applying || signal.aborted || !plan || $('apply').disabled)return;
    task=publish();
    return task;
  }
  async function publish(){
    applying=true;
    let phase=committed?'committed':'review';
    $('apply').disabled = true;
    $('summary').textContent = committed?'正在刷新已保存的项目…':plan.pages ? '正在复核接口文档与项目文件…' : '正在写入并构建项目…';
    $('confirm-batch').disabled=true;
    $('diff').oncancel = event => event.preventDefault();
    for (const b of document.querySelectorAll('.close')) b.disabled = true;
    try {
      if(!committed){
        const {previous,cleanPage}=snapshot();
        phase='applying';
        receipt(await post('apply',{id:plan.id,confirmed:$('confirm-batch').checked}));
        phase='committed';
        committed={previous,cleanPage};
      }
      if(signal.aborted)return;
      const {previous,cleanPage}=committed;
      const updated=await post('state',{},signal);
      if(!updated?.revision || !updated.pages)throw Error('项目状态不完整');
      if(plan.pages)await batch.applied(plan.configOnly,updated.revision);
      if(signal.aborted)return;
      complete(plan,updated,previous,cleanPage);
      committed=null;
    } catch (err) {
      if(signal.aborted)return;
      $('confirm-behavior').hidden=true;
      $('summary').textContent = writeFailure(err,phase);
      if(committed && !signal.aborted){
        $('apply').textContent='重试同步';
        $('apply').disabled=false;
      }
    }
    finally {
      if(!committed)plan=null;
      applying=false;
      $('diff').oncancel = null;
      $('confirm-batch').disabled=false;
      for (const b of document.querySelectorAll('.close')) b.disabled = false;
    }
  }

  $('confirm-batch').onchange=allowApply;
  $('apply').onclick=apply;
  for(const b of document.querySelectorAll('.close'))b.onclick=()=>$('diff').close();
  context.own(()=>{
    if($('diff').open)$('diff').close();
    return task;
  });
  return review;
}
