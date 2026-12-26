import test from 'node:test';
import assert from 'node:assert/strict';
import {MediaLibraryView} from '../media-library.js';
test('atomic view never publishes page one of a pinned snapshot',async()=>{
 for(const revision of ['v1',undefined]){
  const published=[];
  const view=new MediaLibraryView({config:{},isConnected:true,_hass:{connection:{},callWS:async req=>{
    if(req.page===2)assert.equal(req.snapshot_id,revision);
    return {revision,total_pages:2,complete:true,groups:{plex:[{title:String(req.page)}]}};
  }}});
  view.atomicLibrary=true;
  view.render=()=>{};
  view.refresh=()=>published.push(view.card._fullLibraryState.groups.plex.length);
  await view.loadLibrary();
  assert.deepEqual(published,revision?[2]:[1,2]);
 }
});
