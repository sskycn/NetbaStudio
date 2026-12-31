// Compile the shared library from a disposable source tree with no browser
// assets, editor, host or launcher. Reuse only the locked Cargo build cache.
import {execFileSync} from 'node:child_process';
import {cpSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const stage=mkdtempSync(join(tmpdir(),'netba-tools-'));
try {
  for(const name of ['Cargo.toml','Cargo.lock','runtime.json','templates','tests/tools.rs',
    'src/lib.rs','src/report.rs','src/runtime.rs','src/tools','src/workspace','src/designer','src/build']){
    cpSync(join(root,name),join(stage,name),{recursive:true});
  }
  const target=resolve(process.env.CARGO_TARGET_DIR || join(root,'target'));
  execFileSync('cargo',['test','--release','--offline','--locked','--no-default-features',
    '--lib','--test','tools','--target-dir',target],{cwd:stage,stdio:'inherit'});
} finally {
  rmSync(stage,{recursive:true,force:true});
}
