import assert from 'node:assert/strict';
import {existsSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import ts from 'typescript';
import {root} from './kit.mjs';

test('Studio modules use the public SDK and keep native dependencies one-way',()=>{
  const manifest=readFileSync(join(root,'Cargo.toml'),'utf8');
  assert.match(manifest,/netba-tools = .*netbacli\.git".*rev = "[a-f0-9]{40}".*editor-api/);
  assert.doesNotMatch(manifest,/netbaui-compiler|path = "\.\./);
  assert.match(manifest,/name = "netba-studio-host"/);
  assert.doesNotMatch(manifest,/name = "netba"/);
  for (const file of ['src/main.rs','src/tools','src/build','src/workspace','src/designer','templates']) {
    assert.ok(!existsSync(join(root,file)),file);
  }
  const layers=['editor','core'];
  const src=join(root,'src');
  for(const path of readdirSync(src,{recursive:true}).filter(p=>p.endsWith('.rs'))) {
    const code=readFileSync(join(src,path),'utf8');
    assert.doesNotMatch(code,/__bridge|run_bridge|compiler\/rust\/src|\.\.\/netbaui\//,path);
    const owner=path.split(/[\\/]/)[0];
    if(!['core','editor'].includes(owner))assert.doesNotMatch(code,/include_(str|bytes)!\("[^"]*web\//,path);
    if(owner==='lib.rs') continue;
    if(owner==='host.rs') {
      assert.match(code,/--netba-session-v1/);
      assert.doesNotMatch(code,/\b(editor|tools|designer)::/);
      continue;
    }
    for(const dependency of layers.slice(layers.indexOf(owner)+1)) {
      assert.doesNotMatch(code,new RegExp('\\b'+dependency+'::'),path+' depends on '+dependency);
    }
  }
});

test('browser ES modules have no import cycles',()=>{
  const dir=join(root,'web');
  const graph=new Map();
  for(const file of readdirSync(dir).filter(name=>name.endsWith('.js'))) {
    const {importedFiles}=ts.preProcessFile(readFileSync(join(dir,file),'utf8'),true,true);
    graph.set(file,importedFiles.map(x=>x.fileName).filter(x=>x.startsWith('./')).map(x=>x.slice(2)));
  }
  const visited=new Set();
  function visit(file,path) {
    if(visited.has(file)||!graph.has(file)) return;
    assert.ok(!path.includes(file),[...path,file].join(' → '));
    for(const dep of graph.get(file)) visit(dep,[...path,file]);
    visited.add(file);
  }
  for(const file of graph.keys()) visit(file,[]);
});
