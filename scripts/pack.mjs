import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {cpSync,copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {sha,runtime} from './runtime.mjs';

const pkg=JSON.parse(readFileSync('package.json'));
const name='NetbaStudio-'+pkg.version+'-'+process.platform+'-'+process.arch;
const exe=process.platform==='win32'?'netbastudio.exe':'netbastudio';
const work=mkdtempSync(join(tmpdir(),'studio-pack-'));
const dest=join(work,name);
const archive=resolve('artifacts',name+'.tar.gz');
const env={...process.env,PATH:''};
const tar=args=>execFileSync('tar',args,{cwd:work,env:{...process.env,COPYFILE_DISABLE:'1'}});
try {
  mkdirSync('artifacts',{recursive:true});
  mkdirSync(dest);
  copyFileSync(join('kit',exe),join(dest,exe));
  const lock=JSON.parse(readFileSync('runtime.json'));
  assert.deepEqual(runtime('kit/ui'),lock);
  for(const file of ['package.json',...Object.keys(lock).filter(p=>p!=='exports').map(p=>'dist/'+p)]) {
    cpSync(join('kit/ui',file),join(dest,'ui',file));
  }
  const metadata={name:'Netba Studio',version:pkg.version,platform:process.platform,arch:process.arch,
    sdk:readFileSync('Cargo.toml','utf8').match(/rev = "([a-f0-9]{40})"/)[1],
    ui:JSON.parse(readFileSync(join(dest,'ui/package.json'))).version,
    binary:sha(readFileSync(join(dest,exe))),runtime:lock};
  writeFileSync(join(dest,'manifest.json'),JSON.stringify(metadata,null,2)+'\n');
  tar(['-czf',archive,name]);
  const unpack=join(work,'verify');
  mkdirSync(unpack);
  tar(['-xzf',archive,'-C',unpack]);
  const cli=join(unpack,name,exe);
  const run=(cwd,...args)=>execFileSync(cli,args,{cwd,env,encoding:'utf8'});
  assert.equal(run(unpack,'--version').trim(),pkg.version);
  for(const [template,count] of [['minimal',1],['shell',1],['admin',9],['workshop',3]]) {
    run(unpack,'init',template,'--template',template);
    const dir=join(unpack,template);
    assert.equal(JSON.parse(run(dir,'build','--json')).manifest.pages.length,count);
    run(dir,'check','--deep');
  }
  const app=join(unpack,'shell');
  cpSync('docs/openapi-example',app,{recursive:true});
  run(app,'openapi','--write');
  run(app,'openapi','--check');
  run(app,'upgrade','--check');
  run(app,'publish');
  writeFileSync(archive+'.sha256',sha(readFileSync(archive))+'  '+name+'.tar.gz\n');
  console.log(archive);
} finally { rmSync(work,{recursive:true,force:true}); }
