import {node,post} from './controls.js';
import {external,button} from './workbench-ui.js';
const $=id=>document.getElementById(id);

export function runtimePreview({documentTab,current,mode,tabs,activate,jump,switchMode,dataEditor,notice,fail,signal}){
  let multiple=false,debugData=false;
  for(const [key,action] of [['pause-flow','pause'],['next-step','next'],['resume-flow','resume']]){
    $(key).onclick=()=>{
      const frame=$('runtime').querySelector('iframe');
      if(!frame || !debugData)return;
      frame.contentWindow.postMessage({type:'step-control',action},new URL(frame.src).origin);
      $('pause-flow').disabled=action!=='resume';
    };
  }
  const filterTrace=row=>{row.hidden=!row.textContent.toLowerCase().includes($('trace-filter').value.toLowerCase());};
  $('trace-filter').oninput=()=>{for(const row of $('log').children)if(row.dataset.trace)filterTrace(row);};
  $('data-debug').onclick=()=>{
    $('pause-flow').disabled=false;
    $('trace-filter').value='';
    if(!documentTab())return notice('请打开页面','warning');
    debugData=true;
    multiple=false;
    $('output').hidden=false;
    notice('数据调试 · 仅临时构建，切回设计模式结束','build');
    switchMode('preview');
  };
  window.addEventListener('message',event=>{
    if(!debugData || mode()!=='preview' || event.data?.type!=='page-data')return;
    const frame=$('runtime').querySelector('iframe');
    if(!frame || frame.contentWindow!==event.source || new URL(frame.src).origin!==event.origin)return;
    const {kind,target,text}=event.data;
    if(![kind,target,text].every(v=>typeof v==='string'))return;
    const page=documentTab();
    notice((kind+' · '+target+'  '+text).slice(0,2200),kind.endsWith('错误')?'error':'build');
    const row=$('log').firstElementChild;
    if(row){
      row.dataset.trace='true';
      row.prepend(document.createTextNode(new Date().toISOString().slice(11,23)+' '));
      try{if(JSON.parse(text)?.ms>100)row.prepend(document.createTextNode('慢操作 · '));}catch{}
      filterTrace(row);
    }
    if(['表达式','计算错误','状态','依赖','请求','响应','缓存命中'].includes(kind))row?.append(button('编辑数据源',async()=>{
      if(page!==documentTab() || page!==current())return;
      switchMode('design');
      await dataEditor(null,{source:target});
    }));
    if(['动作','步骤结果','暂停'].includes(kind)){
      const match=/pageData\.events\[(\d+)\]/.exec(kind==='暂停'?target:text);
      if(match)row?.append(button('编辑事件',async()=>{
        if(page!==documentTab() || page!==current())return;
        switchMode('design');
        await dataEditor(null,{event:Number(match[1])});
      }));
    }
    if(kind==='绑定')row?.append(button('编辑绑定',async()=>{
      if(page!==documentTab() || page!==current())return;
      switchMode('design');
      const n=page.parsed?.data.nodes.find(item=>item.attrs?.id?.value===target);
      if(n)await dataEditor(n);
    }));
    row?.append(button('定位',async()=>{
      if(page!==documentTab())return;
      const original=page.text,active=current();
      const fresh=()=>page===documentTab() && current()===active && original===page.text && !signal.aborted;
      try{
        if(kind==='绑定' || kind==='错误' || kind==='组件错误' || kind==='校验错误' || kind.startsWith('执行')){
          const doc=page.parsed?.text===page.text?page.parsed.data:await post('work/scan',{entry:page.entry,text:page.text},signal);
          const n=doc.nodes.find(n=>n.attrs?.id?.value===target);
          if(n && fresh()){
            page.reveal=n.start;
            activate(page);
            switchMode('split');
            return;
          }
        }
        const entry=kind.startsWith('接口')?'scripts/api.js':page.entry+'.data.js';
        const source=tabs.get(entry) || await post('work/read',{entry},signal);
        const i=source.text.indexOf(JSON.stringify(target));
        if(fresh())await jump(entry,i<0?1:source.text.slice(0,i).split('\n').length);
      }catch(e){fail(e);}
    }));
  },{signal});
  $('devices-preview').onclick=()=>{
    if(!documentTab())return;
    multiple=mode()!=='preview' || !multiple;
    switchMode('preview');
  };
  return {
    modeChanged(next){
      $('debug-actions').hidden=next!=='preview' || !debugData;
      if(next!=='preview'){
        multiple=false;
        debugData=false;
        $('devices-preview').classList.remove('active');
        $('runtime').replaceChildren();
      }
    },
    fit:(available,layout)=>fitPreview(available,layout,multiple),
    render:request=>renderPreview({...request,debugData,multiple,tabs,notice})
  };
}

function fitPreview(available,layout,multiple){
  for(const frame of $('runtime').querySelectorAll('iframe')){
    const [width,height]=multiple?[+frame.width,+frame.height]:[layout.width,layout.height];
    const scale=parseFloat(layout.zoom)/100 || Math.max(.1,Math.min(1,available/width));
    frame.width=width;
    frame.height=height;
    frame.style.transform='scale('+scale+')';
    frame.parentNode.style.width=width*scale+'px';
    frame.parentNode.style.height=height*scale+'px';
  }
}
async function renderPreview({t,signal,changed,debugData,multiple,tree,tabs,project,layout,fit,notice}){
  const area=$('runtime');
  $('inspect').replaceChildren();
  $('crumbs').textContent='正在构建临时预览…';
  area.replaceChildren(node('p','','正在构建临时预览…'));
  $('devices-preview').classList.toggle('active',multiple);
  try{
    const edits=changed().map(({entry,digest,text})=>({entry,digest,text}));
    if(debugData)await (await import('./data.js')).previewEdits(t,tree,tabs,edits,project,signal);
    const result=await post('work/preview',{revision:tree.revision,edits},signal);
    if(signal.aborted)return;
    const page=result.pages.find(p=>p.entry===t.entry);
    if(!page)throw new Error('请选择可独立构建的页面入口');
    const url=new URL('./'+page.html.split('/').map(encodeURIComponent).join('/'),result.url);
    if(url.origin===location.origin || url.hostname!=='127.0.0.1')throw new Error('预览来源无效');
    area.replaceChildren();
    $('crumbs').textContent='临时构建 · '+edits.length+' 个草稿 · '+page.html;
    $('inspect').replaceChildren(external(url.href,'独立调试草稿 ↗'),node('p','','在新窗口使用浏览器开发者工具调试当前草稿。重新预览会替换本次临时构建。'));
    for(const warning of result.warnings)notice(warning.message,'warning');
    for(const [w,h] of multiple?[[1280,800],[768,1024],[390,844]]:[[layout.width,layout.height]]){
      const box=node('div','device-frame');
      const frame=node('iframe','');
      frame.title='临时预览 '+w;
      frame.setAttribute('sandbox','allow-scripts allow-same-origin');
      frame.referrerPolicy='no-referrer';
      frame.width=w;
      frame.height=h;
      frame.src=url.href;
      box.append(frame);
      if(multiple)area.append(node('h3','',w+' × '+h));
      area.append(box);
    }
    fit();
  }catch(e){
    if(!signal.aborted){
      $('crumbs').textContent='临时预览失败，草稿已保留';
      area.replaceChildren(node('p','',e.message));
    }
    throw e;
  }
}
