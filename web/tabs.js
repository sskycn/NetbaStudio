import {node} from './controls.js';
import {button} from './workbench-ui.js';

export const dirty=t=>t.digest===null || t.text!==t.base;
export const basename=entry=>entry.split('/').pop();
export const isPage=entry=>/\.(?:nbhtml|html?)$/i.test(entry);

export function openTab(tabs,entry,data,recovered){
  if(tabs.has(entry))throw Error('文件已打开，请重新核对');
  if(tabs.size>=48)throw Error('请先关闭部分标签页');
  const t={entry,past:[],future:[],base:data?.text ?? '',text:data?.text ?? '',digest:data?.digest ?? null,managed:!!data?.managed};
  if(recovered?.text!=null){
    t.text=recovered.text;
    t.conflict=(recovered.digest!==t.digest || t.managed) && t.text!==t.base;
    if(t.conflict){
      t.digest=recovered.digest;
      t.base=recovered.base ?? '';
    }
  }
  tabs.set(entry,t);
  return t;
}

// Keep focus, scroll position and unchanged buttons across edits.
export function tabStrip(list,tabs,activate,closeTab){
  const views=new Map();
  return current=>{
    for(const [t,view] of views){
      if(tabs.get(t.entry)!==t){view.tab.remove();views.delete(t);}
    }
    let index=0;
    for(const t of tabs.values()){
      if(!views.has(t)){
        const tab=node('div','tab');
        const name=button('',()=>activate(t),'code');
        const text=document.createTextNode('');
        name.append(text);
        const close=button('',()=>closeTab(t),'close');
        tab.append(name,close);
        views.set(t,{tab,name,text,close});
      }
      const {tab,name,text,close}=views.get(t);
      if(name.title!==t.entry){
        name.title=t.entry;
        close.setAttribute('aria-label','关闭 '+t.entry);
      }
      const label=basename(t.entry)+(t.conflict?' !':dirty(t)?' •':'');
      if(text.data!==label)text.data=label;
      tab.classList.toggle('current',t===current);
      tab.classList.toggle('conflicted',!!t.conflict);
      const next=list.children[index++];
      if(next!==tab)list.insertBefore(tab,next || null);
    }
  };
}
