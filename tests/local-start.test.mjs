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
