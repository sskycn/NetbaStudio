import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync,execFileSync} from 'node:child_process';
import {cpSync,mkdtempSync,rmSync,existsSync,readFileSync,writeFileSync,mkdirSync,appendFileSync} from 'node:fs';
import {createRegistry} from '../web/extension.js';
import {binary,kit} from './kit.mjs';
import {development} from './studio-workspace.mjs';

test('bundled modules have an isolated lifetime, even when closed during activation',async()=>{
  const registry=createRegistry();
  const events=[];
  const mod={id:'editor',activate({signal}){
    signal.addEventListener('abort',()=>events.push('stop'));
    return ()=>events.push('release');
  }};
  assert.throws(()=>registry.register({activate:mod.activate}));
  registry.register(mod);
  assert.throws(()=>registry.register(mod));
  await assert.rejects(registry.start('missing'));
  const start=registry.start('editor');
  await assert.rejects(registry.start('editor'));
  registry.stop();
  await start;
  registry.stop();
  registry.register({id:'broken',activate(){throw Error('broken');}});
  await assert.rejects(registry.start('broken'));
  await registry.start('editor');
  registry.stop();
  assert.deepEqual(events,['stop','release','stop','release']);
});

test('reject a mismatched distribution before creating a project',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'studio-kit-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  cpSync(kit,cwd,{recursive:true});
  const pkg=join(cwd,'ui/package.json');
  const original=readFileSync(pkg);
  const reject=()=>{
    const run=spawnSync(binary,['ui','init','demo','--ui-root',join(cwd,'ui')],{cwd,encoding:'utf8'});
    assert.equal(run.status,1);
    assert.match(run.stderr,/--ui-root/);
    assert.ok(!existsSync(join(cwd,'demo')));
  };
  writeFileSync(pkg,'{"version":"0.0.0"}');
  reject();
  writeFileSync(pkg,original);
  appendFileSync(join(cwd,'ui/dist/data/query.js'),' ');
  reject();
});

// Ported from the original Rust CLI's project tests.
test('custom project roots, editor isolation and stale reviews',async t=>{
  const cwd=mkdtempSync(join(tmpdir(),'studio-roots-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  mkdirSync(join(cwd,'web/views'),{recursive:true});
  const f={put:(p,v)=>writeFileSync(join(cwd,p),v),path:p=>join(cwd,p),read:p=>readFileSync(join(cwd,p),'utf8')};
  f.put('netbaui.config.json',JSON.stringify({src:'web',pages:'views',layouts:'parts',assets:'styles'}));
  const original = '<!doctype html><html><head><title>Home</title></head><body>Home</body></html>';
  f.put('web/views/index.html',original);
  await development(cwd,async(editor,app)=>{
  assert.match(editor,/^http:\/\/127\.0\.0\.1:\d+\/$/);
  const html = await (await fetch(editor)).text();
  const session = html.match(/name="studio-token" content="([a-f0-9]+)"/)[1];
  const headers = {'Content-Type':'application/json','X-Netba-Studio':session,Origin:new URL(editor).origin};
  const call = async (path,body={},expected=200,options=headers)=>{
    const result = await fetch(editor+path,{method:'POST',headers:options,body:JSON.stringify(body)});
    const text = await result.text();
    assert.equal(result.status,expected,text.slice(0,200));
    return expected===403 ? text : JSON.parse(text);
  };
  assert.equal((await fetch(app+'apply',{method:'POST'})).status,405);
  await call('plan',{},403,{...headers,Origin:new URL(app).origin});
  await call('plan',{},403,{...headers,'X-Netba-Studio':''});
  await call('document',{},403,{...headers,Origin:new URL(app).origin});
  await call('document',{},403,{...headers,'X-Netba-Studio':''});
  await call('document',{url:'file:///spec.yaml'},422);
  assert.equal((await call('document',{url:editor+'example.json'})).format,'JSON');
  const {revision} = await call('state');
  const theme = {mode:'light',density:'normal',font:'serif',radius:8,padding:24,sidebar:224,size:14,colors:{primary:['#2563eb','#92bbff']}};
  const draft = { revision, theme, menu:false, attach:true };
  const first = await call('plan',draft);
  const path = 'web/styles/generated/theme.css';
  assert(first.changes.some(c=>c.file===path));
  assert(!existsSync(f.path('.netbaui/studio.json')));
  assert(!existsSync(f.path(path)));
  f.put('web/views/index.html',original+'\n');
  await call('apply',{id:first.id},409);
  assert(!existsSync(f.path(path)));
  assert.equal(f.read('web/views/index.html'),original+'\n');
  await call('plan',{...draft,theme:{...theme,colors:{unknown:['#000000','#ffffff']}}},409);
  const second = await call('plan',draft);
  await call('apply',{id:second.id});
  await call('apply',{id:second.id},409);
  assert.match(f.read(path),/--nb-color-primary/);
  assert.match(f.read('web/views/index.html'),/\.\.\/styles\/generated\/theme\.css/);
  assert.ok(existsSync(f.path('.netbaui/studio.json')));
  });
  const report=execFileSync(binary,['build','--manifest','--json'],{cwd,encoding:'utf8'});
  assert.doesNotMatch(report,/studio-token|workbench.js|example\.json|SESSION_TOKEN/i);
});
