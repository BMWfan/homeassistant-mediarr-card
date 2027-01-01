import test from 'node:test';
import assert from 'node:assert/strict';
import { prioritizeMediaBanner, prepareMediaPreview, mediaBackdropImages, preloadMediaBackdrops, retainMediaBackdrops, setMediaBackdrop } from '../media-library.js';

test('visible backdrop recovers at the same URL after a temporary outage', async () => {
 const original=globalThis.Image, requests=[];
 globalThis.Image=class {set src(url){requests.push(url);queueMicrotask(()=>requests.length===1?this.onerror():this.onload());}};
 const target={style:{},isConnected:true};
 try {
   setMediaBackdrop(target,{key:'selected',banner:'/same.jpg'},{});
   await new Promise(resolve=>setTimeout(resolve,1100));
   assert.deepEqual(requests,['/same.jpg','/same.jpg']);
   assert.equal(target.style.backgroundImage,'url("/same.jpg")');
 } finally {
   target.isConnected=false;
   if(original===undefined)delete globalThis.Image;else globalThis.Image=original;
 }
});

test('a displayed fallback poster is replaced when the original banner recovers', async () => {
 const original=globalThis.Image, requests=[];
 globalThis.Image=class {set src(url){requests.push(url);queueMicrotask(()=>requests.length===1?this.onerror():this.onload());}};
 const target={style:{},isConnected:true};
 try {
   setMediaBackdrop(target,{key:'selected',banner:'/banner.jpg',poster:'/poster.jpg'},{});
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(target.style.backgroundImage,'url("/poster.jpg")');
   await new Promise(resolve=>setTimeout(resolve,1100));
   assert.deepEqual(requests,['/banner.jpg','/poster.jpg','/banner.jpg']);
   assert.equal(target.style.backgroundImage,'url("/banner.jpg")');
 } finally {
   target.isConnected=false;
   if(original===undefined)delete globalThis.Image;else globalThis.Image=original;
 }
});

test('watchlist and trending selections stay ready beyond the recent-image limit', async () => {
 const original=globalThis.Image, requests=[];
 globalThis.Image=class {
   set src(url){requests.push(url);queueMicrotask(()=>this.onload());}
 };
 try {
   const card={}, target={isConnected:true,style:{}};
   const films=Array.from({length:48},(_,index)=>({key:String(index),banner:`/banner-${index}.jpg`}));
   retainMediaBackdrops(card,'watchlist',films.slice(0,24));
   retainMediaBackdrops(card,'trending',films.slice(20));
   assert.equal(requests.length,3);
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(requests.length,48);
   for(const film of films){
     setMediaBackdrop(target,film,card);
     assert.equal(target.style.backgroundImage,`url("${film.banner}")`);
   }
   assert.equal(requests.length,48);
   retainMediaBackdrops(card,'watchlist',[]);
   assert.ok(card._backdropImages.size<=28+16);
   for(const film of films.slice(20))assert.ok(card._backdropImages.get(film.banner)?.ready);
 } finally {
   if(original===undefined) delete globalThis.Image;
   else globalThis.Image=original;
 }
});

test('a warmed film switch paints synchronously and reuses in-flight image loads', async () => {
 const originalImage=globalThis.Image, requests=[];
 globalThis.Image=class {
   set src(url){requests.push({url,image:this});}
   decode(){return Promise.resolve();}
 };
 try {
   const card={}, target={isConnected:true,style:{}};
   const films=['first','second'].map(key=>({key,banner:`/${key}.jpg`}));
   preloadMediaBackdrops(card,films);
   setMediaBackdrop(target,films[0],card);
   assert.equal(requests.length,2);
   requests.forEach(({image})=>image.onload());
   await new Promise(resolve=>setImmediate(resolve));
   for(const film of [films[1],films[0]]) {
     setMediaBackdrop(target,film,card);
     assert.equal(target.style.backgroundImage,`url("${film.banner}")`);
   }
   assert.equal(requests.length,2);
 } finally {
   if(originalImage===undefined) delete globalThis.Image;
   else globalThis.Image=originalImage;
 }
});
test('landscape alternatives survive preferred source failure without choosing the poster first',()=>{
 const entry={banner:'/missing.svg',poster:'/poster.svg',item:{banner:'/missing.svg',fanart:'/fanart.svg',backdrop:'/tmdb.svg'},refs:[{item:{banner:'/other.svg',backdrop:'/tmdb.svg'}}]};
 assert.deepEqual(mediaBackdropImages(entry),['/missing.svg','/fanart.svg','/tmdb.svg','/other.svg']);
});
test('invalid URLs and poster duplicates are excluded from landscape candidates',()=>{
 assert.deepEqual(mediaBackdropImages({banner:'javascript:alert(1)',poster:'/poster.svg',item:{fanart:'//external.invalid/art',backdrop:'/poster.svg'},refs:[{item:{banner:null}},{item:{fanart:'https://example.invalid/backdrop.jpg'}}]}),['https://example.invalid/backdrop.jpg']);
 assert.deepEqual(mediaBackdropImages(undefined),[]);
});

test('hover intent advances the queued banner without showing a poster or adding preload slots', async t => {
 const original=globalThis.Image, pending=new Map(), requests=[];
 globalThis.Image=class {set src(url){requests.push(url);pending.set(url,this);}};
 t.after(()=>{if(original===undefined)delete globalThis.Image;else globalThis.Image=original;});
 const films=Array.from({length:6},(_,i)=>({key:String(i),banner:'/wide'+i,poster:'/poster'+i}));
 const card={};
 retainMediaBackdrops(card,'cinema',films);
 prioritizeMediaBanner(card,films[5]);
 assert.deepEqual(requests,['/wide0','/wide1','/wide2']);
 pending.get('/wide0').onload();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(requests[3],'/wide5');
 const active=prepareMediaPreview(card,films[5],()=>true);
 await new Promise(resolve=>setTimeout(resolve,240));
 assert.equal(requests.length,4);
 assert.equal(pending.get('/wide5').fetchPriority,'high');
 retainMediaBackdrops(card,'cinema',[]);
 for(const image of pending.values())image.onload?.();
 assert.equal(await active,'/wide5');
});

