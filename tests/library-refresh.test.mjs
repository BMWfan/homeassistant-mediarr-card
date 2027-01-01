import test from 'node:test';
import assert from 'node:assert/strict';
import {MediaLibraryView} from '../media-library.js';

test('manual refresh during a revision check is queued once and awaited', async () => {
  const requests=[];
  const state={loaded:true,groups:{plex:[]},revision:'before',grantsUpdated:Date.now()};
  const view=Object.create(MediaLibraryView.prototype);
  view.card={isConnected:true,_fullLibraryState:state,_hass:{callWS:request=>
    new Promise(resolve=>requests.push({request,resolve}))}};
  view.refresh=view.render=()=>{};
  const check=view.loadLibrary(false,true);
  const manual=view.loadLibrary(true);
  assert.equal(view.loadLibrary(true),manual);
  assert.equal(requests.length,1);
  requests[0].resolve({unchanged:true,complete:true});
  await check;
  assert.equal(requests.length,2);
  assert.equal(requests[1].request.refresh,true);
  assert.equal(state.loading,true);
  requests[1].resolve({groups:{plex:[]},total_pages:1,revision:'after',complete:true});
  await manual;
  assert.equal(state.revision,'after');
  assert.equal(state.loading,false);
});

function fixtureView(connection,callWS,id='fixture'){
  const view=new MediaLibraryView({_hass:{connection,user:{id},callWS},config:{},isConnected:true});
  view.render=view.refresh=()=>{};
  return view;
}
const page=(title='sample')=>({complete:true,total_pages:1,groups:{plex:[{title}]},
  revision:'revision',cache:{scope_id:'source'}});
const confirmed={...page(),unchanged:true,groups:{}};

test('a remount waits for confirmation and preserves the original grant age',async()=>{
  const connection={};
  const first=fixtureView(connection,async()=>page());
  await first.loadLibrary();
  const original=first.card._fullLibraryState;
  let answer;
  const next=fixtureView(connection,req=>new Promise(resolve=>{
    assert.equal(req.since_revision,original.revision);
    answer=resolve;
  }));
  const pending=next.loadLibrary();
  assert.equal(next.card._fullLibraryState.groups,null);
  answer(confirmed);
  await pending;
  assert.equal(next.card._fullLibraryState.groups,original.groups);
  assert.equal(next.card._fullLibraryState.grantsUpdated,original.grantsUpdated);
});

test('user, connection, timeout, incomplete data and explicit refresh exclude shared reuse',async t=>{
  for(const reason of ['user','connection','expired','manual','incomplete','unscoped']){
    const connection={};
    const initial=page();
    if(reason==='incomplete')initial.complete=false;
    if(reason==='unscoped')delete initial.cache;
    const first=fixtureView(connection,async()=>initial);
    await first.loadLibrary();
    const clock=Date.now;
    if(reason==='expired')t.mock.method(Date,'now',()=>clock()+121000);
    const requests=[];
    const next=fixtureView(reason==='connection'?{}:connection,async req=>{
      requests.push(req);
      return page('fresh');
    },reason==='user'?'other':'fixture');
    await next.loadLibrary(reason==='manual');
    t.mock.restoreAll();
    assert.equal(requests.length,1);
    assert.equal(requests[0].since_revision,undefined,reason);
    assert.equal(next.card._fullLibraryState.groups.plex[0].title,'fresh');
  }
});

test('a changed source or revision cannot revive an earlier image grant',async()=>{
  for(const update of [{cache:{scope_id:'other'}},{revision:'different'},{complete:false}]){
    const connection={};
    await fixtureView(connection,async()=>page()).loadLibrary();
    const requests=[];
    const next=fixtureView(connection,async req=>{
      requests.push(req);
      return req.since_revision?{...confirmed,...update}:page('changed');
    });
    await next.loadLibrary();
    assert.equal(requests.length,2);
    assert.equal(next.card._fullLibraryState.groups.plex[0].title,'changed');
  }
});

