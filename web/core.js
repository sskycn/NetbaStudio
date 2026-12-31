import {createRegistry} from './extension.js';

export const modules=createRegistry();
modules.register({id:'designer',load:()=>import('./workbench.js')});
modules.register({id:'tools',load:()=>import('./studio.js')});
window.addEventListener('pagehide',event=>{
  if(!event.persisted)modules.destroy();
});
try{
  await modules.start(document.querySelector('script[data-module]').dataset.module);
}catch(error){
  const status=document.getElementById('status');
  status.hidden=false;
  status.textContent='启动失败，请重新打开项目 · '+error.message;
  status.setAttribute('role','alert');
}
