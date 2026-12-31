import {createRegistry} from './extension.js';

const modules = createRegistry();
modules.register({id:'designer', activate:async () => (await import('./workbench.js')).initialized});
modules.register({id:'tools', activate:async () => (await import('./studio.js')).initialized});
window.addEventListener('pagehide', event => {
  if (!event.persisted) modules.stop();
});
await modules.start(document.querySelector('script[data-module]').dataset.module);
