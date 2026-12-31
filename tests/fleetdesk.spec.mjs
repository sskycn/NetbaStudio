import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {binary,root} from './kit.mjs';
import {development} from './studio-workspace.mjs';
test.use({javaScriptEnabled:true});
const source=join(root,'examples/applications/fleetdesk');

test('Fleetdesk development shares saved OpenAPI pages with Studio and reloads source edits',async ({page},info)=>{
  const cwd=mkdtempSync(join(tmpdir(),'fleetdesk-dev-'));
  const env={...process.env,PATH:''};
  try {
    cpSync(source,cwd,{recursive:true});
    const cli=(...argv)=>execFileSync(binary,argv,{cwd,env,encoding:'utf8'});
    const plan=JSON.parse(cli('openapi','--json'));
    cli('openapi','--write','--expect',plan.planHash);
    const file=join(cwd,'src/pages/index.html');
    const html=readFileSync(file,'utf8');
    await development(cwd,async (studio,app)=>{
      await page.goto(studio);
      const saved=page.locator('#saved');
      await expect(saved.locator('option')).toHaveCount(3);
      await saved.selectOption('orders');
      await expect(page.locator('#preview')).toContainText('新建工单');
      await page.screenshot({path:info.outputPath('studio.png')});
      await page.locator('#review').click();
      await expect(page.locator('#summary')).toContainText('没有文件变更');
      await page.keyboard.press('Escape');
      // Change a component parameter and a heading through Studio. Compare
      // every other byte, including the layout, slots and application script.
      await page.locator('#browse-pages').click();
      await page.locator('#catalog-results li').filter({hasText:'src/pages/index.html'}).getByText('编辑源码').click();
      const items=page.locator('#source-blocks button');
      const editor=page.locator('#source-editor');
      await items.filter({hasText:'设备总数'}).click();
      await expect(editor.getByLabel('参数 unit')).toHaveValue('台');
      await expect(editor.getByLabel('参数 id')).toHaveCount(0);
      await expect(editor.getByLabel('参数 src')).toHaveCount(0);
      await editor.getByLabel('参数 label').fill('设备合计');
      await expect(items.filter({hasText:'设备合计'})).toHaveCount(1);
      await items.filter({hasText:'分区运行率'}).click();
      await page.locator('#source-editor').getByLabel('元素文本').fill('分区运行概览');
      await page.locator('#source-review').click();
      await page.locator('#apply').click();
      await expect(page.locator('#source-editor')).not.toBeVisible();
      const changed=html.replace('分区运行率','分区运行概览').replace('label="设备总数"','label="设备合计"');
      expect(readFileSync(file,'utf8')).toBe(changed);
      const subscribed=page.waitForRequest(app+'_netbaui/revision');
      await page.goto(app);
      await expect(page.locator('#count')).toHaveText('18');
      expect((await subscribed).headers()['x-netbaui-revision']).toBeTruthy();
      await expect(page.getByRole('heading',{name:'设备合计'})).toBeVisible();
      await expect(page.getByRole('heading',{name:'分区运行概览'})).toBeVisible();
      writeFileSync(file,changed.replace('分区运行概览','分区运行情况'));
      await expect(page.getByRole('heading',{name:'分区运行情况'})).toBeVisible();
    },{base:'/ops/',env,flags:['--reload']});
    cli('openapi','--check');
    expect(readFileSync(file,'utf8')).toContain('分区运行情况');
  } finally {
    rmSync(cwd,{recursive:true,force:true});
  }
});
