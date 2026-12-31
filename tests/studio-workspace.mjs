import { expect } from '@playwright/test';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { binary } from './kit.mjs';

// API-only tests must not start the editor and its background example import.
export async function studioHeaders(studio) {
  const response = await fetch(studio);
  if (!response.ok) throw new Error('Studio unavailable: '+response.status);
  const html = await response.text();
  const token = html.match(/name="studio-token" content="([a-f0-9]+)"/)?.[1];
  if (!token) throw new Error('Missing Studio session');
  return {Origin:new URL(studio).origin,'X-Netba-Studio':token};
}

export async function workspace(run,template = 'shell',env = {},flags = []) {
  const dir = mkdtempSync(join(tmpdir(),'netbaui-studio-'));
  const cwd = join(dir,'workspace');
  try {
    execFileSync(binary,['init','workspace','--template',template],{ cwd:dir });
    await development(cwd,run,{env,flags});
  } finally {
    rmSync(dir,{recursive:true,force:true,maxRetries:5});
  }
}

// On Windows the launcher exits before the editor has drained its requests.
// Wait for the inherited output pipes to close before removing the workspace.
export async function stopHost(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child,'close');
  child.kill('SIGTERM');
  await closed;
}

export async function development(cwd,run,{env={},flags=[],base='/console/',kit}={}) {
  const available = createServer();
  available.listen(0,'127.0.0.1');
  await once(available,'listening');
  const port = available.address().port;
  await new Promise(resolve => available.close(resolve));
  let dev;
  try {
    dev = spawn(kit || binary,[...(kit && kit!==binary ? [] : ['studio']),'dev','--port',String(port),'--base',base,...flags],{ cwd, env:{...process.env,...env} });
    let log = '';
    dev.stdout.on('data',chunk => { log += chunk; });
    dev.stderr.on('data',chunk => { log += chunk; });
    const address = () => log.match(/Netba(?:UI)? Studio: (http:\/\/127\.0\.0\.1:\d+\/)/)?.[1];
    await expect.poll(() => address() || log).toMatch(/^http:\/\//);
    await run(address(),'http://127.0.0.1:' + port + base,cwd);
  } finally {
    await stopHost(dev);
  }
}
