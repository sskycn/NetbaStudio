import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {inventorySources} from '../../web/inventory.js';

export function inventory(cwd){
  const path=entry=>join(cwd,'src',entry);
  for(const [entry,text] of Object.entries(inventorySources(name=>existsSync(path(name))))){
    mkdirSync(dirname(path(entry)),{recursive:true});
    writeFileSync(path(entry),text);
  }
}
