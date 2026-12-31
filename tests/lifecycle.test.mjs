import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../web/extension.js';
import {workspaceRefresh,fileNavigation} from '../web/workspace.js';
import {writeFailure} from '../web/publication.js';

test('independent modules own commands, services, UI contributions and isolated events',async()=>{
  const errors=[],events=[];
  const host=createRegistry((error,id)=>errors.push([id,error.message]));
  let loads=0;
  host.register({id:'designer',load:async()=>{
    loads++;
    return {activate(ctx){
      ctx.provide('workspace',{name:'sample'});
      ctx.command('designer.open',name=>ctx.emit('file.open',name));
      ctx.menu('file.open',{command:'designer.open'});
      ctx.panel('designer.view',{title:'UI Designer'});
      ctx.on('file.open',()=>{throw Error('listener');});
      ctx.own(()=>{throw Error('cleanup');});
    }};
  }});
  host.register({id:'tools',activate(ctx){
    ctx.on('file.open',name=>events.push(name));
    ctx.command('tools.show',()=>ctx.service('workspace')?.name);
  }});
  await host.start('tools');
  assert.equal(loads,0);
  await host.start('designer');
  assert.equal(host.execute('tools.show'),'sample');
  host.execute(host.list('menu')[0].value.command,'one');
  assert.equal(host.list('panel')[0].module,'designer');
  host.stop('designer');
  assert.deepEqual(host.list('menu'),[]);
  assert.deepEqual(host.list('panel'),[]);
  assert.equal(host.execute('tools.show'),undefined);
  assert.throws(()=>host.execute('designer.open'));
  host.emit('file.open','two');
  assert.deepEqual(events,['one','two']);
  assert.deepEqual(errors,[['designer','listener'],['designer','cleanup']]);
  await host.start('designer');
  host.destroy('tools');
  await assert.rejects(host.start('tools'));
  host.execute('designer.open','three');
  assert.deepEqual(events,['one','two']);
  host.destroy();
  assert.deepEqual(host.list('command'),[]);
});

test('partial activation rolls back without disturbing another owner or a new activation',async()=>{
  const host=createRegistry();
  const gate=Promise.withResolvers();
  let late=0;
  host.register({id:'one',activate:ctx=>{ctx.command('open',()=>1);}});
  await host.start('one');
  host.register({id:'two',activate(ctx){
    ctx.panel('partial',{});
    ctx.command('open',()=>2);
  }});
  await assert.rejects(host.start('two'),/duplicate/);
  assert.equal(host.execute('open'),1);
  assert.deepEqual(host.list('panel'),[]);
  host.register({id:'late',async activate(ctx){
    ctx.provide('draft',1);
    await gate.promise;
    return ()=>{late++;};
  }});
  const starting=host.start('late');
  host.destroy('late');
  host.register({id:'late',activate:ctx=>{ctx.provide('draft',2);}});
  await host.start('late');
  gate.resolve();
  await starting;
  assert.equal(late,1);
  assert.equal(host.service('draft'),2);
  host.destroy();
});

test('refresh waits for modal dismissal, rechecks tab identity, and bounds divergent snapshots',async()=>{
  const gate=Promise.withResolvers(),tabs=new Map([['a',{digest:'A'}]]);
  let blocked=true,calls=0,invalid=false;
  const commits=[],errors=[];
  const refresh=workspaceRefresh({tabs,blocked:()=>blocked,
    async load(){
      if(++calls===1)await gate.promise;
      return {tree:{revision:'A'},project:{revision:invalid?'B':'A'},synced:true};
    },
    commit:(_,redraw)=>commits.push(redraw),fail:error=>errors.push(error)});
  const result=refresh.request();
  assert.equal(result,refresh.request(true));
  assert.equal(calls,0);
  blocked=false;
  refresh.resume();
  tabs.set('a',{digest:'A'});
  gate.resolve();
  assert.equal(await result,true);
  assert.deepEqual(commits,[true]);
  assert.equal(calls,2);
  invalid=true;
  assert.equal(await refresh.request(),false);
  assert.equal(calls,5);
  assert.equal(errors.length,1);
  assert.deepEqual(commits,[true]);
  blocked=true;
  const pending=refresh.request();
  refresh.dispose();
  assert.equal(await pending,false);
});

test('stale errors cannot replace selection, failed reads retry, old generations re-read',async()=>{
  const errors=[],selected=[],tabs=new Map([['cached',{}]]);
  const jobs=[];
  const nav=fileNavigation(tabs,()=>{jobs.push(Promise.withResolvers());return jobs.at(-1).promise;},
    (entry,value)=>selected.push([entry,value]),e=>errors.push(e.message));
  const first=nav.open('a');
  await nav.open('cached');
  jobs[0].reject(Error('stale'));
  await first;
  const second=nav.open('a');
  jobs[1].reject(Error('missing'));
  await second;
  const third=nav.open('a');
  nav.invalidate();
  jobs[2].resolve('stale');
  await new Promise(resolve=>setImmediate(resolve));
  jobs[3].resolve('latest');
  await third;
  assert.deepEqual(errors,['missing']);
  assert.deepEqual(selected,[['cached',undefined],['a','latest']]);
  assert.match(writeFailure(Error('offline'),'applying'),/结果未知/);
  assert.match(writeFailure(Error('offline'),'committed'),/已写入/);
});
