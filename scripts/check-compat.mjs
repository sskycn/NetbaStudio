// Compare with an archived, pre-migration CLI. Only disposable projects are edited.
import {strict as assert} from 'node:assert';
import {execFileSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {binary,ui} from '../tests/kit.mjs';
import {development,studioHeaders} from '../tests/studio-workspace.mjs';
import {sha} from './runtime.mjs';

assert.ok(process.argv[2],'Pass an archived netbaui-rs executable');
const legacy=resolve(process.argv[2]);
const root=mkdtempSync(join(tmpdir(),'studio-transition-'));
const env={...process.env,PATH:''};
const run=(bin,cwd,...args)=>execFileSync(bin,['--ui-root',ui,...args],{cwd,env,encoding:'utf8'});
const project=join(root,'previous');
const fresh=join(root,'new');
const entry='pages/index.html';
const tree=dir=>Object.fromEntries(readdirSync(dir,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>{
  const path=join(f.parentPath,f.name);
  return [path.slice(dir.length),sha(readFileSync(path))];
}));
const snapshotDist=cwd=>tree(join(cwd,'dist'));
const snapshot=cwd=>[tree(join(cwd,'src')),readFileSync(join(cwd,'.netbaui/studio.json'),'utf8')];
async function session(bin,fn) {
  await development(project,async (url,preview)=>{
    const headers={...await studioHeaders(url),'Content-Type':'application/json'};
    const post=async(path,data={})=>{
      const res=await fetch(url+path,{method:'POST',headers,body:JSON.stringify(data)});
      const json=await res.json();
      assert.equal(res.status,200,JSON.stringify(json).slice(0,150));
      return json;
    };
    await fn(post,preview);
  },{kit:bin,flags:['--ui-root',ui],env});
}

try {
  for (const [bin,cwd] of [[legacy,project],[binary,fresh]]) {
    run(bin,root,'init',cwd,'--template','shell');
    cpSync('docs/openapi-example',cwd,{recursive:true});
    run(bin,cwd,'openapi','--write');
    run(bin,cwd,'openapi','--check');
    run(bin,cwd,'build','--manifest');
  }
  const before=snapshot(project);
  assert.deepEqual(before,snapshot(fresh));
  assert.deepEqual(snapshotDist(project),snapshotDist(fresh));
  let draft,version,history;
  await session(legacy,async post=>{
    const {text,digest}=await post('work/read',{entry});
    draft=text+'\n<!-- Netba Studio compatibility -->\n';
    const saved=await post('work/drafts',{session:'a'.repeat(32),changes:[{entry,text:draft,digest,base:text,time:1}]});
    version=saved.records[0].version;
  });
  await session(binary,async (post,preview)=>{
    assert.deepEqual(snapshot(project),before);
    assert.equal((await post('work/drafts',{version})).text,draft);
    const {revision}=await post('work/tree');
    const {stamp}=await post('work/drafts');
    const {digest}=await post('work/read',{entry});
    const request={revision,draftStamp:stamp,edits:[{entry,digest,text:draft}]};
    const temp=await post('work/preview',request);
    assert.notEqual(temp.url,preview);
    assert.ok((await fetch(temp.url)).ok);
    const {id}=await post('work/plan',request);
    await post('apply',{id});
    assert.equal(readFileSync(join(project,'src',entry),'utf8'),draft);
    assert.ok((await fetch(preview)).ok);
    history=await post('work/history');
    assert.ok(history.length);
  });
  await session(legacy,async post=>{
    assert.equal((await post('work/read',{entry})).text,draft);
    assert.deepEqual(await post('work/history'),history);
    assert.equal((await post('work/drafts',{version})).text,draft);
  });
  run(legacy,project,'openapi','--check');
  run(legacy,project,'build','--manifest');
  run(legacy,project,'check','--deep');
  if(process.argv[3]) {
    const compiler=resolve(process.argv[3]);
    const command=(...args)=>execFileSync(compiler,['--ui-root',ui,...args],
      {cwd:project,env:{...env,NETBASTUDIO_BIN:binary},encoding:'utf8'});
    command('openapi','--check');
    command('upgrade','--check');
    await development(project,async(url,preview)=>{
      await studioHeaders(url);
      assert.ok((await fetch(preview)).ok);
    },{kit:compiler,flags:['--ui-root',ui],env:{...env,NETBASTUDIO_BIN:binary}});
    // Build and verify the edited project without any companion in the environment.
    const standalone={...env};
    delete standalone.NETBASTUDIO_BIN;
    for(const args of [['build','--manifest'],['check','--deep']]) {
      execFileSync(compiler,['--ui-root',ui,...args],{cwd:project,env:standalone});
    }
    console.log('Optional forwarding and independent NetbaUI rebuild passed.');
  }
  console.log('Identical generated files and output. Legacy → Studio → legacy recovery and rebuild passed.');
} finally {rmSync(root,{recursive:true,force:true});}
