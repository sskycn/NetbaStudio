import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

export const root=fileURLToPath(new URL('../',import.meta.url));
export const kit=process.env.NETBASTUDIO_KIT||join(root,'kit');
export const ui=join(kit,'ui');
export const exe=process.platform==='win32'?'.exe':'';
export const binary=join(kit,'netbastudio'+exe);
