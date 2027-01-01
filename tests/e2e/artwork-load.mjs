// Cold entry, warm HTTP cache after reload and same-connection dashboard revisit.
// Manual benchmark. CHROMIUM_PATH=/usr/bin/chromium node tests/e2e/artwork-load.mjs
// Loopback only. No HA credentials, recorded artwork or remote providers.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from '../../dev/node_modules/playwright/index.mjs';

// ROTATE_URLS=1 models different image URLs on every full read.
// FAST_NETWORK=1 disables the 12 Mbit/s, 60 ms browser network profile.
// WS paging is mocked independently at 15 ms per 100 items. Resource timing
// is cumulative for completed image transfers, not in-flight response bytes.
// Compare a 45-item sensor with library-only entry and smaller server responses.
// REPEATED_MORE=1 exercises 12 consecutive expansions with ~37 kB posters.
// FULL_BUFFER=1 waits for 96 ready posters before the first expansion.
const repeat=process.env.REPEATED_MORE==='1';
const full=process.env.FULL_BUFFER==='1';
const localPlex=process.env.LOCAL_PLEX==='1';
const sized=repeat||process.env.PLEX_RENDITIONS==='1';
const small=process.env.SMALL_IMAGES==='1';
const rotate=process.env.ROTATE_URLS==='1';
const fast=process.env.FAST_NETWORK==='1';
const modules=new Map();
for(const name of ['cinema-library','media-library','cinema-styles','media-metadata','trailer-player']){
  modules.set('/'+name+'.js',await readFile(new URL('../../'+name+'.js',import.meta.url)));
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
const images=[];
const server=createServer((req,res)=>{
  if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><style></style><section class="mediarr-cinema"><div class="card-content"><div></div></div></section>');
  if(modules.has(req.url))return res.writeHead(200,{'Content-Type':'text/javascript'}).end(modules.get(req.url));
  if(req.url.startsWith('/api/mediarr/library_image/')||req.url.startsWith('/local/mediarr/cache/')){
    const art=req.url.split('?')[0].endsWith('/art')||req.url.includes('_backdrop_');
    return res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'private, max-age=3600'}).end(images[req.url.startsWith('/local/')&&sized&&!art?2:Number(art)]);
  }
  res.writeHead(404).end();
});
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const setup=await browser.newPage();
  for(const [w,h] of (sized?[[360,540],[1280,720],[500,750]]:small?[[240,360],[960,540]]:[[500,750],[1280,720]])){
    const jpeg=await setup.evaluate(([w,h,quality])=>{
      const c=document.createElement('canvas');c.width=w;c.height=h;
      const ctx=c.getContext('2d'), pixels=ctx.createImageData(w,h);
      let seed=42;
      for(let i=0;i<pixels.data.length;i+=4){
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        pixels.data.set([seed>>>24,seed>>>25,100,255],i);
      }
      ctx.putImageData(pixels,0,0);
      return c.toDataURL('image/jpeg',quality).split(',')[1];
    },[w,h,repeat ? 0.25 : 0.65]);
    images.push(Buffer.from(jpeg,'base64'));
  }
  await setup.close();
  console.log(JSON.stringify({rotate,fast,localPlex,small,sized,jpegBytes:images.map(x=>x.length)}));
  for(const size of repeat?[]:[100,1000,5000,10000]){
    const page=await browser.newPage();
    await page.goto(origin);
    const samples=await page.evaluate(async size=>{
      const {mediaEntriesForCard}=await import('/media-library.js');
      const plex=Array.from({length:size},(_,i)=>({title:'Title '+i,year:1980+i%45,
        media_type:i%5?'movie':'tv',tmdb_id:i+1,added:1700000000-i,watched:false}));
      const groups={plex,radarr:plex.filter((_,i)=>i%4===1&&i%5),sonarr:plex.filter((_,i)=>i%5===0)};
      const card={config:{},_hass:{states:{}},_fullLibraryState:{groups}};
      const samples=[];
      for(let i=0;i<4;i++){
        const start=performance.now(),entries=mediaEntriesForCard(card);
        if(entries.length!==size)throw Error('wrong merge count');
        samples.push(Math.round(performance.now()-start));
      }
      return samples;
    },size);
    console.log(JSON.stringify({size,mergeMs:samples}));
    await page.close();
  }
  for(const width of [390,1440]){
    const page=await browser.newPage({viewport:{width,height:900}});
    const session=await page.context().newCDPSession(page);
    await session.send('Network.enable');
    const active=new Set();
    let peakRequests=0;
    page.on('request',req=>{
      const path=new URL(req.url()).pathname;
      if(!(/library_image|_poster_/.test(path))||path.endsWith('/art'))return;
      active.add(req);
      peakRequests=Math.max(active.size,peakRequests);
    });
    for(const event of ['requestfailed','requestfinished'])page.on(event,req=>active.delete(req));
    for(const scenario of repeat?['cold']:['cold','reload','revisit']){
      const revisit=scenario==='revisit';
      if(!revisit)await page.goto(origin);
      await page.evaluate(async()=>{
        const {cinemaStyles}=await import('/cinema-styles.js');
        document.querySelector('style').textContent=cinemaStyles;
        await import('/cinema-library.js');
      });
      await session.send('Network.emulateNetworkConditions',{offline:false,latency:fast?0:repeat?75:60,
        downloadThroughput:fast?-1:1500000,uploadThroughput:1500000});
      peakRequests=active.size;
      const data=await page.evaluate(async ({suffix,revisit,localPlex,repeat,full})=>{
        if(revisit){
          document.body.innerHTML='<section class="mediarr-cinema"><div class="card-content"><div></div></div></section>';
          window.scrollTo(0,0);
          performance.clearResourceTimings();
        }
        const {CinemaLibraryView}=await import('/cinema-library.js');
        const card=document.querySelector('section');
        card.content=card.querySelector('.card-content div');
        card.config={};card._mediaLabel=de=>de;
        const plex=Array.from({length:repeat?600:10000},(_,i)=>({
          title:'Film '+String(i).padStart(5,'0'),year:1980+i%45,media_type:i%5?'movie':'tv',
          tmdb_id:i+1,added:1700000000-i,watched:false,overview:'Example synopsis. '.repeat(12),
          library_key:'0:'+(i+1),
          poster:'/api/mediarr/library_image/0/'+(i+1)+suffix,banner:'/api/mediarr/library_image/0/'+(i+1)+'/art'+suffix.replace('0123456789abcdef','fedcba9876543210')
        }));
        const states={};
        if(localPlex){
          const local=plex.slice(0,45).map((row,i)=>{
            const base='/local/mediarr/cache/plex_1234567890abcdef_'+(i+1)+'_';
            return {title:row.title,media_type:row.media_type,plex_id:String(i+1),number:String(row.year),
              added_at:row.added,poster:base+'poster_0123456789abcdef.jpg',banner:base+'backdrop_fedcba9876543210.jpg'};
          });
          card.config.plex_entity='sensor.plex';
          states['sensor.plex']={state:'45',attributes:{data:local}};
        }
        let calls=0;
        card._hass={language:'de',states,connection:window.testConnection||={},user:{id:'fixture'},callWS:async req=>{
          if(req.type!=='mediarr/library')return {};
          calls++;
          await new Promise(resolve=>setTimeout(resolve,localPlex&&req.page===1?500:15));
          const cache={scope_id:'fixture'};
          if(req.since_revision==='demo')return {unchanged:true,complete:true,revision:'demo',cache};
          return {total_pages:repeat?6:100,complete:true,cache,revision:'demo',groups:{plex:plex.slice((req.page-1)*100,req.page*100)}};
        }};
        const view=new CinemaLibraryView(card);
        const now=()=>performance.now(), start=now(),ms=()=>Math.round(now()-start);
        const wait=async check=>{
          while(!check()){
            if(ms()>60000)throw Error('timeout '+check.toString());
            await new Promise(requestAnimationFrame);
          }
        };
        const posters=()=>[...card.querySelectorAll('[data-rail="library"] img')];
        const ready=img=>img?.complete&&img.naturalWidth>0;
        const count=innerWidth<700?3:6;
        const banner=()=>card.querySelector('.cinema-hero-backdrop')?.style.backgroundImage;
        const stats={peakCovers:0};
        const pump=view.pumpCovers.bind(view);
        view.pumpCovers=()=>{
          pump();
          stats.peakCovers=Math.max(stats.peakCovers,view.activeCovers.size);
        };
        view.mount();
        const loaded=card._fullLibraryState.activeLoad.then(()=>{stats.libraryMs=ms();});
        const painted=wait(()=>banner()?.includes('/1/art') || banner()?.includes('_1_backdrop_')).then(()=>{stats.heroMs=ms();});
        await wait(()=>ready(posters()[0]));stats.firstMs=ms();
        await wait(()=>posters().length>=count&&posters().slice(0,count).every(ready));
        stats.visibleMs=ms();
        await Promise.all([loaded,painted]);
        clearInterval(view.libraryTimer);
        const resources=()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('/library_image/')||r.name.includes('/local/mediarr/cache/'));
        const localIds=new Set(resources().map(r=>r.name.match(/_(\d+)_poster_/)?.[1]).filter(Boolean));
        stats.duplicated=resources().filter(r=>localIds.has(r.name.match(/library_image\/0\/(\d+)\?/)?.[1])).length;
        stats.bannersAtReady=resources().filter(r=>r.name.includes('/art')||r.name.includes('_backdrop_')).length;
        stats.bytesAtReady=resources().reduce((n,r)=>n+r.transferSize,0);
        if(repeat){
          const pause=t=>new Promise(resolve=>setTimeout(resolve,t));
          const rail=()=>card.querySelector('[data-rail="library"]');
          const reserve=()=>[...(view.nextImages?.get('library')?.values()||[])];
          const visible=()=>{
            const box=rail().getBoundingClientRect();
            return posters().filter(img=>{
              const rect=img.getBoundingClientRect();
              return rect.right>box.left+5 && rect.left<box.right-5;
            });
          };
          rail().scrollIntoView({block:'center'});
          if(full){
            rail().scrollLeft=rail().clientWidth;
            await pause(80);
          }
          rail().scrollLeft=rail().scrollWidth;
          if(full)await wait(()=>reserve().filter(ready).length===96);
          else await pause(2300);
          stats.runs=[];
          for(let i=0;i<12;i++){
            const offset=posters().length;
            const prepared=reserve().filter(ready).length;
            rail().querySelector('[data-more]').click();
            const block=posters().slice(offset,offset+24);
            const atClick=block.filter(ready).length;
            const step=i<8?100:440;
            const missing=[];
            while(rail().scrollLeft+rail().clientWidth<rail().scrollWidth-5){
              if(missing.length>=16)throw Error('scroll stalled');
              rail().scrollLeft+=rail().clientWidth*.94;
              await pause(step);
              missing.push(visible().filter(img=>!ready(img)).length);
              if(reserve().length>96)throw Error('unbounded reserve');
            }
            stats.runs.push({prepared,atClick,step,missing});
            await pause(100);
          }
          await pause(2000);
          stats.missingAfterStop=visible().filter(img=>!ready(img)).length;
          stats.calls=calls;
          stats.entries=view.entries.length;
          view.destroy();
          stats.pendingAfterDestroy=(view.coverQueue?.size||0)+view.activeCovers.size;
          return stats;
        }
        const target=posters()[count-1].closest('button'),hover=now();
        target.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}));
        await wait(()=>banner()?.includes('/'+count+'/art') || banner()?.includes('_'+count+'_backdrop_'));
        stats.hoverMs=Math.round(now()-hover);
        const rail=card.querySelector('[data-rail="library"]'),scroll=now();
        rail.scrollLeft=rail.scrollWidth;
        await wait(()=>posters().slice(-count).every(ready));
        stats.scrollMs=Math.round(now()-scroll);
        const more=now();
        rail.querySelector('[data-more]').click();
        stats.readyAtClick=posters().slice(24,24+count).filter(ready).length;
        await wait(()=>posters().slice(24,24+count).every(ready));
        stats.moreMs=Math.round(now()-more);
        const search=now();
        view.input.value='Film 09';
        view.scheduleSearch();
        stats.searchJsMs=Math.round(now()-search);
        await wait(()=>{const results=card.querySelectorAll('.cinema-result-poster img');
          return results.length>=4&&[...results].slice(0,4).every(ready);});
        stats.searchMs=Math.round(now()-search);
        stats.banners=resources().filter(r=>r.name.includes('/art')||r.name.includes('_backdrop_')).length;
        stats.bytes=resources().reduce((n,r)=>n+r.transferSize,0);
        stats.calls=calls;stats.entries=view.entries.length;
        stats.unchangedUpdateMs=now();
        view.refresh({hassUpdate:true});
        stats.unchangedUpdateMs=Math.round(now()-stats.unchangedUpdateMs);
        view.destroy();
        stats.pendingAfterDestroy=(view.coverQueue?.size||0)+view.activeCovers.size;
        return stats;
      },{localPlex,repeat,full,suffix:'?v=0123456789abcdef&scope=demo&snapshot='+(rotate?scenario:1),revisit});
      assert.ok(data.peakCovers>0 && data.peakCovers<=6);
      assert.equal(data.pendingAfterDestroy,0);
      assert.equal(data.duplicated,0);
      assert.equal(data.entries,repeat?600:10000);
      assert.equal(data.calls,repeat?6:revisit?1:100);
      if(repeat){
        assert.equal(data.missingAfterStop,0);
        assert.equal(data.runs.length,12);
        if(full)assert.deepEqual(data.runs.slice(0,4).map(r=>r.atClick),[24,24,24,24]);
      }
      console.log(JSON.stringify({width,scenario,peakRequests,...data}));
    }
    await page.close();
  }
}finally{
  server.close();
  await browser.close();
}
