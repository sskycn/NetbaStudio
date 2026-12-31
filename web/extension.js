// Only trusted, bundled modules register loaders. No project-supplied code.
export function createRegistry(onError=(error,id)=>console.error(id,error)){
  const modules=new Map(),active=new Map(),listeners=new Map();
  const items={command:new Map(),menu:new Map(),panel:new Map(),service:new Map()};
  const valid=id=>typeof id==='string' && /^[a-z][a-z0-9.-]*$/.test(id);
  function register({id,activate,load}){
    if(!valid(id) || modules.has(id) || (activate && load) || typeof (activate || load)!=='function'){
      throw Error('Invalid or duplicate Studio module: '+id);
    }
    modules.set(id,{activate,load});
  }
  function guarded(id,fn){
    try{
      const result=fn();
      if(result?.then)return result.catch(error=>onError(error,id));
    }catch(error){onError(error,id);}
  }
  function stop(id){
    if(id===undefined){
      for(const key of [...active.keys()].reverse())stop(key);
      return;
    }
    const instance=active.get(id);
    if(!instance)return;
    active.delete(id);
    instance.controller.abort();
    for(const cleanup of [...instance.resources].reverse())guarded(id,cleanup);
    instance.resources.clear();
  }
  function destroy(id){
    if(id===undefined)modules.clear();
    else modules.delete(id);
    stop(id);
  }
  function emit(name,data){
    for(const {owner,handler} of [...listeners.get(name) || []]){
      if(!owner.controller.signal.aborted)guarded(owner.id,()=>handler(data));
    }
  }
  function execute(name,...args){
    const command=items.command.get(name);
    if(!command)throw Error('Unknown Studio command: '+name);
    return command.value(...args);
  }
  const service=name=>items.service.get(name)?.value;
  const list=kind=>[...items[kind]].map(([id,{owner,value}])=>({id,module:owner.id,value}));
  async function start(id){
    if(active.has(id))throw Error('Studio module already active: '+id);
    const module=modules.get(id);
    if(!module)throw Error('Unknown Studio module: '+id);
    const instance={id,controller:new AbortController(),resources:new Set()};
    const {signal}=instance.controller;
    active.set(id,instance);
    function own(cleanup){
      if(typeof cleanup!=='function')throw TypeError('Invalid module cleanup');
      if(signal.aborted){guarded(id,cleanup);return;}
      instance.resources.add(cleanup);
      return ()=>{
        if(instance.resources.delete(cleanup))guarded(id,cleanup);
      };
    }
    function contribute(kind,name,value){
      signal.throwIfAborted();
      const table=items[kind];
      if(!valid(name) || table.has(name) || value==null || (kind==='command' && typeof value!=='function')){
        throw Error('Invalid or duplicate '+kind+': '+name);
      }
      table.set(name,{owner:instance,value});
      return own(()=>table.delete(name));
    }
    function on(name,handler){
      signal.throwIfAborted();
      if(!valid(name) || typeof handler!=='function')throw TypeError('Invalid Studio listener');
      const group=listeners.get(name) || new Set();
      listeners.set(name,group);
      const listener={owner:instance,handler};
      group.add(listener);
      return own(()=>{
        group.delete(listener);
        if(!group.size)listeners.delete(name);
      });
    }
    const context={signal,own,on,service,list,
      execute(...args){signal.throwIfAborted();return execute(...args);},
      emit(name,data){if(!signal.aborted)emit(name,data);},
      command:(name,run)=>contribute('command',name,run),
      menu:(name,entry)=>contribute('menu',name,entry),
      panel:(name,entry)=>contribute('panel',name,entry),
      provide:(name,value)=>contribute('service',name,value)};
    try{
      const activate=module.activate || (await module.load()).activate;
      if(signal.aborted)return;
      const cleanup=await activate(context);
      if(cleanup!=null)own(cleanup);
    }catch(error){
      if(active.get(id)===instance)stop(id);
      throw error;
    }
  }
  return {register,start,stop,destroy,execute,service,list,emit};
}
