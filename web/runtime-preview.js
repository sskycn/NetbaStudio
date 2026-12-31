import {node,post} from './controls.js';
import {external} from './workbench-ui.js';
const $=id=>document.getElementById(id);

export function fitPreview(available,layout,multiple){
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
export async function renderPreview({t,signal,changed,debugData,multiple,tree,tabs,project,layout,fit,notice}){
  const area=$('runtime');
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
    if(!signal.aborted)area.replaceChildren(node('p','',e.message));
    throw e;
  }
}
