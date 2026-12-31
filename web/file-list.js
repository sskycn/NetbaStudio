import {node} from './controls.js';
import {button} from './workbench-ui.js';
import {basename,isPage} from './tabs.js';

export function fileExplorer(choose){
  const folded=new Set();
  let last;
  function hidden(entry){
    for(let i=entry.indexOf('/');i>=0;i=entry.indexOf('/',i+1)){
      if(folded.has(entry.slice(0,i)))return true;
    }
    return false;
  }
  return function render({items,tree,tabs,pane,q,selectedFile,newFile,operation,projectHistory}){
    if(!items){last=null;return;}
    const commands=node('div','row');
    commands.append(button(pane==='pages'?'新建页面':'文件',()=>newFile(pane==='pages'),'add'));
    if(pane==='files')commands.append(button('目录',()=>operation('mkdir'),'folder'),button('工程历史',projectHistory));
    const selected=tree.files.find(f=>f.entry===selectedFile);
    if(selected && !selected.managed && (selected.dir || selected.editable || selected.mime)){
      if(isPage(selected.entry) && selected.entry!==tree.pages+'/index.html')commands.append(button('删除页面',()=>operation('remove')));
      if(/^components\/.+\.html$/.test(selected.entry))commands.append(button('删除组件',()=>operation('remove')));
      for(const [k,v] of Object.entries({copy:'复制',move:'移动',rename:'重命名'})) commands.append(button(v,()=>operation(k)));
    }
    // Keep the list attached while only the active file changes.
    const unsaved=[...tabs.values()].filter(t=>t.digest===null).map(t=>t.entry);
    const key=JSON.stringify([pane,q,unsaved]);
    if(last?.items===items && last.tree===tree && last.key===key && items.firstChild===last.commands){
      last.commands.replaceWith(commands);
      last.commands=commands;
      last.active?.classList.remove('active');
      last.active=last.buttons.get(selectedFile);
      last.active?.classList.add('active');
      return;
    }
    const buttons=new Map();
    const fragment=document.createDocumentFragment();
    fragment.append(commands);
    const known=new Set(tree.files.map(f=>f.entry));
    const files=tree.files.concat(unsaved.filter(entry=>!known.has(entry)).map(entry=>({entry,editable:true})));
    for(const f of files){
      if(pane==='pages' && (f.dir || !f.entry.startsWith(tree.pages+'/') || !isPage(f.entry))) continue;
      if(q && !f.entry.toLowerCase().includes(q)) continue;
      if(!q && pane==='files' && folded.size && hidden(f.entry))continue;
      const name=q?f.entry:pane==='pages'?f.entry.slice(tree.pages.length+1):basename(f.entry);
      const b=button(name,()=>{
        if(f.dir){
          if(folded.has(f.entry))folded.delete(f.entry);else folded.add(f.entry);
          last=null;
        }
        choose(f);
      },f.dir?'folder':isPage(f.entry)?'page':'code');
      b.title=f.entry;
      b.disabled=!f.dir && !f.editable && !f.mime;
      b.className='file'+(f.entry===selectedFile?' active':'');
      b.style.setProperty('--level',q || pane==='pages'?0:f.entry.split('/').length-1);
      if(f.managed || f.dir)b.append(node('small','',f.dir?folded.has(f.entry)?'›':'⌄':'托管'));
      buttons.set(f.entry,b);
      fragment.append(b);
    }
    items.replaceChildren(fragment);
    last={items,tree,key,commands,buttons,active:buttons.get(selectedFile)};
  };
}
