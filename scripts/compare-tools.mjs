// Compare real binaries using separate, disposable projects and empty PATH.
import {mkdtempSync,readdirSync,readFileSync,cpSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {binary,root} from '../tests/kit.mjs';

assert.ok(process.argv[2],'Pass the executable from a matching archived Netba Studio kit');
const old=resolve(process.argv[2]),current=resolve(process.argv[3] || binary);
assert.notEqual(old,current,'Choose distinct builds');
const docs=join(root,'docs/openapi-example');
const temp=mkdtempSync(join(tmpdir(),'netba-command-comparison-'));
const index=dir=>Object.fromEntries(readdirSync(dir,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>{
  const file=join(f.parentPath,f.name);
  return [file.slice(dir.length),createHash('sha256').update(readFileSync(file)).digest('hex')];
}));
let pairs=0;
const run=(cli,cwd,argv,code=0)=>{
 const {stdout,stderr,status}=spawnSync(cli,cli===current ? ['studio',...argv] : argv,{cwd,env:{...process.env,PATH:''},encoding:'utf8',timeout:60000,maxBuffer:16*1024*1024});
 assert.equal(status,code,argv+' '+stderr+' '+stdout.slice(0,250));
 const norm=s=>s.replaceAll('netba studio','netbastudio').replaceAll(cwd,'CWD').replaceAll(cli,'BIN');
 return {stdout:argv.includes('--json')?JSON.parse(norm(stdout)):norm(stdout),stderr:norm(stderr)};
}
try {
  for(const template of ['minimal','shell','admin','workshop']){
   const a=mkdtempSync(temp+'/old.'),b=mkdtempSync(temp+'/new.');
   const same=(args,code)=>{
     const x=run(old,a,args,code), y=run(current,b,args,code);
     assert.deepEqual(y,x,template+' '+args.join(' '));
     pairs++;
   };
   same(['init','.','--template',template]);
   assert.deepEqual(index(join(a,'src')),index(join(b,'src')));
   for(const args of [['build','--strict','--no-minify','--manifest'],['build'],['build','--json'],['check','--deep','--json'],['test','--json'],['upgrade','--check','--json'],['publish','--json']]){
     same(args);
   }
   assert.deepEqual(index(join(a,'dist')),index(join(b,'dist')));
   if(template==='shell'){
     for(const path of [a,b])cpSync(docs,path,{recursive:true});
     same(['check','--json']);
     same(['--help']);same(['--version']);same(['openapi','--help']);
     same(['openapi','--check','--json'],2);
     same(['openapi','--write','--json']);
     same(['openapi','--check','--json']);
     same(['build','--json']);
     same(['upgrade','--check','--json']);
     same(['build','--bad','--json'],1);
     same(['openapi','--bad','--json'],1);
     assert.deepEqual(index(join(a,'src')),index(join(b,'src')));
     assert.deepEqual(index(join(a,'dist')),index(join(b,'dist')));
   }
   console.log(template, 'source and distribution match');
  }
  console.log(pairs,'command pairs including JSON, stdout, stderr and exit codes matched');
} finally {
  rmSync(temp,{recursive:true,force:true});
}
