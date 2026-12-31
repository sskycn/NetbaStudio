import {receipt} from './publication.js';
import {node,post} from './controls.js';
import {compare} from './workbench-ui.js';
const $=id=>document.getElementById(id);

export function reportBuild(result,notice,locationButton){
  for(const w of result.warnings){notice(w.message,'warning');locationButton(w);}
  const {html,css,js,other}=result.totals;
  notice(`构建完成 · ${result.ms} ms · 重建 ${result.rebuilt.length} 页 · HTML ${html} B · CSS ${css} B · JS ${js} B · 其他 ${other} B`,'build');
}

export function reviewDetails(plan,project,proposal){
  const info=[node('p','','已通过暂存构建检查。左侧为原文件，右侧为拟写入内容。')];
  if(proposal?.preserved?.length)info.push(node('p','warning','以下文件含手写代码，将原样保留。请检查调用方 · '+proposal.preserved.join('、')));
  for(const [name,create] of plan.folders || [])info.push(node('h3','',(create?'新建目录 ':'移除空目录 ')+name));
  for(const c of plan.changes){
    info.push(node('h3','',c.file));
    const owners=project.routes.filter(p=>p.dependencies?.includes(c.file.slice(project.src.length+1)));
    if(owners.length)info.push(node('p','','构建依赖 · '+owners.map(p=>p.entry).join('、')));
    if(c.kind==='asset' || /\.(?:png|svg|jpe?g|woff2?|ttf|otf|webp|gif|avif|ico)$/i.test(c.file))info.push(node('p','',c.kind==='remove'?'移除旧位置':(c.before?'替换资源':'新增资源')+' · '+Math.floor(c.after.length*3/4)+' B'));
    else info.push(compare(c.before,c.kind==='remove'?null:c.after));
  }
  return info;
}

export async function buildProject({busy,setBusy,changed,ask,report,fail,refresh,preview,notice,signal}){
  if(signal.aborted || busy())return;
  if(changed().length && !await ask('仅构建已保存的文件？',[node('p','','当前草稿不会写入。')],'继续构建'))return;
  if(signal.aborted || busy())return;
  setBusy(true);
  let built=false;
  try{
    $('output').hidden=false;
    const result=receipt(await post('work/build',{},signal));
    built=true;
    report(result);
  }catch(e){
    if(!signal.aborted)fail(built?Error('构建已完成，结果显示失败 · '+e.message):
      e.rejected?e:Error('构建结果未知，请刷新核对 · '+e.message));
  }finally{
    if(!signal.aborted){
      setBusy(false);
      const synced=await refresh(preview());
      if(!signal.aborted && built && !synced)notice('构建已完成，工作区同步失败，请刷新','error');
    }
  }
}
