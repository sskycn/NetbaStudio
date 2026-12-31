import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';


const exe = process.platform==='win32'?'.exe':'';
const target = resolve(process.env.CARGO_TARGET_DIR||'target','release');
const stage = mkdtempSync(resolve('.kit-'));
const cargo = (...args) => execFileSync('cargo',['build','--release','--locked',...args],{stdio:'inherit'});
const run = (name,args) => execFileSync(name,args,{stdio:'inherit'});
try {
  cargo('--examples','--bin','netba-studio-host');
  copyFileSync(join(target,'netba-studio-host'+exe),join(stage,'netba-studio-host'+exe));
  run(join(target,'examples/sdk'+exe),[join(stage,'ui')]);
  copyFileSync(join(target,'examples/compile'+exe),join(stage,'compile-fixture'+exe));
  const old = stage + '-old';
  if (existsSync('kit')) {
    if(!existsSync(join('kit','compile-fixture'+exe))) throw Error('Refusing to replace a non-Studio kit directory');
    renameSync('kit',old);
  }
  try { renameSync(stage,'kit'); }
  catch(e) { if(existsSync(old)) renameSync(old,'kit'); throw e; }
  rmSync(old,{force:true,recursive:true});
} finally {
  rmSync(stage,{force:true,recursive:true});
}

if(process.argv.includes('--pack')) {
  const version = JSON.parse(readFileSync('package.json')).version;
  const file = 'netba-studio-'+version+'-'+process.platform+'-'+process.arch+'.tar.gz';
  mkdirSync('artifacts',{recursive:true});
  const archive = resolve('artifacts',file);
  execFileSync('tar',['-czf',archive,'-C','kit','netba-studio-host'+exe],{
    env:{...process.env,COPYFILE_DISABLE:'1'},stdio:'inherit'
  });
  const hash=createHash('sha256').update(readFileSync(archive)).digest('hex');
  writeFileSync(archive+'.sha256',hash+'  '+file+'\n');
  console.log('Packed',archive);
}
