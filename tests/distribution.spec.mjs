import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {binary,root} from './kit.mjs';

test.use({javaScriptEnabled:true});

test('a generated project runs from static output alone after Studio exits',async({page})=>{
  const cwd=mkdtempSync(join(tmpdir(),'studio-export-'));
  const files=new Map();
  try {
    const run=(...flags)=>execFileSync(binary,flags,{cwd,env:{...process.env,PATH:''}});
    run('init','.','--template','shell');
    cpSync(join(root,'docs/openapi-example'),cwd,{recursive:true});
    run('openapi','--write');
    run('build');
    const dist=join(cwd,'dist');
    for(const name of readdirSync(dist,{recursive:true})) {
      if(/\.(html|js|css)$/.test(name)) files.set('/'+name.replaceAll('\\','/'),readFileSync(join(dist,name)));
    }
  } finally {
    rmSync(cwd,{recursive:true,force:true});
  }

  // Only serve the saved browser assets and a sample business response.
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const {origin,pathname}=new URL(route.request().url());
    if(origin==='https://app.test') {
      if(pathname==='/api/projects') {
        return route.fulfill({json:{items:[{id:1,name:'Independent project'}],total:1}});
      }
      const name=pathname.endsWith('/')?pathname+'index.html':pathname;
      if(files.has(name)) {
        const contentType=name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript';
        return route.fulfill({body:files.get(name),contentType});
      }
    }
    errors.push(route.request().url());
    await route.abort();
  });
  await page.goto('https://app.test/projects/');
  await expect(page.locator('tbody')).toContainText('Independent project');
  expect(errors).toEqual([]);
});
