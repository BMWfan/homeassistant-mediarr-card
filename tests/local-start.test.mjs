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

test('limit lookahead to remaining titles and respect Save-Data',()=>{
 const view=Object.create(CinemaLibraryView.prototype);
 Object.assign(view,{railLimits:{},poster:()=>'',provisionalArtwork:()=>false,label:x=>x});
 const entries=Array.from({length:80},(_,i)=>({poster:String(i)}));
 const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 try{
  Object.defineProperty(globalThis,'navigator',{value:{connection:{}},configurable:true});
  for(const mobile of [false,true]){
   globalThis.matchMedia=()=>({matches:mobile});
   view.rail('library',entries);
   assert.equal(view.libraryPage.length,56);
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

test('library refills the next four pages without expanding other rails',()=>{
  const view=Object.create(CinemaLibraryView.prototype);
  Object.assign(view,{railLimits:{},poster:()=>'',provisionalArtwork:()=>false,label:x=>x});
  const entries=Array.from({length:180},(_,i)=>({poster:String(i)}));
  try{
    for(const mobile of [false,true]){
      globalThis.matchMedia=()=>({matches:mobile});
      view.rail('library',entries);
      view.rail('trending',entries);
      assert.deepEqual(view.libraryPage,entries.slice(24,120).map(x=>x.poster));
      assert.equal(view.nextRailPosters.get('trending').length,mobile?8:16);
      view.railLimits.library=48;
      view.rail('library',entries);
      assert.deepEqual(view.libraryPage,entries.slice(48,144).map(x=>x.poster));
      view.railLimits.library=24;
    }
  }finally{delete globalThis.matchMedia;}
});

test('discard stale future artwork after reusing expanded posters',()=>{
  const view=Object.create(CinemaLibraryView.prototype);
  const images=new Map([['old',{}],['valid',{}]]);
  view.nextImages=new Map([['library',images]]);
  view.libraryPage=['valid','new'];
  view.useNextPosters({querySelectorAll:()=>[]},'library');
  assert.deepEqual([...images.keys()],['valid']);
});

test('forward speed boosts the reserve temporarily, without reacting to snap or reverse',()=>{
  const view=Object.create(CinemaLibraryView.prototype);
  assert.equal(view.libraryBudget(0,0,500,0),72);
  assert.equal(view.libraryBudget(3,10,500,10),72);
  assert.equal(view.libraryBudget(80,400,500,410),72);
  assert.equal(view.libraryBudget(350,100,500,510),96);
  assert.equal(view.libraryBudget(-450,20,500,530),96);
  assert.equal(view.libraryBudget(-450,20,500,4000),72);
});
