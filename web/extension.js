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
  // An id stays reserved until activation, async cleanup and any outstanding
  // command/event handlers from its previous generation have settled.
  const stopping=new Map();
  function report(error,id){
    try{onError(error,id);}catch(failure){console.error(id,failure);}
  }
  function guarded(id,fn){
    try{
      const result=fn();
      if(result?.then)return Promise.resolve(result).catch(error=>report(error,id));
    }catch(error){report(error,id);}
  }
  function track(owner,result){
    if(result?.then){
      const job=Promise.resolve(result);
      owner.jobs.add(job);
      const done=()=>owner.jobs.delete(job);
      job.then(done,done);
    }
    return result;
  }
  function stop(id){
    if(id===undefined){
      const ids=new Set([...stopping.keys(),...active.keys()]);
      return Promise.all([...ids].reverse().map(stop)).then(()=>{});
    }
    const owner=active.get(id);
    if(!owner)return stopping.get(id) || Promise.resolve();
    const finished=Promise.withResolvers();
    stopping.set(id,finished.promise);
    active.delete(id);
    owner.controller.abort();
    // Contributions disappear synchronously even when cleanup is slow.
    for(const remove of owner.withdraw)remove();
    owner.withdraw.clear();
    async function release(){
      if(owner.starting)await owner.ready.promise;
      for(const cleanup of [...owner.resources].reverse()){
        owner.resources.delete(cleanup);
        const done=guarded(id,cleanup);
        if(done)await done;
      }
      while(owner.jobs.size)await Promise.allSettled([...owner.jobs]);
      if(stopping.get(id)===finished.promise)stopping.delete(id);
    }
    release().then(finished.resolve,finished.reject);
    return finished.promise;
  }
  function destroy(id){
    if(id===undefined)modules.clear();
    else modules.delete(id);
    return stop(id);
  }
  function emit(name,data){
    const pending=[];
    for(const listener of [...listeners.get(name) || []]){
      const {owner,handler}=listener;
      if(owner.controller.signal.aborted || !listeners.get(name)?.has(listener))continue;
      const job=track(owner,guarded(owner.id,()=>handler(data)));
      if(job)pending.push(job);
    }
    return Promise.all(pending).then(()=>{});
  }
  function execute(name,...args){
    const command=items.command.get(name);
    if(!command)throw Error('Unknown Studio command: '+name);
    return track(command.owner,command.value(...args));
  }
  const service=name=>items.service.get(name)?.value;
  function list(kind){
    if(!Object.hasOwn(items,kind))throw Error('Unknown contribution kind: '+kind);
    return [...items[kind]].map(([id,{owner,value}])=>({id,module:owner.id,value}));
  }
  async function start(id){
    if(active.has(id))throw Error('Studio module already active: '+id);
    const module=modules.get(id);
    if(!module)throw Error('Unknown Studio module: '+id);
    const previous=stopping.get(id);
    const instance={id,controller:new AbortController(),resources:new Set(),withdraw:new Set(),
      jobs:new Set(),starting:true,ready:Promise.withResolvers()};
    const {signal}=instance.controller;
    active.set(id,instance);
    function own(cleanup){
      if(typeof cleanup!=='function')throw TypeError('Invalid module cleanup');
      if(signal.aborted && !instance.starting)return track(instance,guarded(id,cleanup));
      instance.resources.add(cleanup);
      return ()=>{
        if(instance.resources.delete(cleanup))return track(instance,guarded(id,cleanup));
      };
    }
    function withdraw(remove){
      instance.withdraw.add(remove);
      return ()=>{if(instance.withdraw.delete(remove))remove();};
    }
    function contribute(kind,name,value){
      signal.throwIfAborted();
      const table=items[kind];
      if(!valid(name) || table.has(name) || value==null || (kind==='command' && typeof value!=='function')){
        throw Error('Invalid or duplicate '+kind+': '+name);
      }
      table.set(name,{owner:instance,value});
      return withdraw(()=>table.delete(name));
    }
    function on(name,handler){
      signal.throwIfAborted();
      if(!valid(name) || typeof handler!=='function')throw TypeError('Invalid Studio listener');
      const group=listeners.get(name) || new Set();
      listeners.set(name,group);
      const listener={owner:instance,handler};
      group.add(listener);
      return withdraw(()=>{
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
      if(previous)await previous;
      if(signal.aborted)return;
      const activate=module.activate || (await module.load()).activate;
      if(signal.aborted)return;
      const cleanup=await activate(context);
      if(cleanup!=null)own(cleanup);
    }catch(error){
      instance.starting=false;
      instance.ready.resolve();
      if(!signal.aborted){
        await stop(id);
        throw error;
      }
      if(error?.name!=='AbortError')report(error,id);
    }finally{
      instance.starting=false;
      instance.ready.resolve();
    }
  }
  return {register,start,stop,destroy,execute,service,list,emit};
}