test('rapid rail movement keeps the preload cap and promotes the newest visible edge', async t => {
 const original=globalThis.Image, pending=new Map(), requests=[];
 globalThis.Image=class {set src(url){requests.push(url);pending.set(url,this);}};
 t.after(()=>{if(original===undefined)delete globalThis.Image;else globalThis.Image=original;});
 const card={};
 const page=start=>Array.from({length:6},(_,index)=>({key:String(start+index),banner:`/rail-${start+index}`}));
 retainMediaBackdrops(card,'watchlist',page(0));
 retainMediaBackdrops(card,'watchlist',page(10));
 retainMediaBackdrops(card,'watchlist',page(20));
 prioritizeMediaBanner(card,page(20)[5]);
 assert.equal(requests.length,3,'rapid movement must not exceed the active preload limit');
 assert.equal(card._backdropSelection.queue[0],'/rail-25','the newest visible edge is first in the queue');
 for(let step=0;step<9 && pending.size;step++){
   const [url,image]=pending.entries().next().value;
   pending.delete(url);
   image.onload();
   await new Promise(resolve=>setImmediate(resolve));
   assert.ok(pending.size<=3);
   if(step===0)assert.equal(requests[3],'/rail-25');
 }
 assert.equal(card._backdropSelection.active,0);
 assert.equal(card._backdropSelection.queue.length,0);
 assert.equal(pending.size,0);
 assert.deepEqual(requests.slice(3).sort(),page(20).map(entry=>entry.banner));
});

test('leaving a slow preview before the grace period skips fallback work', async t => {
 const original=globalThis.Image, requests=[];
 let image,current=true;
 globalThis.Image=class {set src(url){requests.push(url);image=this;}};
 t.after(()=>{if(original===undefined)delete globalThis.Image;else globalThis.Image=original;});
 const preview=prepareMediaPreview({},{banner:'/slow',poster:'/poster'},()=>current);
 current=false;
 await new Promise(resolve=>setTimeout(resolve,240));
 image.onload();
 assert.equal(await preview,undefined);
 assert.deepEqual(requests,['/slow']);
});

test('fast and warm previews do not request fallback artwork', async t => {
 const original=globalThis.Image, requests=[];
 globalThis.Image=class {set src(url){requests.push(url);queueMicrotask(()=>this.onload?.());}};
 t.after(()=>{if(original===undefined)delete globalThis.Image;else globalThis.Image=original;});
 const entry={key:'fast',banner:'/fast',poster:'/poster'},card={};
 for(let i=0;i<2;i++)assert.equal(await prepareMediaPreview(card,entry,()=>true),'/fast');
 await new Promise(resolve=>setTimeout(resolve,220));
 assert.deepEqual(requests,['/fast']);
});

function mockBackdropConnection(t,saveData) {
 const connection={saveData}, requests=[];
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 const originalImage=globalThis.Image;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{connection}});
 globalThis.Image=class {set src(url){requests.push(url);queueMicrotask(()=>this.onload());}};
 t.after(()=>{
  if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;
  if(originalImage===undefined)delete globalThis.Image;else globalThis.Image=originalImage;
 });
 return {connection,requests};
}

test('shared backdrop warming honors Save-Data without blocking a visible preview', async t => {
 const {requests}=mockBackdropConnection(t,true);
 const card={}, film={banner:'/banner'};
 preloadMediaBackdrops(card,[film]);
 retainMediaBackdrops(card,'classic',[film]);
 assert.deepEqual(requests,[]);
 assert.equal(card._backdropSelection,undefined);
 assert.equal(await prepareMediaPreview(card,film,()=>true),'/banner');
 assert.deepEqual(requests,['/banner']);
});

test('enabling Save-Data drains queued backdrops and allows later selection again', async t => {
 const {connection,requests}=mockBackdropConnection(t,false);
 const card={}, films=Array.from({length:6},(_,i)=>({banner:'/banner-'+i}));
 retainMediaBackdrops(card,'cinema',films);
 assert.equal(requests.length,3);
 connection.saveData=true;
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(requests.length,3);
 assert.equal(card._backdropSelection.active,0);
 assert.equal(card._backdropSelection.urls.size,0);
 connection.saveData=false;
 retainMediaBackdrops(card,'cinema',films);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(requests,films.map(item=>item.banner));
});

test('failed Plex banners back off per URL, recover and never block new revisions', async t => {
  const requests=[];
  const now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const old=globalThis.Image;
  globalThis.Image=class {
    set src(url){requests.push(url);queueMicrotask(()=>this.onerror());}
  };
  t.after(()=>{if(old===undefined)delete globalThis.Image;else globalThis.Image=old;});
  const card={},base='/api/mediarr/library_image/0/1/art?v=';
  const show=v=>prepareMediaPreview(card,{banner:base+v},()=>true);
  for(let i=0;i<6;i++)await show(1);
  assert.deepEqual(requests,[base+1]);
  await show(2);
  assert.equal(requests.length,2);
  Date.now.mock.mockImplementation(()=>now+30001);
  await show(1);
  assert.equal(requests.length,3);
  for(let i=3;i<140;i++)await show(i);
  assert.equal(card._failedBackdrops.size,128);
});
