import {action,node,post} from './controls.js';
const $=id=>document.getElementById(id);

export function projectBrowser(review,context){
  // Query live output separately so browsing cannot discard an unsaved design.
  const catalog = $('catalog');
  const query = $('catalog-query');
  const results = $('catalog-results');
  const total = $('catalog-total');
  const issue = $('catalog-error');
  let browsing;
  $('close-catalog').onclick = () => catalog.close();
  catalog.onclose = () => {
    if (catalog.open) return;
    browsing?.abort();
    query.oninput = null;
    results.replaceChildren();
  };
  $('browse-pages').onclick = async () => {
    browsing?.abort();
    browsing = new AbortController();
    const {signal} = browsing;
    let choice=0;
    query.value = '';
    issue.hidden = true;
    total.textContent = '正在读取页面…';
    $('browse-pages').focus();
    catalog.showModal();
    try {
      const state = await post('state',{},signal);
      if (signal.aborted || !catalog.open) return;
      if (state.error) {
        issue.textContent = '构建失败，保留上次成功的预览。'+state.error;
        issue.hidden = false;
      }
      const titles = new Map();
      for (const p of Object.values(state.pages)) titles.set(p.slug+'/index.html','接口页面 · '+p.title);
      for (const p of Object.values(state.documents)) titles.set(p.slug+'.html','静态编辑器 · '+p.title);
      const rows = state.routes.map(({entry,html,render,scriptFree})=>{
        const path = html.split('/').map(encodeURIComponent).join('/');
        const link = node('a','nb-link',titles.get(html) || html);
        link.href = new URL('./'+path,state.url).href;
        link.target = '_blank';
        link.rel = 'noopener';
        const mode = render==='ssr' ? 'SSR 预览' : (render || 'html').toUpperCase();
        const item = node('li','');
        item.append(link,node('span','nb-badge',mode+(scriptFree?' · 零 JS':'')),
          node('code','',state.src+'/'+entry+' → '+decodeURI(link.pathname)));
        if (!Object.hasOwn(state.documents,html.replace(/\.html$/,''))) {
          const button=action('编辑源码',async()=>{
            const ticket=++choice;
            button.disabled=true;
            try {
              const {openSource}=await import('./source.js');
              const draft=await post('source',{entry},signal);
              if (ticket===choice && !signal.aborted && catalog.open) openSource(entry,draft,change=>review(false,null,change));
            } catch(error) {
              if (ticket===choice && !signal.aborted) { issue.textContent=error.message; issue.hidden=false; }
            } finally { button.disabled=false; }
          });
          item.insertBefore(button,item.lastChild);
        }
        return item;
      });
      query.oninput = () => {
        const term = query.value.trim().toLowerCase();
        const matches = rows.filter(row=>row.textContent.toLowerCase().includes(term));
        total.textContent = '显示 '+matches.length+' / '+rows.length+' 页 · 在新标签页预览';
        results.replaceChildren(...matches);
      };
      query.oninput();
    } catch (err) {
      if (!signal.aborted) total.textContent = err.message;
    }
  };

  context.own(()=>browsing?.abort());
  return catalog;
}