test('no retained data on failed confirmation or user change in flight',async()=>{
  for(const reason of ['failed','changed']){
    const connection={};
    await fixtureView(connection,async()=>page()).loadLibrary();
    const next=fixtureView(connection,async()=>{
      if(reason==='failed')throw Error('offline');
      next.card._hass={...next.card._hass,user:{id:'other'}};
      return confirmed;
    });
    await next.loadLibrary();
    assert.equal(next.card._fullLibraryState.groups,null);
  }
});

test('local search filters existing entries but clears stale catalog results',()=>{
  const view=fixtureView({},async()=>({}));
  const calls=[];
  view.render=()=>calls.push('render');
  view.refresh=()=>calls.push('refresh');
  view.input={value:'x'};
  view.entries=[];
  view.scheduleSearch();
  view.catalog=[{title:'stale'}];
  view.scheduleSearch();
  assert.deepEqual(calls,['render','refresh']);
  assert.deepEqual(view.catalog,[]);
});

test('a late remote search result cannot replace the newer local query',async()=>{
 const pending=new Map();
 const view=Object.create(MediaLibraryView.prototype);
 view.card={isConnected:true,_hass:{language:'en',callWS:request=>new Promise(resolve=>pending.set(request.query,resolve))}};
 view.input={value:'old'};
 view.entries=[];view.catalog=[];view.searchVersion=0;view.localLimit=60;
 view.render=view.refresh=()=>{};
 const old=view.searchCatalog(1);
 view.input.value='new';
 view.scheduleSearch();
 clearTimeout(view.searchTimer);
 const current=view.searchCatalog(1);
 pending.get('new')({page:1,total_pages:1,results:[{title:'New result',media_type:'movie',tmdb_id:2}]});
 await current;
 pending.get('old')({page:1,total_pages:1,results:[{title:'Old result',media_type:'movie',tmdb_id:1}]});
 await old;
 assert.deepEqual(view.catalog,[{title:'New result',media_type:'movie',tmdb_id:2}]);
 assert.equal(view.searchPage,1);
});

test('discard responses and partial pages across account and connection switches',async()=>{
  for(const scenario of ['changed','fallback','page2','rejected']){
    for(const field of ['connection','user']){
      const connection={};
      await fixtureView(connection,async()=>page()).loadLibrary();
      let calls=0;
      const view=fixtureView(connection,async()=>{
        calls++;
        if(scenario==='fallback' && calls===1)return {...confirmed,cache:{scope_id:'updated'}};
        if(['page2','rejected'].includes(scenario) && calls===1)return {...page(),total_pages:2};
        if(field==='user')view.card._hass.user.id='other';
        else view.card._hass.connection={};
        if(scenario==='rejected')throw Error('offline');
        return page('private');
      });
      await view.loadLibrary();
      const state=view.card._fullLibraryState;
      assert.equal(calls,scenario==='changed'?1:2);
      assert.equal(state.groups,null,scenario+' '+field);
      assert.equal(state.loaded,false);
      assert.ok(!state.revision);
    }
  }
});

test('same card must not revalidate a previous account snapshot',async()=>{
  const requests=[];
  const view=fixtureView({},async req=>{
    requests.push(req);
    return page();
  });
  await view.loadLibrary();
  view.card._hass.user.id='next';
  await view.loadLibrary(false,true);
  assert.equal(requests.length,2);
  assert.equal(requests[1].since_revision,undefined);
});

test('a load requested for the new user is queued behind the discarded request',async()=>{
  let finish;
  const view=fixtureView({},()=>new Promise(resolve=>{finish=resolve;}));
  const pending=view.loadLibrary(true);
  view.card._hass={connection:{},user:{id:'next'},callWS:async()=>page('next user')};
  const next=view.loadLibrary();
  assert.notEqual(pending,next);
  finish(page('old user'));
  await next;
  assert.equal(view.card._fullLibraryState.groups.plex[0].title,'next user');
});
