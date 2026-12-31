import {fileExplorer} from './file-list.js';
import {buildProject,reportBuild} from './build.js';
import {icon,button,field,external} from './workbench-ui.js';
import {tabStrip,openTab,dirty,basename,isPage} from './tabs.js';
import {assetCache} from './asset-cache.js';
import {searchWorkspace} from './search.js';
import {runDiagnostics} from './work-diagnostics.js';
import {restoreVersion} from './draft-versions.js';
import {runtimePreview} from './runtime-preview.js';
import {fileNavigation,workspaceRefresh,conflictStatus,fileIndex} from './workspace.js';
import {saveFlow} from './save.js';
import {conflictResolver} from './conflicts.js';
import {projectOperations} from './project-operations.js';
import {node, labelled, choose, post, observeLayout} from './controls.js';
import {encoder,decoder,normalize,rawOffset,typed,splice,escape} from './ranges.js';
import {previewCoordinator} from './preview-coordinator.js';
import {canvas,previewExample} from './canvas.js';
import {library,pageTemplate,controller} from './library.js';

import {sessions} from './sessions.js';
import {draftStore,changes} from './drafts.js';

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
  let busy=false,draftTimer,drafts;
  const state=()=>({tree,project,current,documentTab,selectedFile,drafts,busy,mode,pane,layout,storageKey});
  let restoring=true,paint,loading;
  function paintSource(){
    if(code.hidden)return;
    if(paint)return paint();
    loading??=import('./editor.js').then(({editor})=>{
      if(signal.aborted)return;
      paint=editor(code,()=>current,notice,['section','article','header','footer','button','input','label','form','aside','main','span','div','nav',...library.map(item=>item.key)],storageKey,signal);
      if(current && !code.hidden)paint();
    }).catch(error=>{loading=null;fail(error);});
  }
  let errors=0,warnings=0;
  function notice(msg,level='info'){
    if(signal.aborted)return;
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
    else links.push(node('p','','当前为单项目 dev 会话。使用 netba studio projects 目录 启动多项目管理器。'));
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
    if(mode==='preview')runtime.fit(box.clientWidth-padding,layout);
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
  observeLayout($('stage'),fit,signal);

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
  const runtime=runtimePreview({documentTab:()=>documentTab,current:()=>current,mode:()=>mode,
    tabs,activate:activateTab,jump,switchMode,dataEditor,notice,fail,signal});
  const scan=previewCoordinator({signal,state,art,runtime,changed,tabs,asset,jump,fit,notice,fail});
  function switchMode(next){
    if(!documentTab && current) next='code';
    if(current && current!==documentTab && next==='design') next='split';
    mode=next;
    // The workbench is visible before the initial draft has been restored.
    // Enable page actions only once there is an actual target.
    $('data-center').disabled=!documentTab || current!==documentTab || current.managed || mode==='preview';
    $('data-debug').disabled=!documentTab;
    runtime.modeChanged(mode);
    for(const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('active',b.dataset.mode===mode);
    code.hidden=!current || !['split','code'].includes(mode);
    $('source-pane').hidden=$('fold').hidden=code.hidden;
    paintSource();
    $('stage').hidden=!!current && mode==='code';
    $('surface').hidden=!documentTab || mode==='preview';
    $('runtime').hidden=mode!=='preview';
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
  const renderTabs=tabStrip($('tabs'),tabs,activateTab,closeTab);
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
  function activateTab(t){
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
    activateTab(tab);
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
    if(t===current || !documentTab) activateTab(t===current?[...tabs.values()].at(-1):current);
    else drawTabs();
    persist();
  }
  const editsHistory=changes($('undo'),$('redo'),tabs,()=>current,(typing,primary)=>{
    if(!tabs.has(current?.entry) && primary)activateTab(primary);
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
    const command=e.metaKey || e.ctrlKey;
    if(command && e.key.toLowerCase()==='s')e.preventDefault();
    if(modal.open || e.isComposing || busy)return;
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
    return fileIndex(tree).get(selectedFile)?.dir?selectedFile+'/':(selectedFile?.slice(0,selectedFile.lastIndexOf('/')+1) || '');
  }
  async function newFile(page=false){
    if(!tree || busy || signal.aborted)return;
    const path=field((page || pane!=='files'?tree.pages+'/':selectedDir())+'untitled.html');
    const template=choose('模板',{'blank':'空白页面','home':'响应式首页','empty':'空白文件'},'blank',()=>{});
    const ok=await ask('新建文件',[labelled('相对路径',path),labelled('模板',template),node('p','','相对于 '+project.src+'，支持 HTML、NBHTML、CSS、JS 和 TS。')],'新建');
    if(!ok)return;
    const entry=path.value.trim();
    if(!/^[^\\:?#<>|"*]+$/.test(entry) || entry.split('/').some(p=>!p || p.startsWith('.')) ||
      (!isPage(entry) && !/\.(?:css|m?[jt]s)$/i.test(entry))) return notice('文件路径或扩展名无效','error');
    if(tabs.has(entry) || fileIndex(tree).has(entry))return notice('文件已存在','error');
    const text=isPage(entry) && template.value!=='empty'?pageTemplate(template.value==='home'):'';
    const t=createTab(entry,null,{text,digest:null});
    if(isPage(entry))mode='design';
    activateTab(t);
    if(isPage(entry)){pane='library';$('search').value='';explorer();}
  }
  $('new').onclick=()=>newFile();
  $('start').onclick=()=>newFile(true);
  async function snapshot(watch){
    const tree=await post('work/tree',{watch},signal);
    const project=await post('state',{},signal);
    return {tree,project};
  }
  const refreshes=workspaceRefresh({
    tabs,blocked:()=>restoring || busy || modal.open || !tree,fail,
    async load(watch){
      const next=await snapshot(watch);
      // A failed draft acknowledgement is independent of source writes.
      // Reconcile the newest snapshot, never resend the consumed review.
      const stored=drafts.needsWrite()?await persist():null;
      next.synced=(await drafts.sync()).ok && stored?.ok!==false;
      return next;
    },
    commit(next,redraw){
      const changedProject=tree.revision!==next.tree.revision;
      tree=next.tree;
      project=next.project;
      navigation.invalidate();
      if(redraw || changedProject)clearAssets();
      conflictStatus(tree,tabs,notice);
      drawTabs(false);
      updateLive();
      if(redraw || changedProject){explorer();scan();}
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
  const resolveConflict=conflictResolver({state,tabs,signal,ask,editsHistory,activateTab,modify,persist,notice,refresh});
  const review=saveFlow({context,state,tabs,changed,persist,setBusy,refresh,ask,activateTab,resolveConflict,
    finish:()=>art.finish(),editsHistory,report,notice,fail,explorer,published(operation,proposal){
      navigation.invalidate();
      clearAssets();
      if(current && !tabs.has(current.entry) || documentTab && !tabs.has(documentTab.entry)){
        activateTab(tabs.get(current?.entry) || [...tabs.values()].at(-1));
      }else if(current && (operation || proposal) && code.value!==normalize(current.text)){
        code.value=current.text;
        paintSource();
      }
      selectedFile=operation?.to || current?.entry;
    }});
  const {projectHistory,operation}=projectOperations({state,selectedDir,ask,review,notice,fail,signal});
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
    },signal);
    if(signal.aborted){await drafts.close();return;}
    saved=drafts.saved ?? saved;
    if(narrow())layout.hideleft=layout.hideright=true;
    layoutView();
    if(saved){
      for(const item of saved.items){
        const file=fileIndex(tree).get(item.entry);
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
      activateTab(tabs.get(saved.active) || [...tabs.values()].at(-1));
      if(changed().length)notice('已恢复 '+changed().length+' 份未保存草稿','build');
    }else{
      const first=project.routes.find(r=>r.html==='index.html') || project.routes[0];
      if(first)await openFile(first.entry);
      else activateTab(null);
    }
    if(signal.aborted)return;
    restoring=false;
    refreshes.resume();
    persist();
    if(project.error)fail({message:project.error,diagnostic:project.diagnostic});
  }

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
      if(fileIndex(tree).has(entry) || tabs.has(entry))throw new Error('组件文件已存在');
      const text=splice(before,[{start:n.start,end:n.end,value:markup}]);
      const exists=p=>tabs.has(p) || fileIndex(tree).has(p);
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
      const data=!n && (tabs.get(pack) || fileIndex(tree).has(pack) && await post('work/read',{entry:pack}));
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
  $('find').onclick=()=>searchWorkspace({code,modal,ask,tabs,active:()=>current,activate:activateTab,jump,notice,fail,createTab,editsHistory,signal});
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
    clearTimeout(draftTimer);
    $('tabs').replaceChildren();
    $('items').replaceChildren();
    mediaSession?.abort();
    clearAssets();
    $('runtime').replaceChildren();
    if(modal.open)modal.close('');
    return drafts?.close();
  });
  // Restore drafts before making the page interactive.
  await start();
  if(!signal.aborted){
    document.body.inert=false;
    document.body.removeAttribute('aria-busy');
  }
}
