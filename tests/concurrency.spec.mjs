import {test,expect} from '@playwright/test';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {workspace} from './studio-workspace.mjs';

test.use({javaScriptEnabled:true});
async function bench(page,studio){
  await page.goto(studio+'workbench');
  await expect(page.locator('#tabs .current')).toContainText('index.html');
  await page.locator('[data-pane=files]').click();
}
const file=(page,name)=>page.locator('#items [title="pages/'+name+'.html"]');
const failure={status:409,json:{error:'test sync error'}};

test('fitting an auto-height designer panel does not re-enter resize delivery',async({page})=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await workspace(async studio=>{
    await bench(page,studio);
    const stage=page.locator('#stage');
    for(const width of [380,510,420]){
      await stage.evaluate((element,width)=>{
        Object.assign(element.style,{flex:'none',alignSelf:'start',width:width+'px',height:'auto',padding:'20px'});
      },width);
      await expect.poll(()=>stage.evaluate(el=>
        Math.abs(el.clientWidth-40-el.querySelector('#surface').getBoundingClientRect().width)
      )).toBeLessThan(1);
    }
    expect(errors).toEqual([]);
  },'minimal');
});

test('last file wins and repeated clicks share a read',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    for(const id of ['first','second'])writeFileSync(join(cwd,'src/pages/'+id+'.html'),'<p>'+id+'</p>');
    await bench(page,studio);
    const gate=Promise.withResolvers();
    let count=0;
    await page.route('**/work/read',async route=>{
      if(route.request().postDataJSON().entry==='pages/first.html'){
        count++;
        await gate.promise;
      }
      await route.continue();
    });
    await file(page,'first').click();
    await expect.poll(()=>count).toBe(1);
    await file(page,'first').click();
    await file(page,'second').click();
    await expect(page.locator('#tabs .current')).toContainText('second.html');
    const end=page.waitForResponse(r=>r.url().endsWith('/work/read') && r.request().postDataJSON().entry==='pages/first.html');
    gate.resolve();
    await (await end).finished();
    await page.locator('#refresh').click();
    await expect(page.locator('#tabs .current')).toContainText('second.html');
    expect(count).toBe(1);
  },'minimal');
});

test('a tree update between pointer down and up keeps the pressed page clickable',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    writeFileSync(join(cwd,'src/pages/next.html'),'<main>Here</main>');
    await bench(page,studio);
    await page.locator('[data-pane=pages]').click();
    const next=file(page,'next');
    await next.hover();
    await page.mouse.down();
    try{
      writeFileSync(join(cwd,'src/pages/zzz.html'),'<p>new</p>');
      await page.locator('#refresh').evaluate(button=>button.click());
      await expect(file(page,'zzz')).toBeVisible();
    }finally{
      await page.mouse.up();
    }
    await expect(page.locator('#tabs .current')).toContainText('next.html');
  },'minimal');
});

test('concurrent refresh preserves a trailing redraw and rejects mixed revisions',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    await bench(page,studio);
    const gate=Promise.withResolvers(),held=Promise.withResolvers();
    let requests=0;
    await page.route('**/work/tree',async route=>{
      if(++requests===1){
        const response=await route.fetch();
        held.resolve();
        await gate.promise;
        return route.fulfill({response});
      }
      if(requests===2){
        const response=await route.fetch();
        return route.fulfill({json:{...await response.json(),revision:'obsolete',files:[]}});
      }
      return route.continue();
    });
    await page.locator('#refresh').click();
    await held.promise;
    writeFileSync(join(cwd,'src/pages/late.html'),'<p>late</p>');
    await page.locator('#refresh').click({clickCount:3});
    gate.resolve();
    await expect(file(page,'late')).toBeVisible();
    await expect(page.locator('#conflict')).toBeHidden();
    expect(requests).toBe(3);
  },'minimal');
});

test('confirmed save survives a failed state refresh without another write',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    await bench(page,studio);
    await page.locator('[data-mode=code]').click();
    const code=page.locator('#code');
    const text=(await code.inputValue())+'<!-- saved -->';
    await code.fill(text);
    let writes=0;
    await page.route('**/apply',r=>{writes++;return r.continue();});
    await page.route('**/state',r=>r.fulfill(failure));
    await page.locator('#save').click();
    await page.locator('#actions .primary').click();
    await expect(page.locator('#dirty')).toHaveText('已保存');
    await expect(page.locator('#log')).toContainText(/已写入.*同步失败/);
    expect(readFileSync(join(cwd,'src/pages/index.html'),'utf8')).toBe(text);
    await page.unroute('**/state');
    await page.locator('#refresh').click();
    await expect(page.locator('#save')).toBeDisabled();
    expect(writes).toBe(1);
  },'minimal');
});

