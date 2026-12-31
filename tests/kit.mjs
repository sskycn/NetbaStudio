import {fileURLToPath} from 'node:url';
import {delimiter,join,resolve} from 'node:path';
import {existsSync} from 'node:fs';

export const root=fileURLToPath(new URL('../',import.meta.url));
export const kit=join(root,'kit');
export const ui=join(kit,'ui');
export const exe=process.platform==='win32'?'.exe':'';
process.env.NETBA_STUDIO_BIN ||= join(kit,'netba-studio-host'+exe);
const name='netba'+exe;
export const binary=process.env.NETBA_BIN ? resolve(process.env.NETBA_BIN) :
  (process.env.PATH || '').split(delimiter).filter(Boolean).map(dir=>resolve(dir,name)).find(existsSync);
if (!binary) throw Error('Install Netba CLI on PATH or set NETBA_BIN');
