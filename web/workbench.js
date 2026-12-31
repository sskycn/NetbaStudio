import {fileExplorer} from './file-list.js';
import {buildProject,reviewDetails,reportBuild} from './build.js';
import {icon,button,field,compare,external} from './workbench-ui.js';
import {tabStrip,openTab,dirty,basename,isPage} from './tabs.js';
import {assetCache} from './asset-cache.js';
import {searchWorkspace} from './search.js';
import {runDiagnostics} from './work-diagnostics.js';
import {restoreVersion} from './draft-versions.js';
import {fitPreview,renderPreview} from './runtime-preview.js';
import {fileNavigation,workspaceRefresh,conflictStatus} from './workspace.js';
import {publishTabs,writeFailure} from './publication.js';
import {node, labelled, choose, post} from './controls.js';
import {encoder,decoder,normalize,rawOffset,typed,splice,escape} from './ranges.js';
import {indexStyles} from './styles.js';
import {canvas,previewExample} from './canvas.js';
import {library,pageTemplate,controller} from './library.js';

import {sessions} from './sessions.js';
import {draftStore,changes,mergeBlocks} from './drafts.js';

const $=id=>document.getElementById(id);
export async function activate(context){
  const {signal}=context;
  let closed=false;
  const code=$('code');
  for(const el of document.querySelectorAll('[data-icon]')){
    if(el.firstElementChild?.localName!=='svg')el.prepend(icon(el.dataset.icon));
  }
  const tabs=new Map();
  const changed=()=>[...tabs.values()].filter(dirty);
  const narrow=()=>innerWidth<=850;
  let project,tree,current,documentTab,storageKey,mode='design',pane='library',selectedFile;
  let layout={width:1280,height:800,zoom:'0',left:244,right:272,edges:false};
  let busy=false,version=0,scanTimer,draftTimer,drafts;
  let restoring=true,paint,loading;
  function paintSource(){
    if(code.hidden)return;
    if(paint)return paint();
    loading??=import('./editor.js').then(({editor})=>{
      if(signal.aborted)return;
      paint=editor(code,()=>current,notice,['section','article','header','footer','button','input','label','form','aside','main','span','div','nav',...library.map(item=>item.key)],storageKey,signal);
      paint();
    }).catch(error=>{loading=null;fail(error);});
  }
  let errors=0,warnings=0;
  function notice(msg,level='info'){
    $('status').textContent=msg;
    if(level==='info') return;
    if(level==='error') errors++;
    if(level==='warning') warnings++;
    $('issues').textContent=`错误 ${errors}　警告 ${warnings}`;
    $('log').prepend(node('div',level,new Date().toLocaleTimeString()+'  '+msg));
    if($('log').childElementCount>80) $('log').lastChild.remove();
    if(level==='error') $('output').hidden=false;
  }
  function fail(e){
    notice(e.message || String(e),'error');
    if(e.diagnostic)locationButton(e.diagnostic);
  }
  $('console').onclick=$('issues').onclick=()=>$('output').hidden=!$('output').hidden;
  $('hide-log').onclick=()=>$('output').hidden=true;
  $('clear').onclick=()=>{errors=warnings=0;$('log').replaceChildren();$('issues').textContent='错误 0　警告 0';};
  $('clear').click();
  const modal=$('modal');
  function ask(title,content,yes='确定',more=[],wide=false){
    if(signal.aborted || modal.open) return Promise.resolve(null);
    modal.classList.toggle('wide',wide);
    modal.querySelector('h2').textContent=title;
    $('content').replaceChildren(...content);
    modal.querySelector('button').onclick=()=>modal.close('');
    const ok=button(yes);
    ok.className='primary';
    ok.type='submit';
    $('actions').replaceChildren(...more.map(([key,text])=>button(text,()=>modal.close(key))),ok);
    modal.querySelector('form').onsubmit=e=>{e.preventDefault();modal.close('yes');};
    modal.returnValue='';
    modal.showModal();
    $('content').querySelector('input,textarea')?.focus();
    return new Promise(resolve=>{modal.onclose=()=>resolve(modal.returnValue);});
  }
  $('project').onclick=()=>{
    const url=document.querySelector('[name=manager]').content;
    const links=[external('/','主题、OpenAPI、CRUD 和静态页面 ↗')];
    if(url) links.unshift(external(url,'新建、打开或停止项目 ↗'));
    else links.push(node('p','','当前为单项目 dev 会话。使用 netbastudio projects 目录 启动多项目管理器。'));
    ask('项目 · '+project.name,links,'完成');
  };
  $('help').onclick=()=>ask('工作台快捷键',[
    node('p','','⌘ / Ctrl + S　审阅并保存全部草稿。⌘ / Ctrl + Z 撤销，Shift + Z 重做。'),
    node('p','','点击选中，双击编辑文本，Esc 选择父级，Enter 选择子级。Alt + ↑ / ↓ 排序，⌘ / Ctrl + C / V 复制粘贴，Delete 删除。'),
    node('p','','拖入容器中间进行嵌套，拖到边缘排序。点击组件可插入到选区或页面末尾。预览临时编译所有草稿，运行打开已保存的应用。'),
    node('p','','草稿保存在本机浏览器的当前来源，可通过版本记录找回。请勿在源码中放置凭据。')],'知道了');

  function remember(){
    try{localStorage.setItem('netba-layout',JSON.stringify({...layout,pane,mode}));}catch{}
  }
  function fit(){
    const box=$('stage');
    if(box.hidden || !box.clientWidth) return;
    const padding=parseFloat(getComputedStyle(box).paddingLeft)*2;
    const scale=parseFloat(layout.zoom)/100 || Math.max(.1,Math.min(1,(box.clientWidth-padding)/layout.width));
    if(mode==='preview')fitPreview(box.clientWidth-padding,layout,multiple);
    $('dimensions').textContent=layout.width+' × '+layout.height;
    $('zoom').options[0].text='适应 '+Math.round(scale*100)+'%';
    $('surface').style.width=layout.width*scale+'px';
    $('surface').style.height=layout.height*scale+'px';
    Object.assign($('canvas').style,{width:layout.width+'px',height:layout.height+'px',transform:'scale('+scale+')'});
  }
  function layoutView(){
    for(const side of ['left','right']){
      document.body.classList.toggle('hide-'+side,!!layout['hide'+side]);
      document.body.style.setProperty('--'+side,layout[side]+'px');
    }
    for(const el of document.querySelectorAll('[data-width]')) el.classList.toggle('active',+el.dataset.width===layout.width);
    $('zoom').value=layout.zoom;
    $('edges').classList.toggle('active',layout.edges);
    for(const el of document.querySelectorAll('[data-pane]')) el.classList.toggle('active',pane===el.dataset.pane && !layout.hideleft);
    fit();
  }
  function updateLayout(changes){
    Object.assign(layout,changes);
    remember();
    layoutView();
  }
  for(const el of document.querySelectorAll('[data-width]')) el.onclick=()=>updateLayout({width:+el.dataset.width,height:({1280:800,768:1024,390:844})[el.dataset.width]});
  $('dimensions').onclick=async()=>{
    const fields=[field(layout.width),field(layout.height)];
    for(const el of fields) Object.assign(el,{type:'number',min:240,max:4096});
    if(await ask('自定义预览尺寸',[labelled('宽度',fields[0]),labelled('高度',fields[1])])) updateLayout({width:+fields[0].value,height:+fields[1].value});
  };
  $('zoom').onchange=e=>updateLayout({zoom:e.target.value});
  $('edges').onclick=()=>{updateLayout({edges:!layout.edges});art.style();};
  for(const side of ['left','right']){
    $('collapse-'+side).onclick=()=>updateLayout({['hide'+side]:true});
    const bar=document.querySelector('[data-side='+side+']');
    const resize=x=>updateLayout({[side]:Math.max(190,Math.min(420,x))});
    bar.onpointerdown=e=>{bar.setPointerCapture(e.pointerId);document.body.classList.add('dragging');};
    bar.onpointermove=e=>{
      if(bar.hasPointerCapture(e.pointerId)) resize(side==='left'?e.clientX-60:innerWidth-e.clientX);
    };
    bar.onlostpointercapture=()=>document.body.classList.remove('dragging');
    bar.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight')resize(layout[side]+(e.key==='ArrowLeft'?-12:12)*(side==='left'?1:-1));};
  }
  $('properties').onclick=()=>updateLayout({hideright:!layout.hideright,...(narrow()?{hideleft:true}:{})});
  const resize=new ResizeObserver(fit);
  resize.observe($('stage'));
  context.own(()=>resize.disconnect());

  const {asset,clear:clearAssets}=assetCache(tabs,()=>documentTab,signal);
  // Wait for the fixed, script-free frame document before attaching listeners.
  if(!$('canvas').contentDocument?.querySelector('meta[http-equiv]')){
    await new Promise(resolve=>{
      $('canvas').addEventListener('load',resolve,{once:true,signal});
      signal.addEventListener('abort',resolve,{once:true});
    });
    if(signal.aborted)return;
  }
  const art=canvas({signal,
    transfer:async args=>(await import('./transfer.js')).transfer({...args,tabs,tree,relative,ask}),
    edit:(text,pos,files=[],parsed)=>{
      if(current!==documentTab || current.managed)return;
      try{
        const items=[{t:current,text,pos}];
        for(const {sheet,text:next,create} of files){
          const t=tabs.get(sheet.entry) || createTab(sheet.entry,create?null:sheet);
          if(t.text!==sheet.text || t.conflict)throw new Error('关联文件已更改，请刷新后重试');
          items.push({t,text:next,create});
        }
        editsHistory.commit(items);
        if(parsed && current.text===text)current.parsed={text,data:parsed};
      }catch(e){fail(e);scan();}
    },
    select:pos=>{if(documentTab) documentTab.pos=pos;},
    openCode:n=>{
      if(!documentTab) return;
      switchMode('split');
      const bytes=encoder.encode(documentTab.text);
      paint?.reveal();
      code.focus();
      code.setSelectionRange(...[n.start,n.end].map(pos=>normalize(decoder.decode(bytes.subarray(0,pos))).length));
    },
    notice,asset,keyboard,icon,extract,bind:dataEditor,instance:(n,cmd)=>component(n,cmd)
  });
  let pendingPreview,pendingScan;
  function scan(delay=0){
    if(signal.aborted)return;
    const id=++version;
    pendingPreview?.abort();
    pendingScan?.abort();
    pendingPreview=null;
    art.invalidate();
    clearTimeout(scanTimer);
    const t=documentTab;
    if(mode==='preview' && t){
      art.show(null);
      pendingPreview=new AbortController();
      renderPreview({t,signal:pendingPreview.signal,changed,debugData,multiple,tree,tabs,project,layout,fit,notice}).catch(e=>{if(id===version)fail(e);});
      return;
    }
    if(!t || mode==='code'){
      art.show(null);
      return;
    }
    const render=async()=>{
      if(id!==version)return;
      try{
        pendingScan=new AbortController();
        const {entry,text}=t;
        const data=t.parsed?.text===text?t.parsed.data:await post('work/scan',{entry,text},pendingScan.signal);
        if(id!==version) return;
        data.key=storageKey;
        data.entry=entry;
        data.source=(sheet,offset)=>{
          if(t.text!==text)return;
          const css=tabs.get(sheet.entry);
          if(sheet.entry && css && css.text!==sheet.text)return;
          const bytes=encoder.encode(sheet.text);
          const line=normalize((sheet.entry?'':decoder.decode(encoder.encode(text).subarray(0,sheet.start)))+decoder.decode(bytes.subarray(0,offset))).split('\n').length;
          jump(sheet.entry || entry,line);
        };
        await indexStyles(data,href=>asset(href,'sheet'),notice);
        if(id!==version)return;
        t.parsed={text,data};
        art.show(data,text,t.pos,mode==='preview' || current!==t || t.managed);
        if(t.reveal!=null){
          art.locate(t.reveal);
          delete t.reveal;
        }
        if(data.blocked)notice('存在不完整标签，请在源码模式中修正','warning');
      }catch(e){if(id===version) fail(e);}
    };
    // Let visual changes publish their rebased spans before dispatch. Start
    // the next parse ahead of the project journal's queued write.
    if(delay)scanTimer=setTimeout(render,delay);
    else queueMicrotask(render);
  }
  function switchMode(next){
    if(!documentTab && current) next='code';
    if(current && current!==documentTab && next==='design') next='split';
    mode=next;
    // The workbench is visible before the initial draft has been restored.
    // Enable page actions only once there is an actual target.
    $('data-center').disabled=!documentTab || current!==documentTab || current.managed || mode==='preview';
    $('data-debug').disabled=!documentTab;
    $('debug-actions').hidden=mode!=='preview' || !debugData;
    if(mode!=='preview'){debugData=false;multiple=false;$('devices-preview').classList.remove('active');}
    for(const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('active',b.dataset.mode===mode);
    code.hidden=!current || !['split','code'].includes(mode);
    $('source-pane').hidden=$('fold').hidden=code.hidden;
    paintSource();
    $('stage').hidden=!!current && mode==='code';
    $('surface').hidden=!documentTab || mode==='preview';
    $('runtime').hidden=mode!=='preview';
    if(mode!=='preview')$('runtime').replaceChildren();
    $('welcome').hidden=!!current;
    $('crumbs').hidden=mode==='code';
    updateLive();
    remember();
    scan();
    fit();
  }
  for(const el of document.querySelectorAll('[data-mode]')) el.onclick=()=>switchMode(el.dataset.mode==='preview' && mode==='preview'?'design':el.dataset.mode);
  function updateLive(){
    const route=project.routes.find(r=>r.entry===documentTab?.entry);
    $('live').hidden=!route;
    if(route) $('live').href=new URL('./'+route.html.split('/').map(encodeURIComponent).join('/'),project.url);
  }

  function persist(){
    if(restoring || !drafts || closed)return;
    clearTimeout(draftTimer);
    draftTimer=null;
    return drafts.write(tabs,current?.entry);
  }
  function storageError(){
    notice('草稿存储失败，已保留最近成功版本。请审阅保存或备份源码。','error');
  }
  $('versions').onclick=()=>restoreVersion({active:()=>current,drafts,persist,ask,modify,notice,fail});
  const renderTabs=tabStrip($('tabs'),tabs,activate,closeTab);
  function drawTabs(schedule=true){
    renderTabs(current);
    const count=changed().length;
    const status=count?count+' 个文件未保存':'已保存';
    if($('dirty').textContent!==status)$('dirty').textContent=status;
    $('save').disabled=busy || !count;
    const banner=$('conflict');
    const peer=current && !current.conflict && drafts?.peer(current.entry);
    banner.hidden=!current?.conflict && !peer;
    if(!banner.hidden)banner.replaceChildren(peer?'另一个窗口有草稿 · '+peer.session.slice(0,6)+' · v'+peer.version:'文件已在外部修改，草稿已保留。',button('比较与合并',()=>resolveConflict(current,peer).catch(fail)));
    if(schedule && !draftTimer && !restoring)draftTimer=setTimeout(persist,120);
  }
  function activate(t){
    navigation.cancel();
    if(current && current!==t){art.finish();current.parsed=null;}
    current=t;
    if(!t) documentTab=null;
    else if(isPage(t.entry)) documentTab=t;
    else if(!tabs.has(documentTab?.entry)) documentTab=[...tabs.values()].find(p=>isPage(p.entry));
    selectedFile=t?.entry;
    code.value=t?.text || '';
    code.readOnly=!t || t.managed;
    editsHistory.update();
    drawTabs();
    $('tabs').querySelector('.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
    const view=t && t!==documentTab ? (mode==='split' || t.entry.endsWith('.css')?'split':'code') : mode;
    switchMode(view);
    explorer();
    if(t?.managed) notice('托管文件只读，请在项目工具中修改');
    else if(t) notice(tree ? project.src+'/'+t.entry:'');
  }
  function createTab(entry,data,recovered){
    const t=openTab(tabs,entry,data,recovered);
    editsHistory.reopened(entry);
    return t;
  }
  const navigation=fileNavigation(tabs,entry=>post('work/read',{entry},signal),(entry,data)=>{
    const tab=tabs.get(entry) || createTab(entry,data);
    activate(tab);
    if(narrow())updateLayout({hideleft:true});
    return tab;
  },fail);
  const openFile=navigation.open;
  async function closeTab(t){
    if(busy)return;
    const before=t.text;
    if(dirty(t) && !await ask('放弃未保存的更改？',[node('p','',t.entry)],'放弃草稿'))return;
    if(busy || tabs.get(t.entry)!==t || t.text!==before)return;
    editsHistory.forget(t);
    tabs.delete(t.entry);
    if(t===documentTab)documentTab=null;
    if(t===current || !documentTab) activate(t===current?[...tabs.values()].at(-1):current);
    else drawTabs();
    persist();
  }
  const editsHistory=changes($('undo'),$('redo'),tabs,()=>current,(typing,primary)=>{
    if(!tabs.has(current?.entry) && primary)activate(primary);
    if(!typing)code.value=current.text;
    // Persist the first edit immediately. drawTabs schedules the trailing
    // snapshot for both canvas gestures and typing. Save and close flush it.
    if(!draftTimer)persist();
    paintSource();
    drawTabs();
    scan(typing?150:0);
    if(!typing && primary && ['library','files'].includes(pane))explorer();
  },notice);
  function modify(text,pos,typing=false){
    if(!current || current.managed)return;
    editsHistory.commit([{t:current,text,pos}],typing);
  }
  code.oninput=()=>{
    const nl=current.text.match(/\r\n?|\n/)?.[0] || '\n';
    modify(typed(current.text,code.value,nl),current.pos,true);
  };
  function cursor(){
    const before=code.value.slice(0,code.selectionStart);
    $('cursor').textContent='行 '+before.split('\n').length+'　列 '+(before.length-before.lastIndexOf('\n'));
    if(current===documentTab && mode==='split'){
      art.locate(encoder.encode(current.text.slice(0,rawOffset(current.text,code.selectionStart))).length);
    }
  }
  code.onclick=code.onkeyup=cursor;
  function keyboard(e){
    if(restoring)return;
    if(modal.open || e.isComposing || busy) return;
    const command=e.metaKey || e.ctrlKey;
    const key=e.key.toLowerCase();
    const field=e.target.matches?.('input,select,textarea,[contenteditable]') && e.target!==code;
    if(command && e.shiftKey && key==='f'){e.preventDefault();$('find').click();return;}
    if(command && key==='s'){e.preventDefault();save();return;}
    if(field || !current) return;
    if(command && (key==='z' || key==='y')){
      e.preventDefault();
      $(e.shiftKey || key==='y'?'redo':'undo').click();
      return;
    }
    if(e.target===code || mode==='code' || mode==='preview') return;
    const cmd=command?({c:'copy',v:'paste'})[key]:e.altKey?({arrowup:'up',arrowdown:'down'})[key]:
      ({escape:'parent',enter:'child',delete:'delete',backspace:'delete'})[key];
    if(cmd && !(key==='enter' && e.target.closest?.('button,a'))){e.preventDefault();art.command(cmd);}
  }
  document.addEventListener('keydown',keyboard,{signal});
  window.addEventListener('pagehide',persist,{signal});
  window.addEventListener('beforeunload',e=>{
    persist();
    if(changed().length){e.preventDefault();e.returnValue='';}
  },{signal});

  function previewCard(item){
    const sample=node('pre','hint',item.source.replace(/data:image[^"]+/g,'…'));
    sample.style.whiteSpace='pre-wrap';
    const frame=$('canvas').cloneNode(false);
    frame.removeAttribute('id');
    frame.title='组件示例';
    frame.removeAttribute('style');
    frame.onload=async()=>{
      try{
        const data=await post('work/scan',{entry:'example.html',text:item.source});
        if(frame.isConnected) previewExample(frame,data);
      }catch(e){fail(e);}
    };
    const info=[frame,sample,node('p','','原生事件 · '+item.events.join(' / '))];
    if(item.script) info.push(node('p','','插入时生成原生宿主、模块初始化与清理代码。在真实预览中验证。'),node('pre','hint',controller(item,'example-'+item.key)));
    if(item.fields.length) info.push(node('p','','属性 · '+item.fields.join(', ')));
    return ask(item.name+' · 默认示例',info,'插入').then(ok=>{if(ok)art.insert(item);});
  }
  const fileList=fileExplorer(file=>{
    if(file.dir || file.mime){
      navigation.cancel();
      selectedFile=file.entry;
      explorer();
    }else openFile(file.entry);
  });
  function explorer(){
    mediaSession?.abort();
    if(!tree) return;
    const titles={assets:'素材资源',files:'项目文件',pages:'页面',library:'组件库',tree:'DOM 结构'};
    $('panel-title').textContent=titles[pane];
    document.body.classList.toggle('tree',pane==='tree');
    for(const b of document.querySelectorAll('[data-pane]')) b.classList.toggle('active',pane===b.dataset.pane && !layout.hideleft);
    $('search').placeholder=pane==='library'?'搜索组件…':'搜索文件或路径…';
    $('refresh').hidden=pane==='library';
    $('sample').hidden=pane!=='library';
    const items=$('items'),q=$('search').value.trim().toLowerCase();
    if(pane!=='files' && pane!=='pages'){
      fileList({});
      items.replaceChildren();
    }
    items.onclick=null;
    if(pane==='assets')return mediaPanel(items,q);
    if(pane==='library'){
      const favorites=new Set();
      const key=tree.key+'-favorites';
      try{for(const id of JSON.parse(localStorage.getItem(key) || '[]'))favorites.add(id);}catch{}
      items.onclick=e=>{
        const id=e.target.closest('[data-favorite]')?.dataset.favorite;
        if(!id)return;
        if(favorites.has(id))favorites.delete(id);else favorites.add(id);
        try{localStorage.setItem(key,JSON.stringify([...favorites]));explorer();}
        catch{notice('无法保存收藏','warning');}
      };
      function star(id,name){
        const active=favorites.has(id);
        const b=node('button','favorite',active?'★':'☆');
        b.type='button';
        b.dataset.favorite=id;
        b.setAttribute('aria-pressed',String(active));
        b.setAttribute('aria-label','收藏 '+name);
        return b;
      }
      componentPanel(items,q,star,favorites);
      const groups=new Map();
      for(const item of library){
        if(!(item.name+item.key+item.group).toLowerCase().includes(q)) continue;
        const category=favorites.has(item.key)?'已收藏':item.group;
        let group=groups.get(category);
        if(!group){
          group=node('div','palette');
          groups.set(category,group);
          if(category==='已收藏')items.prepend(node('h3','',category),group);
          else items.append(node('h3','',category),group);
        }
        const b=button(item.name,()=>art.insert(item),item.icon);
        art.draggable(b,item);
        b.title=item.key+' · 点击插入，右键或 Shift + 点击预览';
        if(item.group==='NetbaUI') b.setAttribute('aria-label','NetbaUI '+item.name);
        b.onclick=e=>e.shiftKey || $('sample').ariaPressed==='true'?previewCard(item):art.insert(item);
        b.oncontextmenu=e=>{e.preventDefault();previewCard(item);};
        const pair=node('div','palette-entry');
        pair.append(b,star(item.key,item.name));
        group.append(pair);
      }
      if(!groups.size) items.append(node('p','','没有匹配组件'));
      return;
    }
    fileList({items,tree,tabs,pane,q,selectedFile,newFile,operation,projectHistory});
  }
  $('sample').onclick=()=>{$('sample').ariaPressed=String($('sample').ariaPressed!=='true');};
  $('search').oninput=explorer;
  for(const el of document.querySelectorAll('[data-pane]')) el.onclick=()=>{
    const next=el.dataset.pane;
    updateLayout({hideleft:pane===next && !layout.hideleft,...(narrow()?{hideright:true}:{})});
    pane=next;
    $('search').value='';
    explorer();
    remember();
  };
  function selectedDir(){
    return tree.files.find(f=>f.entry===selectedFile)?.dir?selectedFile+'/':(selectedFile?.slice(0,selectedFile.lastIndexOf('/')+1) || '');
  }
  async function newFile(page=false){
    if(!tree)return;
    const path=field((page || pane!=='files'?tree.pages+'/':selectedDir())+'untitled.html');
    const template=choose('模板',{'blank':'空白页面','home':'响应式首页','empty':'空白文件'},'blank',()=>{});
    const ok=await ask('新建文件',[labelled('相对路径',path),labelled('模板',template),node('p','','相对于 '+project.src+'，支持 HTML、NBHTML、CSS、JS 和 TS。')],'新建');
    if(!ok)return;
    const entry=path.value.trim();
    if(!/^[^\\:?#<>|"*]+$/.test(entry) || entry.split('/').some(p=>!p || p.startsWith('.')) ||
      (!isPage(entry) && !/\.(?:css|m?[jt]s)$/i.test(entry))) return notice('文件路径或扩展名无效','error');
    if(tabs.has(entry) || tree.files.some(f=>f.entry===entry))return notice('文件已存在','error');
    const text=isPage(entry) && template.value!=='empty'?pageTemplate(template.value==='home'):'';
    const t=createTab(entry,null,{text,digest:null});
    if(isPage(entry))mode='design';
    activate(t);
    if(isPage(entry)){pane='library';$('search').value='';explorer();}
  }
  $('new').onclick=()=>newFile();
  $('start').onclick=()=>newFile(true);
  async function resolveConflict(t,peer){
    const before=t.text;
    const data=peer?await drafts.read(peer):tree.files.some(f=>f.entry===t.entry)?await post('work/read',{entry:t.entry}):null;
    if(current!==t || t.text!==before)return;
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
    if(!ok || (data?.managed && ok==='yes') || t!==current || t.text!==before || tabs.get(t.entry)!==t)return;
    if(peer){
      drafts.acknowledge(peer);
      modify(result());
    }else{
      editsHistory.forget(t);
      if(ok==='reload' && !data){tabs.delete(t.entry);activate([...tabs.values()].at(-1));persist();return;}
      t.digest=data?.digest ?? null;
      t.base=data?.text ?? '';
      t.managed=!!data?.managed;
      t.conflict=false;
      if(ok==='reload')t.text=t.base;
      else modify(result());
    }
    activate(t);
    persist();
  }
  async function snapshot(watch){
    const tree=await post('work/tree',{watch},signal);
    const project=await post('state',{},signal);
    return {tree,project};
  }
  const refreshes=workspaceRefresh({
    tabs,blocked:()=>restoring || busy || modal.open || !tree,fail,
    async load(watch){
      const next=await snapshot(watch);
      next.synced=(await drafts.sync()).ok;
      return next;
    },
    commit(next,redraw){
      tree=next.tree;
      project=next.project;
      navigation.invalidate();
      clearAssets();
      conflictStatus(tree,tabs,notice);
      drawTabs(false);
      updateLive();
      if(redraw){explorer();scan();}
    }
  });
  const refresh=refreshes.request;
  modal.addEventListener('close',refreshes.resume,{signal});
  function setBusy(value){
    busy=value;
    if(value)refreshes.invalidate();
    $('build').disabled=value;
    drawTabs(false);
  }
  $('refresh').onclick=()=>refresh(true);
  window.addEventListener('focus',()=>{if(!document.hasFocus() || document.activeElement===$('canvas'))return; refresh();},{signal});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();else persist();},{signal});
  const report=result=>reportBuild(result,notice,locationButton);
  async function review(operation,proposal){
    if(busy || signal.aborted)return;
    art.finish();
    const assetOnly=['asset','assets'].includes(operation?.kind);
    const pending=assetOnly?[]:changed();
    if(operation && pending.length)return notice('请先保存所有草稿','warning');
    if(!proposal && !operation && !pending.length)return;
    if(proposal && pending.length)throw Error('请先保存其他草稿，再联合生成');
    const conflict=pending.find(t=>t.conflict);
    if(conflict){activate(conflict);return resolveConflict(conflict);}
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
      const sync=await drafts.sync();
      if(!sync.ok)throw new Error('未能核实草稿版本，已阻止写入。请重试或导出草稿。');
      if(written?.ok===false)throw new Error('草稿未能同步，请导出备份或清理空间后重试');
      const shared=pending.find(t=>drafts.peer(t.entry));
      if(shared){activate(shared);return await resolveConflict(shared,drafts.peer(shared.entry));}
      const plan=await post('work/plan',{revision:tree.revision,edits,operation,retire:proposal?.retire,version:proposal?.version,draftStamp:sync.stamp});
      if((proposal || ['remove','restore'].includes(operation?.kind)) && plan.changes.some(c=>drafts.peer(c.file.slice(project.src.length+1))))throw Error('涉及其他窗口草稿，请比较后再保存');
      if(!plan.changes.length && !plan.folders?.length)return notice('内容没有变化');
      const info=reviewDetails(plan,project,proposal);
      if(!await ask('审阅变更',info,'确认写入并构建',[],true))return;
      if(!assetOnly && !unchanged()) throw new Error('草稿已改变，请重新审阅');
      const verified=await drafts.sync();
      if(!assetOnly && !unchanged())throw new Error('草稿已改变，请重新审阅');
      if(!verified.ok || verified.stamp!==sync.stamp)throw new Error('未能确认相同草稿版本，请刷新后重新审阅');
      if(pending.some(t=>drafts.peer(t.entry)))throw new Error('其他窗口新增了草稿，请比较后再保存');
      if(signal.aborted)return;
      phase='applying';
      const result=await post('apply',{id:plan.id});
      phase='committed';
      navigation.invalidate();
      drafts.published();
      context.emit('workspace.published',{entries:plan.changes.map(c=>c.file)});
      report(result);
      publishTabs({plan,result,operation,proposal,src:project.src,tabs,history:editsHistory,submitted});
      if(current && !tabs.has(current.entry) || documentTab && !tabs.has(documentTab.entry)){
        activate(tabs.get(current?.entry) || [...tabs.values()].at(-1));
      }else if(current && (operation || proposal) && code.value!==normalize(current.text)){
        code.value=current.text;
        paintSource();
      }
      selectedFile=operation?.to || current?.entry;
      if((await persist())?.ok===false)throw Error('草稿未同步，请保留当前窗口并备份');
    }catch(e){
      if(phase==='applying' && !e.rejected)for(const t of pending)t.conflict=true;
      fail({message:writeFailure(e,phase),diagnostic:e.diagnostic});
    }finally{
      setBusy(false);
      const synced=await refresh(!!operation || !!proposal || mode==='preview');
      if(!synced && phase==='committed')notice('已写入项目，工作区同步失败。请刷新核对，不要重复提交。','error');
      if(!operation && !proposal && pane!=='library')explorer();
    }
  }
  function historyLabel(record){
    return (record.interrupted?'未完成 · ':'')+new Date(Number(record.id.split('-')[0])).toLocaleString()+' · '+record.files.length+' 项 · '+(record.files[0] || '目录');
  }
  async function projectHistory(){
    try{
      const records=await post('work/history');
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
    const from=selectedFile;
    if(kind==='remove'){
      try{
        const owners=(await post('work/uses'))[from];
        if(owners?.length)throw Error('文件仍由以下文件引用 · '+owners.join('、'));
        const file=await post('work/read',{entry:from});
        return review({kind:'remove',entry:from,digest:file.digest});
      }catch(e){return fail(e);}
    }
    const path=field(kind==='mkdir'?selectedDir()+'new-folder':from);
    const label=({mkdir:'新建目录',copy:'复制',move:'移动',rename:'重命名'})[kind];
    if(!await ask(label,[labelled('目标路径',path),node('p','','相对于 '+project.src+'。可确定的静态引用将列入同一份审阅。')],'审阅'))return;
    const to=path.value.trim();
    return review(kind==='mkdir'?{kind,to}:{kind:kind==='rename'?'move':kind,from,to});
  }
  function save(){return context.execute('designer.save');}
  context.command('designer.save',()=>review().catch(fail));
  $('save').onclick=save;
  context.command('designer.build',()=>buildProject({busy:()=>busy,setBusy,changed,ask,report,fail,refresh,preview:()=>mode==='preview',notice,signal}));
  $('build').onclick=()=>context.execute('designer.build');
  async function start(){
    for(let attempt=0;attempt<3;attempt++){
      ({project,tree}=await snapshot([]));
      if(tree.revision && project.revision===tree.revision)break;
      if(attempt===2)throw Error('工作区版本持续变化，请重新打开');
    }
    const label=document.createTextNode(' · '+project.name);
    $('project').append(label);
    context.own(()=>label.remove());
    document.title=project.name+' · UI Designer · Netba Studio';
    storageKey='netba-drafts-'+tree.key;
    let saved;
    try{
      const stored=JSON.parse(localStorage.getItem('netba-layout'));
      if(stored){
        layout={...layout,...stored};
        pane=layout.pane || pane;
        mode=layout.mode==='preview'?'design':layout.mode || mode;
      }
      saved=JSON.parse(sessionStorage.getItem(storageKey));
    }catch{}
    let browser;
    try{browser=await draftStore(storageKey,storageError);}catch{storageError();}
    drafts=await sessions(storageKey,browser,notice,saved=>{
      if(restoring)return;
      drawTabs(false);
      if(saved)refresh(true);
    });
    if(signal.aborted){drafts.close();return;}
    saved=drafts.saved ?? saved;
    if(narrow())layout.hideleft=layout.hideright=true;
    layoutView();
    if(saved){
      for(const item of saved.items){
        const file=tree.files.find(f=>f.entry===item.entry);
        if(!file && item.text==null) continue;
        let data;
        if(file)try{data=await post('work/read',{entry:item.entry},signal);}
        catch(error){
          if(signal.aborted)return;
          fail(error);
          if(item.text==null)continue;
        }
        const tab=createTab(item.entry,data,item);
        if(file && !data)tab.conflict=true;
      }
      activate(tabs.get(saved.active) || [...tabs.values()].at(-1));
      if(changed().length)notice('已恢复 '+changed().length+' 份未保存草稿','build');
    }else{
      const first=project.routes.find(r=>r.html==='index.html') || project.routes[0];
      if(first)await openFile(first.entry);
      else activate(null);
    }
    if(signal.aborted)return;
    restoring=false;
    refreshes.resume();
    persist();
    if(project.error)fail({message:project.error,diagnostic:project.diagnostic});
  }
  let multiple=false,debugData=false;
  $('application').onclick=async()=>{
    if(busy)return;
    try{
      const {application}=await import('./application.js');
      await application({tree,tabs,ask,changed,notice,async commit(files,retire=[],preserved=[],version){
        if(busy || !files.length)return;
        if(files.some(f=>f.file?.managed || f.file?.conflict || (tabs.has(f.entry) && tabs.get(f.entry).text!==f.file?.text)))throw Error('文件已变化或只读，请重新核对');
        return review(undefined,{files,retire,preserved,version});
      }});
    }catch(e){fail(e);}
  };
  $('data-center').onclick=()=>dataEditor();
  async function dataEditor(n,initial){
    const t=current;
    if(!t || t!==documentTab || t.managed || mode==='preview' || busy)return notice('请先打开一个可编辑的页面','warning');
    const before=t.text;
    try{
      const {editData}=await import('./data.js');
      const doc=t.parsed?.text===before?t.parsed.data:await post('work/scan',{entry:t.entry,text:before});
      if(t!==current || t.text!==before || n && !doc.nodes.includes(n))return;
      await editData({tab:t,doc,n,tree,tabs,project,ask,initial,relative,commit({entry,file,html,text,shared}){
        if(t!==current || busy || t.text!==before || t.conflict || file?.conflict)throw new Error('请重新核对当前文件');
        const files=[{entry,file,text}];
        if(shared)files.push(shared);
        if(tabs.size+files.filter(f=>!tabs.has(f.entry)).length>48)throw new Error('请先关闭部分标签页');
        if(files.some(f=>f.file?.managed || f.file?.conflict))throw new Error('关联文件只读或存在冲突');
        const changes=files.map(f=>({t:tabs.get(f.entry) || createTab(f.entry,f.file),text:f.text,create:!f.file}));
        editsHistory.commit([{t,text:html,pos:n?.start},...changes]);
      }});
    }catch(e){fail(e);}
  }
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
    if(!documentTab)return notice('请打开页面','warning');
    debugData=true;
    multiple=false;
    $('output').hidden=false;
    notice('数据调试 · 仅临时构建，切回设计模式结束','build');
    switchMode('preview');
  };
  window.addEventListener('message',event=>{
    if(!debugData || mode!=='preview' || event.data?.type!=='page-data')return;
    const frame=$('runtime').querySelector('iframe');
    if(!frame || frame.contentWindow!==event.source || new URL(frame.src).origin!==event.origin)return;
    const {kind,target,text}=event.data;
    if(![kind,target,text].every(v=>typeof v==='string'))return;
    const page=documentTab;
    notice((kind+' · '+target+'  '+text).slice(0,2200),kind.endsWith('错误')?'error':'build');
    const row=$('log').firstElementChild;
    if(row){
      row.dataset.trace='true';
      row.prepend(document.createTextNode(new Date().toISOString().slice(11,23)+' '));
      try{if(JSON.parse(text)?.ms>100)row.prepend(document.createTextNode('慢操作 · '));}catch{}
      filterTrace(row);
    }
    if(['表达式','计算错误','状态','依赖','请求','响应','缓存命中'].includes(kind))row?.append(button('编辑数据源',async()=>{
      if(page!==documentTab || page!==current)return;
      switchMode('design');
      await dataEditor(null,{source:target});
    }));
    if(['动作','步骤结果','暂停'].includes(kind)){
      const match=/pageData\.events\[(\d+)\]/.exec(kind==='暂停'?target:text);
      if(match)row?.append(button('编辑事件',async()=>{
        if(page!==documentTab || page!==current)return;
        switchMode('design');
        await dataEditor(null,{event:Number(match[1])});
      }));
    }
    if(kind==='绑定')row?.append(button('编辑绑定',async()=>{
      if(page!==documentTab || page!==current)return;
      switchMode('design');
      const n=page.parsed?.data.nodes.find(item=>item.attrs?.id?.value===target);
      if(n)await dataEditor(n);
    }));
    row?.append(button('定位',async()=>{
      if(page!==documentTab)return;
      try{
        if(kind==='绑定' || kind==='错误' || kind==='组件错误' || kind==='校验错误' || kind.startsWith('执行')){
          const doc=page.parsed?.text===page.text?page.parsed.data:await post('work/scan',{entry:page.entry,text:page.text});
          const n=doc.nodes.find(n=>n.attrs?.id?.value===target);
          if(n && page===documentTab){
            page.reveal=n.start;
            activate(page);
            switchMode('split');
            return;
          }
        }
        const entry=kind.startsWith('接口')?'scripts/api.js':page.entry+'.data.js';
        const source=tabs.get(entry) || await post('work/read',{entry});
        const i=source.text.indexOf(JSON.stringify(target));
        if(page===documentTab)await jump(entry,i<0?1:source.text.slice(0,i).split('\n').length);
      }catch(e){fail(e);}
    }));
  },{signal});
  $('devices-preview').onclick=()=>{
    if(!documentTab)return;
    multiple=mode!=='preview' || !multiple;
    switchMode('preview');
  };
  function relative(entry,target){
    const from=entry.split('/').slice(0,-1),to=target.split('/');
    while(from.length && from[0]===to[0]){from.shift();to.shift();}
    return ('../'.repeat(from.length) || './')+to.join('/');
  }
  async function extract(n,source,model){
    const t=current,before=t.text;
    try{
      const tools=await import('./components.js');
      const result=await tools.extract({n,source,model,ask,field,relative,key:storageKey});
      if(!result || t!==current || before!==t.text)return;
      const {entry,markup,template}=result;
      if(tree.files.some(f=>f.entry===entry) || tabs.has(entry))throw new Error('组件文件已存在');
      const text=splice(before,[{start:n.start,end:n.end,value:markup}]);
      const exists=p=>tabs.has(p) || tree.files.some(f=>f.entry===p);
      const controller=t.entry+'.data.js',bundle=entry+'.bindings.json';
      if(exists(bundle))throw Error('已有同名组件绑定，请先核对');
      const create=[];
      if(result.ids.length && exists(controller)){
        const src=tabs.get(controller) || await post('work/read',{entry:controller});
        const {componentData}=await import('./transfer.js');
        const unit=componentData(src.text,result,t.entry,relative);
        if(unit){
          unit.links=model.links.filter(l=>/^\.{1,2}\//.test(l.href)).map(l=>({
            href:relative(entry,new URL(l.href,'https://project.invalid/'+t.entry).pathname.slice(1)),media:l.media}));
          unit.styles=[];
          for(const style of model.styles.filter(s=>s.plain)){
            const bytes=encoder.encode(style.text);
            for(const rule of await post('work/css',{text:style.text})){
              const match=/^([.#])([\w-]+)(:hover|:focus|:active|:disabled)?$/.exec(rule.selector);
              if(!match || !(match[1]==='#'?unit.ids:unit.classes).includes(match[2]))continue;
              let css=decoder.decode(bytes.subarray(rule.start,rule.at+1));
              if(/url\s*\(/i.test(css))throw Error('请将引用资源的规则放在独立样式表');
              for(const scope of rule.scope.slice().reverse())css=scope+' { '+css+' }';
              unit.styles.push({plain:true,text:css});
            }
          }
          if(src.conflict || current!==t || before!==t.text || exists(entry) || exists(bundle))throw Error('文件已变化，请重新提取');
          create.push({t:createTab(bundle,null),text:JSON.stringify(unit,null,2)+'\n',create:true});
        }
      }
      const fragment=createTab(entry,null);
      editsHistory.commit([{t,text,pos:n.start},{t:fragment,text:template+(before.includes('\r\n')?'\r\n':'\n'),create:true},...create]);
      result.remember(notice);
      explorer();
    }catch(e){notice(e.message,'warning');}
  }
  async function component(n,cmd,entry){
    const t=current;
    if(!t || t!==documentTab || t.managed)return notice('请先选择可编辑页面');
    const before=t.text;
    try{
      const {instance}=await import('./components.js');
      const pack=entry+'.bindings.json';
      const data=!n && (tabs.get(pack) || tree.files.some(f=>f.entry===pack) && await post('work/read',{entry:pack}));
      if(data?.conflict)throw Error('请先解决组件绑定冲突');
      const unit=data?JSON.parse(data.text):null;
      const result=await instance({t,n,cmd,entry,unit,ask,field,relative,openFile,tabs,project,key:storageKey});
      if(result==null || current!==t || before!==t.text)return;
      if(n)modify(splice(before,[{start:n.start,end:n.end,value:result}]),n.start);
      else art.insert({...(unit?result:{source:result}),group:'项目组件'});
    }catch(e){notice(e.message,'warning');}
  }
  function componentPanel(items,q,star,favorites){
    const paths=new Set([...tree.files.map(f=>f.entry),...tabs.keys()]);
    const matches=[...paths].filter(p=>p.startsWith('components/') && p.endsWith('.html') && p.toLowerCase().includes(q));
    if(matches.length)items.append(node('h3','','项目组件'));
    for(const entry of matches.sort((a,b)=>Number(favorites.has(b))-Number(favorites.has(a)))){
      const btn=button(basename(entry),()=>component(null,'insert',entry),'box');
      btn.className='file';
      const pair=node('div','palette-entry');
      pair.append(btn,star(entry,entry));
      items.append(pair);
    }
  }
  let mediaSession;
  async function mediaPanel(items,q){
    const token=mediaSession=new AbortController();
    try{
      const {gallery}=await import('./media.js');
      if(token.signal.aborted)return;
      await gallery({items,q,tree,notice,review,fail,ask,field,signal:token.signal,insert:(f,el)=>{
        if(!documentTab || current!==documentTab)return el?undefined:notice('请先选择页面');
        const url=relative(current.entry,f.entry);
        if(f.mime.startsWith('image/')){
          const set=f.variants?.map(([entry,w])=>relative(current.entry,entry)+' '+w+'w').join(', ');
          const item={source:'<img'+(set?' srcset="'+escape(set)+'" sizes="100vw"':'')+' src="'+escape(url)+'" alt="'+escape(basename(f.entry))+'">',group:'素材'};
          return el?art.draggable(el,item):art.insert(item);
        }
        const item={font:basename(f.entry).split('.')[0],url,source:'<span></span>'};
        return el?art.draggable(el,item):art.insert(item);
      }});
    }catch(e){if(!token.signal.aborted)fail(e);}
  }


  async function jump(entry,line,column=1,needle=''){
    const target=await openFile(entry);
    if(!target || current!==target)return;
    switchMode('code');
    const start=code.value.split('\n',line-1).reduce((sum,s)=>sum+s.length+1,0);
    const pos=needle?code.value.indexOf(needle,start):start+Math.max(0,column-1);
    paint?.reveal();
    code.focus();
    code.setSelectionRange(Math.max(0,pos),Math.max(0,pos)+needle.length);
    code.scrollTop=Math.max(0,(line-4)*parseFloat(getComputedStyle(code).lineHeight));
    cursor();
  }
  function locationButton({file,line,column}){
    if(!file || !tree || !line)return;
    const path=file.replaceAll('\\','/');
    const source=tree.files.find(f=>f.editable && (f.entry===path || path.endsWith('/'+project.src+'/'+f.entry) || path===project.src+'/'+f.entry));
    if(source)$('log').firstElementChild?.append(button('定位 '+source.entry+' · '+line,()=>jump(source.entry,line,column)));
  }
  $('find').onclick=()=>searchWorkspace({code,modal,ask,tabs,active:()=>current,activate,jump,notice,fail,createTab,editsHistory,signal});
  $('diagnose').onclick=()=>runDiagnostics({code,tab:documentTab,tree,src:project.src,tabs,changed,notice,jump,active:()=>current,switchMode,art,fail,signal});

  context.panel('designer.canvas',{element:$('stage'),title:'UI Designer'});
  context.menu('designer.save',{command:'designer.save',label:'保存'});
  context.menu('designer.build',{command:'designer.build',label:'构建'});
  context.provide('designer.workspace',{refresh,active:()=>current?.entry});
  context.own(()=>{
    persist();
    closed=true;
    document.body.inert=true;
    navigation.cancel();
    refreshes.dispose();
    version++;
    clearTimeout(scanTimer);
    clearTimeout(draftTimer);
    pendingPreview?.abort();
    pendingScan?.abort();
    mediaSession?.abort();
    drafts?.close();
    clearAssets();
    $('runtime').replaceChildren();
    if(modal.open)modal.close('');
  });
  // Restore drafts before making the page interactive.
  await start();
  if(!signal.aborted){
    document.body.inert=false;
    document.body.removeAttribute('aria-busy');
  }
}