test('a rejected write keeps the draft and an in-flight success only advances its base',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    await bench(page,studio);
    await page.locator('[data-mode=code]').click();
    const code=page.locator('#code'),path=join(cwd,'src/pages/index.html');
    const before=readFileSync(path,'utf8');
    const reviewed=before+'<!-- reviewed -->';
    const later=reviewed+'<!-- still editing -->';
    const submit=async()=>{
      await page.locator('#save').click();
      await page.locator('#actions .primary').click();
    };
    await code.fill(reviewed);
    await page.route('**/apply',r=>r.fulfill(failure),{times:1});
    await submit();
    await expect(page.locator('#log')).toContainText('写入失败');
    await expect(code).toHaveValue(reviewed);
    expect(readFileSync(path,'utf8')).toBe(before);
    const gate=Promise.withResolvers(),held=Promise.withResolvers();
    await page.route('**/apply',async r=>{
      const response=await r.fetch();
      held.resolve();
      await gate.promise;
      await r.fulfill({response});
    },{times:1});
    await submit();
    await held.promise;
    await code.fill(later);
    await expect(page.locator('#save')).toBeDisabled();
    gate.resolve();
    await expect(page.locator('#save')).toBeEnabled();
    expect(readFileSync(path,'utf8')).toBe(reviewed);
    await expect(code).toHaveValue(later);
    await submit();
    await expect(page.locator('#dirty')).toHaveText('已保存');
    expect(readFileSync(path,'utf8')).toBe(later);
  },'minimal');
});

test('an ambiguous response after publication is never replayed and the edit is recoverable',async({page,context})=>{
  await workspace(async(studio,app,cwd)=>{
    await bench(page,studio);
    const path=join(cwd,'src/pages/index.html');
    const source=readFileSync(path,'utf8')+'<!-- local -->';
    let count=0;
    await page.route('**/apply',async r=>{
      count++;
      await r.fetch();
      writeFileSync(path,source+'<!-- peer -->');
      await r.abort();
    });
    await page.locator('[data-mode=code]').click();
    await page.locator('#code').fill(source);
    await page.locator('#save').click();
    await page.locator('#actions .primary').click();
    await expect(page.locator('#log')).toContainText('写入结果未知');
    await expect(page.locator('#conflict')).toBeVisible();
    const other=await context.newPage();
    await other.goto(studio+'workbench');
    await expect(other.locator('#code')).toHaveValue(source);
    await expect(other.locator('#conflict')).toBeVisible();
    await other.close();
    expect(count).toBe(1);
    expect(readFileSync(path,'utf8')).toBe(source+'<!-- peer -->');
  },'minimal');
});

test('project tools retry only state synchronization after a confirmed apply',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    await page.goto(studio);
    await expect(page.locator('#preview')).toContainText('林沐');
    await page.locator('#theme-tab').click();
    await page.getByLabel('紫色预设').click();
    await page.locator('#review').click();
    await expect(page.locator('#apply')).toBeEnabled();
    let writes=0;
    await page.route('**/apply',r=>{writes++;return r.continue();});
    await page.route('**/state',r=>r.fulfill(failure),{times:1});
    await page.locator('#apply').click();
    await expect(page.locator('#summary')).toContainText(/已写入.*同步失败/);
    const metadata=join(cwd,'.netbaui/studio.json');
    const committed=readFileSync(metadata,'utf8');
    await page.getByRole('button',{name:'重试同步'}).click();
    await expect(page.locator('#diff')).toBeHidden();
    await expect(page.locator('#status')).toContainText('构建成功');
    expect(writes).toBe(1);
    expect(readFileSync(metadata,'utf8')).toBe(committed);
  });
});

test('failed temporary preview retires old links and does not change the draft',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    await bench(page,studio);
    const path=join(cwd,'src/pages/index.html');
    const source=readFileSync(path,'utf8');
    await page.locator('[data-mode=code]').click();
    await page.locator('#code').fill(source+'<!-- preview -->');
    await page.locator('[data-mode=preview]').click();
    await expect(page.locator('#inspect a')).toBeVisible();
    await page.route('**/work/preview',r=>r.fulfill(failure),{times:1});
    await page.locator('#refresh').click();
    await expect(page.locator('#runtime')).toContainText('test sync error');
    await expect(page.locator('#crumbs')).toContainText('预览失败');
    await expect(page.locator('#inspect a')).toHaveCount(0);
    await page.locator('[data-mode=code]').click();
    await expect(page.locator('#code')).toHaveValue(source+'<!-- preview -->');
    expect(readFileSync(path,'utf8')).toBe(source);
  },'minimal');
});

test('a read rejected after a completed tree refresh retries once with the fresh file',async({page})=>{
  await workspace(async (studio,app,cwd)=>{
    const path=join(cwd,'src/pages/delayed.html');
    writeFileSync(path,'<p>old</p>');
    await bench(page,studio);
    const gate=Promise.withResolvers(),held=Promise.withResolvers();
    let reads=0;
    await page.route('**/work/read',async route=>{
      if(route.request().postDataJSON().entry==='pages/delayed.html' && ++reads===1){
        held.resolve();
        await gate.promise;
        return route.fulfill(failure);
      }
      return route.continue();
    });
    await file(page,'delayed').click();
    await held.promise;
    writeFileSync(path,'<p>fresh</p>');
    writeFileSync(join(cwd,'src/pages/marker.html'),'<p>marker</p>');
    await page.locator('#refresh').click();
    await expect(file(page,'marker')).toBeVisible();
    gate.resolve();
    await expect(page.locator('#tabs .current')).toContainText('delayed.html');
    await expect(page.locator('#code')).toHaveValue('<p>fresh</p>');
    expect(reads).toBe(2);
    await expect(page.locator('#log')).not.toContainText('test sync error');
  },'minimal');
});

