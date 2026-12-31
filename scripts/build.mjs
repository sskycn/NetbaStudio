import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {runtime} from './runtime.mjs';

const exe = process.platform==='win32'?'.exe':'';
const target = resolve(process.env.CARGO_TARGET_DIR||'target','release');
const stage = mkdtempSync(resolve('.kit-'));
const cargo = (...args) => execFileSync('cargo',['build','--release','--locked',...args],{stdio:'inherit'});
const run = (name,args) => execFileSync(name,args,{stdio:'inherit'});
try {
  cargo('--examples');
  run(join(target,'examples/sdk'+exe),[join(stage,'ui')]);
  const lock = runtime(join(stage,'ui'));
  if(process.argv.includes('--update-runtime')) writeFileSync('runtime.json',JSON.stringify(lock,null,2)+'\n');
  assert.deepEqual(lock,JSON.parse(readFileSync('runtime.json')),'SDK runtime differs from runtime.json');
  cargo('--bin','netbastudio');
  const bin = 'netbastudio'+exe;
  copyFileSync(join(target,bin),join(stage,bin));
  const pkg=JSON.parse(readFileSync('package.json'));
  assert.equal(execFileSync(join(stage,bin),['--version'],{encoding:'utf8'}).trim(),pkg.version);
  copyFileSync(join(target,'examples/compile'+exe),join(stage,'compile-fixture'+exe));
  const old = stage + '-old';
  if (existsSync('kit')) {
    if(!existsSync(join('kit',bin))) throw Error('Refusing to replace a non-Studio kit directory');
    renameSync('kit',old);
  }
  try { renameSync(stage,'kit'); }
  catch(e) { if(existsSync(old)) renameSync(old,'kit'); throw e; }
  rmSync(old,{force:true,recursive:true});
} finally {
  rmSync(stage,{force:true,recursive:true});
}
