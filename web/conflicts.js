import {node,post} from './controls.js';
import {typed,normalize} from './ranges.js';
import {mergeBlocks} from './drafts.js';
import {compare,button} from './workbench-ui.js';

export function conflictResolver({state,tabs,signal,ask,editsHistory,activateTab,modify,persist,notice,refresh}){
  let choice=0;
  return async function resolveConflict(t,peer){
    const {entry,text:before,digest,base,managed}=t;
    const {drafts,tree}=state();
    const valid=()=>!signal.aborted && t===state().current && tabs.get(entry)===t &&
      t.text===before && t.base===base && t.digest===digest && t.managed===managed;
    const ticket=++choice;
    const data=peer?await drafts.read(peer):tree.files.some(f=>f.entry===t.entry)?await post('work/read',{entry},signal):null;
    if(ticket!==choice || !valid() || state().tree!==tree)return;
    const parts=data && !t.managed && (!peer || data.digest===t.digest)
      ?mergeBlocks(t.base,t.text,data.text):[{ours:t.text,theirs:data?.text || '',at:0}];
    const conflicts=parts.filter(p=>typeof p!=='string');
    const contents=[];
    function region(value,label){
      const input=node('textarea','');
      input.value=value;
      input.setAttribute('aria-label',label);
      contents.push(input);
      return input;
    }
    const read=(value,input)=>typed(value,input.value,t.text.match(/\r\n?|\n/)?.[0] || '\n');
    let result;
    if(!conflicts.length){
      contents.push(node('p','','已合并独立修改，请核对下方结果再保存。'),compare(data?.text,t.text));
      const text=parts.join(''),field=region(text,'合并结果');
      result=()=>read(text,field);
    }else{
      contents.push(node('p','','其余更改已自动合并。左侧为当前草稿，右侧为'+(peer?'另一窗口的草稿。':'磁盘版本。')));
      for(const [i,part] of conflicts.entries()){
        contents.push(node('h3','','冲突 '+(i+1)+' · 原文件第 '+normalize(t.base.slice(0,part.at)).split('\n').length+' 行'),compare(part.ours,part.theirs));
        const field=region(part.ours,'合并结果 '+(i+1));
        let exact=part.ours;
        contents.push(button('使用当前',()=>{field.value=exact=part.ours;}),button('使用对方',()=>{field.value=exact=part.theirs;}));
        part.value=()=>read(exact,field);
      }
      result=()=>parts.map(p=>typeof p==='string'?p:p.value()).join('');
    }
    const ok=await ask('处理冲突 · '+t.entry,contents,data?.managed?'关闭':'保留合并结果',peer?[]:[['reload','放弃草稿并重新载入']],true);
    if(!ok || (data?.managed && ok==='yes') || ticket!==choice || !valid())return;
    if(peer){
      const synced=await drafts.sync();
      if(!valid() || ticket!==choice)return;
      if(!synced.ok || drafts.peer(entry)?.version!==peer.version){
        return notice('其他窗口的草稿已更新，请重新比较','warning');
      }
      drafts.acknowledge(peer);
      modify(result());
    }else{
      // A destructive reload may be confirmed long after the comparison.
      const latest=await post('work/tree',{watch:[entry]},signal);
      if(!valid() || ticket!==choice)return;
      const disk=latest.files.find(f=>f.entry===entry);
      if(latest.revision!==tree.revision || (data ? !disk?.digest ||
        disk.digest!==data.digest || !!disk.managed!==!!data.managed : !!disk)){
        t.conflict=true;
        notice('磁盘文件已再次变化，草稿已保留，请重新比较','warning');
        refresh(true);
        return;
      }
      editsHistory.forget(t);
      if(ok==='reload' && !data){tabs.delete(t.entry);activateTab([...tabs.values()].at(-1));persist();return;}
      t.digest=data?.digest ?? null;
      t.base=data?.text ?? '';
      t.managed=!!data?.managed;
      t.conflict=false;
      if(ok==='reload')t.text=t.base;
      else modify(result());
    }
    activateTab(t);
    persist();
  };
}