test('reload cannot discard a draft if disk changes while the comparison is open',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    const path=join(cwd,'src/pages/index.html');
    await bench(page,studio);
    await page.locator('[data-mode=code]').click();
    const ours=readFileSync(path,'utf8')+'<!-- local -->';
    await page.locator('#code').fill(ours);
    writeFileSync(path,'<p>first</p>');
    await page.locator('#refresh').click();
    await page.locator('#conflict button').click();
    const reload=page.getByRole('button',{name:'放弃草稿并重新载入'});
    await expect(reload).toBeVisible();
    writeFileSync(path,'<p>second</p>');
    await reload.click();
    await expect(page.locator('#log')).toContainText('再次变化');
    await expect(page.locator('#code')).toHaveValue(ours);
    await expect(page.locator('#conflict')).toBeVisible();
    expect(readFileSync(path,'utf8')).toBe('<p>second</p>');
  },'minimal');
});

test('an incomplete success receipt cannot clear edits or repeat the save',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    const path=join(cwd,'src/pages/index.html');
    await bench(page,studio);
    await page.locator('[data-mode=code]').click();
    const ours=readFileSync(path,'utf8')+'<!-- local -->';
    await page.locator('#code').fill(ours);
    let count=0;
    await page.route('**/apply',async route=>{
      count++;
      await route.fetch();
      await route.fulfill({json:{}});
    });
    await page.locator('#save').click();
    await page.locator('#actions .primary').click();
    await expect(page.locator('#log')).toContainText('写入结果未知');
    await expect(page.locator('#conflict')).toBeVisible();
    await expect(page.locator('#code')).toHaveValue(ours);
    expect(readFileSync(path,'utf8')).toBe(ours);
    expect(count).toBe(1);
  },'minimal');
});

test('a companion module can use the live designer and survive its awaited restart',async({page})=>{
  await workspace(async studio=>{
    await bench(page,studio);
    await page.locator('[data-mode=code]').click();
    const code=page.locator('#code');
    const edited=(await code.inputValue())+'<!-- keep through stop -->';
    await code.fill(edited);
    const result=await page.evaluate(async()=>{
      const {modules}=await import('./core.js');
      const events=[];
      modules.register({id:'companion',activate(ctx){
        ctx.command('companion.open',()=>ctx.service('designer.workspace')?.active());
        ctx.on('workspace.published',event=>events.push(event.entries));
        ctx.panel('companion.panel',{title:'Test'});
      }});
      await modules.start('companion');
      const before=modules.execute('companion.open');
      const stopping=modules.stop('designer');
      const absent=modules.execute('companion.open')==null;
      await Promise.all([stopping,modules.start('designer')]);
      const after=modules.execute('companion.open');
      const panels=modules.list('panel').map(p=>p.id).sort();
      await modules.destroy('companion');
      return {before,absent,after,panels,remaining:modules.list('panel').map(p=>p.id),events};
    });
    expect(result).toEqual({before:'pages/index.html',absent:true,after:'pages/index.html',
      panels:['companion.panel','designer.canvas'],remaining:['designer.canvas'],events:[]});
    await expect(code).toHaveValue(edited);
    await expect(page.locator('#tabs .tab')).toHaveCount(1);
    await expect(page.locator('.projection')).toHaveCount(1);
    await expect(page.locator('#save')).toBeEnabled();
  },'minimal');
});

test('stopping a designer cancels a held draft query and drains the queued edit',async({page})=>{
  await workspace(async studio=>{
    await bench(page,studio);
    await page.locator('[data-mode=code]').click();
    const result=await page.evaluate(async()=>{
      const {modules}=await import('./core.js');
      const original=window.fetch,held=Promise.withResolvers(),resume=Promise.withResolvers();
      const writes=[];
      window.fetch=async(url,options)=>{
        if(url==='/work/drafts'){
          if(options.body==='{}'){
            held.resolve(options.signal);
            await resume.promise;
          }else if(JSON.parse(options.body).changes)writes.push(JSON.parse(options.body).changes[0].text);
        }
        return original(url,options);
      };
      try{
        const refreshing=modules.service('designer.workspace').refresh(true);
        const signal=await held.promise;
        const code=document.getElementById('code');
        code.value+='<!-- queued edit -->';
        code.dispatchEvent(new Event('input'));
        const stopping=modules.stop('designer');
        const cancelled=signal?.aborted===true;
        resume.resolve();
        await Promise.all([refreshing,stopping]);
        return {cancelled,flushed:writes.length===1 && writes[0]===code.value};
      }finally{
        window.fetch=original;
      }
    });
    expect(result).toEqual({cancelled:true,flushed:true});
  },'minimal');
});
