// Share only in-flight reads. A late result can neither open a tab nor
// supersede a direct selection, including a selection of an existing tab.
export function fileNavigation(tabs,read,select,fail){
  const inflight=new Map();
  let choice=0,epoch=0;
  function cancel(){choice++;}
  function invalidate(){epoch++;inflight.clear();}
  function activate(entry,data){
    try{return select(entry,data);}catch(error){fail(error);}
  }
  async function open(entry){
    const ticket=++choice;
    for(let attempt=0;attempt<3 && ticket===choice;attempt++){
      if(tabs.has(entry))return activate(entry);
      const generation=epoch;
      let job=inflight.get(entry);
      if(!job){
        // Publish the shared promise before dispatch, including synchronous failures.
        const task=Promise.withResolvers();
        job=task.promise;
        inflight.set(entry,job);
        try{task.resolve(read(entry));}catch(error){task.reject(error);}
      }
      let data;
      try{
        data=await job;
      }catch(error){
        if(ticket!==choice)return;
        if(generation!==epoch)continue;
        return fail(error);
      }finally{
        if(inflight.get(entry)===job)inflight.delete(entry);
      }
      if(ticket!==choice)return;
      if(generation===epoch)return activate(entry,data);
    }
    if(ticket===choice)fail(Error('工作区版本持续变化，请重新打开文件'));
  }
  return {open,cancel,invalidate};
}

// A busy editor or an open modal defers work until resume. All callers in
// one burst wait for the final pass, including its strongest redraw request.
export function workspaceRefresh({tabs,blocked,load,commit,fail}){
  let pending=false,redraw=false,running=false,epoch=0,waiter,disposed=false;
  function invalidate(){epoch++;}
  function request(force=false){
    if(disposed)return Promise.resolve(false);
    pending=true;
    redraw||=force;
    waiter??=Promise.withResolvers();
    const done=waiter.promise;
    resume();
    return done;
  }
  async function resume(){
    if(running || !pending || blocked() || disposed)return;
    running=true;
    let ok=false,attempts=0;
    try{
      while(pending && !blocked() && !disposed){
        pending=false;
        const stamp=epoch;
        const watch=[...tabs].map(([entry,t])=>({entry,t,digest:t.digest,managed:t.managed}));
        let next,failure;
        try{next=await load(watch.map(w=>w.entry));}catch(error){failure=error;}
        if(disposed)return;
        if(pending || blocked() || stamp!==epoch || watch.length!==tabs.size ||
          watch.some(w=>tabs.get(w.entry)!==w.t || w.t.digest!==w.digest || w.t.managed!==w.managed)){
          pending=true;
          continue;
        }
        try{
          if(failure)throw failure;
          if(!next.tree.revision || next.tree.revision!==next.project.revision){
            if(++attempts<3){pending=true;continue;}
            throw Error('工作区版本持续变化，请稍后刷新');
          }
          commit(next,redraw);
          redraw=false;
          ok=next.synced;
        }catch(error){
          if(!pending && !disposed){ok=false;fail(error);}
        }
      }
    }finally{
      running=false;
      if(!pending){waiter?.resolve(ok);waiter=null;}
    }
  }
  function dispose(){disposed=true;pending=false;waiter?.resolve(false);}
  return {request,resume,invalidate,dispose};
}

// Each successful refresh publishes an immutable tree snapshot.
const indexes=new WeakMap();
export function fileIndex(tree){
  if(!indexes.has(tree))indexes.set(tree,new Map(tree.files.map(file=>[file.entry,file])));
  return indexes.get(tree);
}

export function conflictStatus(tree,tabs,warn){
  const index=fileIndex(tree);
  for(const [entry,t] of tabs){
    const file=index.get(entry);
    const conflict=(file?.digest ?? null)!==t.digest || !!file?.managed!==!!t.managed ||
      !!file && !file.digest;
    if(conflict && !t.conflict)warn('检测到外部更改 · '+entry,'warning');
    t.conflict=conflict;
  }
}
