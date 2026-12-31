import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

export const sha = data => createHash('sha256').update(data).digest('hex');
export function runtime(dir) {
  const pkg = JSON.parse(readFileSync(join(dir,'package.json')));
  const dist = join(dir,'dist');
  const files = readdirSync(dist,{recursive:true}).map(p=>p.replaceAll('\\','/'))
    .filter(p=>/\.(css|js)$/.test(p)).sort();
  return {exports:sha(JSON.stringify(pkg.exports)),...Object.fromEntries(files.map(p=>[p,sha(readFileSync(join(dist,p)))]))};
}
