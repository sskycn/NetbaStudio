// A malformed success response cannot establish whether a write committed.
export function receipt(result){
  if(result?.ok!==true)throw Error('未收到有效操作回执');
  return result;
}

// The server consumes each review ID once. A transport error cannot tell
// us whether the server committed. Never retry apply to discover the result.
export function writeFailure(error,phase){
  if(phase==='committed')return '已写入项目，后续同步失败。请刷新核对，不要重复提交。'+error.message;
  if(phase==='applying' && !error.rejected)return '写入结果未知，请刷新并核对文件及工程历史。'+error.message;
  if(phase==='applying')return '写入失败 · '+error.message;
  return error.message;
}

export function publishTabs({plan,result,operation,proposal,src,tabs,history,submitted}){
  const prefix=src+'/';
  if(operation?.kind==='move'){
    for(const [entry,t] of [...tabs]){
      if(entry!==operation.from && !entry.startsWith(operation.from+'/'))continue;
      const destination=operation.to+entry.slice(operation.from.length);
      // A new tab may have appeared while the write was in flight.
      if(tabs.has(destination)){
        t.conflict=true;
        tabs.get(destination).conflict=true;
        continue;
      }
      history.forget(t);
      tabs.delete(entry);
      t.entry=destination;
      tabs.set(t.entry,t);
    }
  }
  for(const change of plan.changes){
    if(!change.file.startsWith(prefix))continue;
    const entry=change.file.slice(prefix.length);
    const t=tabs.get(entry);
    if(!t)continue;
    const digest=result.written?.[change.file];
    if(submitted.get(entry)===t){
      if(!digest){t.conflict=true;throw Error('缺少已写入文件摘要');}
      // Only advance the base. Typing can continue during the request.
      t.base=change.after;
      t.digest=digest;
      t.conflict=false;
      continue;
    }
    if(!proposal && !['move','remove','restore'].includes(operation?.kind))continue;
    if(t.text!==t.base || t.digest===null){t.conflict=true;continue;}
    history.forget(t);
    if(change.kind==='remove')tabs.delete(entry);
    else if(!digest)t.conflict=true;
    else Object.assign(t,{text:change.after,base:change.after,digest,conflict:false,past:[],future:[],parsed:null});
  }
  history.update();
}
