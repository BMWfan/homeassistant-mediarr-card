import test from 'node:test';
import assert from 'node:assert/strict';
import {CinemaLibraryView} from '../cinema-library.js';

test('cinema searches stay local while typing',()=>{
 const view=Object.create(CinemaLibraryView.prototype);
 Object.assign(view,{catalog:[],entries:[],input:{value:'movie'},render(){},searchVersion:0});
 view.scheduleSearch();
 clearTimeout(view.searchTimer);
 assert.equal(view.searching,false);
 assert.equal(view.searchTimer,undefined);
});

test('two more poster screens per rail without bypassing Save-Data',()=>{
 const view=Object.create(CinemaLibraryView.prototype);
 Object.assign(view,{railLimits:{},poster:()=>'',provisionalArtwork:()=>false,label:x=>x});
 const entries=Array.from({length:80},(_,i)=>({poster:String(i)}));
 const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 try{
  Object.defineProperty(globalThis,'navigator',{value:{connection:{}},configurable:true});
  for(const mobile of [false,true]){
   globalThis.matchMedia=()=>({matches:mobile});
   view.rail('library',entries);
   assert.equal(view.nextRailPosters.get('library').length,mobile?8:16);
  }
  navigator.connection.saveData=true;
  view.prepareNextPosters('library',['one']);
  assert.equal(view.nextImages?.size??0,0);
 }finally{
  delete globalThis.matchMedia;
  if(previous)Object.defineProperty(globalThis,'navigator',previous);else delete globalThis.navigator;
 }
});

test('Cinema commits pinned pages once and reuses the merge when unchanged',async()=>{
 const view=new CinemaLibraryView({config:{},isConnected:true,_hass:{connection:{},callWS:async req=>{
  if(req.since_revision)return {revision:'stable',unchanged:true,complete:true};
  return {revision:'stable',total_pages:2,complete:true,groups:{plex:[{title:String(req.page)}]}};
 }}});
 const merged=[];
 view.render=()=>{};
 view.refresh=()=>merged.push(view.card._fullLibraryState.groups.plex.length);
 await view.loadLibrary();
 await view.loadLibrary(false,true);
 assert.deepEqual(merged,[2]);
});

test('background waits until visible load or error',()=>{
 const view=Object.create(CinemaLibraryView.prototype);
 const make=()=>Object.assign(new EventTarget(),{dataset:{cover:'/poster'},isConnected:true,hasAttribute:()=>false});
 const a=make(),b=make(),later=make();
 view.queueCover(a,0);view.queueCover(b,0);view.queueCover(later,1);
 try{
  a.dispatchEvent(new Event('load'));
  assert.equal(later.src,undefined);
  b.dispatchEvent(new Event('error'));
  assert.equal(later.src,'/poster');
 }finally{
  view.alive=false;
  for(const img of [a,b,later])img._releaseCover?.();
 }
});
