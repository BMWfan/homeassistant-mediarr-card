// Exercise the real preview modules without contacting an image or video provider.
import {chromium} from '../../dev/node_modules/playwright/index.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
  const page=await browser.newPage({hasTouch:true});
  const modules=['/trailer-player.js','/media-library.js','/media-metadata.js','/cinema-library.js','/cinema-styles.js'];
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const embeds=[],unexpected=[];
  let delay=false,release,started,releaseNative;
  const nativeResponse=new Promise(resolve=>{releaseNative=resolve;});
  const requested=new Promise(resolve=>{started=resolve;});
  const stalled=new Promise(resolve=>{release=resolve;});
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin==='https://www.youtube-nocookie.com' && url.pathname==='/embed/abcdefghijk'){
      embeds.push(url);
      if(delay)await nativeResponse;
      return route.fulfill({contentType:'text/html',body:`<body style="display:grid;place-items:center;height:100vh;margin:0">
        <button onclick="document.fullscreenElement?document.exitFullscreen():document.body.requestFullscreen()">Fullscreen</button>`});
    }
    if(url.pathname==='/iframe_api'||url.origin!=='https://preview.invalid')unexpected.push(url.origin+url.pathname);
    if(url.origin!=='https://preview.invalid')return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<main></main>'});
    if(modules.includes(url.pathname))return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('../..'+url.pathname,import.meta.url))});
    if(url.pathname==='/bad-cover')return route.fulfill({status:404,body:''});
    if(url.pathname==='/slow'){started();await stalled;}
    return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>'});
  });
  await page.goto('https://preview.invalid/?syntheticDashboard=1');
  await page.evaluate(async()=>{
    const {CinemaLibraryView}=await import('/cinema-library.js');
    const {cinemaStyles}=await import('/cinema-styles.js');
    const shell=document.querySelector('main').attachShadow({mode:'open'});
    shell.innerHTML='<style>'+cinemaStyles+'</style><button>Trailer</button><div class="cinema-hero-backdrop"></div>';
    const view=Object.create(CinemaLibraryView.prototype);
    Object.assign(view,{shell,label:de=>de});
    const opener=shell.querySelector('button');
    opener.onclick=()=>view.showTrailer({title:'Die Odyssee'},'https://www.youtube.com/watch?v=abcdefghijk',opener);
  });
  const button=page.getByRole('button',{name:'Trailer',exact:true});
  const modal=page.locator('.cinema-trailer-window');
  for(const [width,height,close] of [[1440,900,'Escape'],[1920,1080,'button'],[390,844,'button'],[844,390,'backdrop']]){
    await page.setViewportSize({width,height});
    const before=embeds.length;
    const direct=page.waitForRequest(r=>r.url().startsWith('https://www.youtube-nocookie.com/embed/'),{timeout:2500});
    await button.click();
    const request=await direct;
    assert.equal(request.isNavigationRequest(),true);
    assert.ok(!request.headers().referer?.includes('syntheticDashboard'));
    const frame=modal.locator('iframe');
    await frame.waitFor();
    assert.equal(await frame.getAttribute('srcdoc'),null);
    assert.equal(await frame.getAttribute('src'),request.url());
    assert.match(await frame.getAttribute('allow'),/autoplay/);
    assert.equal(await frame.getAttribute('referrerpolicy'),'strict-origin-when-cross-origin');
    await modal.getByRole('status').waitFor({state:'detached',timeout:2500});
    assert.equal(embeds.length,before+1);
    for(const key of ['autoplay','playsinline'])assert.equal(embeds.at(-1).searchParams.get(key),'1');
    assert.deepEqual(unexpected,[]);
    const video=modal.frameLocator('iframe');
    await video.getByRole('button').waitFor({timeout:2000});
    assert.ok(await video.locator('body').evaluate(()=>{try{void parent.document;return false;}catch{return true;}}));
    await modal.evaluate(el=>Promise.all(el.getAnimations().map(anim=>anim.finished)));
    assert.ok(await modal.evaluate(el=>el.matches(':modal') && getComputedStyle(el,'::backdrop').backdropFilter.includes('blur(8px)')));
    assert.equal(await modal.evaluate(el=>getComputedStyle(el,'::backdrop').backgroundColor),'rgba(211, 231, 247, 0.04)');
    assert.equal(await modal.locator('strong').innerText(),'Die Odyssee');
    const rect=await modal.boundingBox();
    assert.ok(Math.abs(rect.x+rect.width/2-width/2)<2 && Math.abs(rect.y+rect.height/2-height/2)<2);
    const player=await frame.boundingBox();
    const header=await modal.locator('header').boundingBox();
    assert.ok(rect.width<=width*.85+1 && rect.height<=height*.78+1);
    if(width>=800)assert.ok(rect.width<=Math.min(width*.68,1080)+1);
    if(width===390)assert.ok(rect.width>=width*.84);
    assert.ok(header.height>=44 && header.y+header.height<=player.y+.5);
    assert.ok(player.x>rect.x && player.y+player.height<rect.y+rect.height);
    assert.ok(player.height>=200);
    assert.ok(Math.abs(player.height-Math.max(200,player.width/(16/9)))<1);
    assert.ok(await modal.evaluate(el=>getComputedStyle(el).boxShadow!=='none'));
    if(width===1440){
      const full=video.getByRole('button');
      await full.click();
      await page.waitForFunction(()=>!!document.fullscreenElement,null,{timeout:2000});
      await video.locator('body:fullscreen').waitFor({timeout:2000});
      await page.waitForFunction(()=>document.querySelector('main').shadowRoot.querySelector('iframe').getBoundingClientRect().width===innerWidth,null,{timeout:2000});
      await full.click();
      await page.waitForFunction(()=>!document.fullscreenElement,null,{timeout:2000});
      await video.locator('body:fullscreen').waitFor({state:'detached',timeout:2000});
    }
    if(close==='Escape'){
      await page.waitForFunction(()=>document.querySelector('main').shadowRoot.activeElement?.matches('.cinema-trailer-close'),null,{timeout:1500});
      await page.keyboard.press('Escape');
      await modal.waitFor({state:'detached',timeout:1200});
    }
    if(close==='button')await modal.locator('button').tap();
    if(close==='backdrop')await page.mouse.click(4,4);
    assert.equal(await modal.count(),0,'synchronous dialog removal');
    assert.equal(await page.locator('iframe').count(),0,'synchronous playback teardown');
    await page.locator('.cinema-trailer-exit').waitFor({state:'detached',timeout:1000});
    assert.ok(await button.evaluate(el=>el.matches(':focus')));
  }
  delay=true;
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:1280,height:768});
  await button.click();
  await modal.waitFor({timeout:2000});
  await modal.locator('iframe:not([sandbox])').waitFor({timeout:3000});
  const loading=modal.getByRole('status');
  assert.equal(await loading.count(),1,'dialog must retain feedback while the native frame is pending');
  assert.ok(await loading.isVisible());
  assert.ok(await loading.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return el.getRootNode().elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)===el;
  }),'feedback must be in front of the pending frame');
  await modal.locator('button').click();
  assert.equal(await loading.count(),0);
  await button.click();
  await modal.locator('iframe:not([sandbox])').waitFor({timeout:3000});
  assert.ok(await loading.isVisible());
  releaseNative();
  await loading.waitFor({state:'detached',timeout:3000});
  assert.match(await modal.locator('iframe').getAttribute('src'),/^https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefghijk/);
  await modal.locator('button').click();
  assert.equal(await modal.count(),0,'reduced motion closes immediately');
  assert.equal(await page.locator('.cinema-trailer-exit').count(),0);
  const result=page.evaluate(async()=>{
    const {prepareMediaPreview,setMediaBackdrop}=await import('/media-library.js');
    const target=document.querySelector('main').shadowRoot.querySelector('.cinema-hero-backdrop');
    const entry={key:'film',banner:'/slow',poster:'/poster'},card={};
    target.style.backgroundImage='url("/previous")';
    const url=await prepareMediaPreview(card,entry,()=>true);
    setMediaBackdrop(target,entry,card,url);
    return target.style.backgroundImage;
  });
  await requested;
  await page.waitForTimeout(5200);
  assert.match(await page.locator('.cinema-hero-backdrop').evaluate(el=>el.style.backgroundImage),/previous/);
  release();
  assert.match(await result,/slow/);
  assert.deepEqual(unexpected,[]);
  // Drive native touch input over an overflowing rail, then switch to mouse and keyboard.
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(async()=>{
    const {CinemaLibraryView}=await import('/cinema-library.js');
    const root=document.querySelector('main').shadowRoot;
    const home=document.createElement('div');
    home.className='cinema-home';
    root.append(home);
    const entries=Array.from({length:10},(_,i)=>({key:String(i),title:'Title '+i,item:{},stage:'ready',refs:[]}));
    const view=Object.assign(Object.create(CinemaLibraryView.prototype),{
      home,entries,railLimits:{},heroKey:'0',card:{},input:{value:''},label:(_,en)=>en,
      render(){
        home.querySelector('output').textContent=this.heroKey;
        this.bindPosters();
      },
      openDetails(key){home.dataset.opened=key;this.selectTouchPoster(null);}
    });
    home.innerHTML='<output></output>'+view.rail('library',entries);
    view.render();
  });
  const home=page.locator('.cinema-home');
  const posters=home.locator('.cinema-poster');
  const first=posters.first(),second=posters.nth(1);
  const ring=poster=>poster.locator('.cinema-poster-art').evaluate(el=>getComputedStyle(el).boxShadow);
  const opened=()=>home.getAttribute('data-opened');
  await first.tap();
  assert.equal(await opened(),null);
  assert.equal(await first.getAttribute('aria-current'),'true');
  await second.tap();
  assert.equal(await home.locator('output').textContent(),'1');
  assert.equal(await home.locator('[aria-current]').count(),1);
  assert.equal(await opened(),null);
  const selectedRing=await ring(second);
  assert.match(selectedRing,/rgb\(43, 214, 228\).*2px/);
  const rail=home.locator('.cinema-rail');
  const {x,y,width}=await rail.boundingBox();
  const cdp=await page.context().newCDPSession(page);
  const drag=(type,offset)=>cdp.send('Input.dispatchTouchEvent',{type,
    touchPoints:type==='touchEnd'?[]:[{x:x+width-offset,y:y+45}]});
  await drag('touchStart',40);
  for(const offset of [75,120,165,210])await drag('touchMove',offset);
  await drag('touchEnd');
  await cdp.detach();
  await page.waitForFunction(()=>document.querySelector('main').shadowRoot.querySelector('.cinema-rail').scrollLeft>0,null,{timeout:2000});
  assert.equal(await opened(),null);
  assert.equal(await second.getAttribute('aria-current'),'true');
  await second.tap();
  assert.equal(await opened(),'1');
  assert.equal(await home.locator('[aria-current]').count(),0);
  await first.hover();
  await page.waitForFunction(()=>document.querySelector('main').shadowRoot.querySelector('output').textContent==='0',null,{timeout:2000});
  assert.equal(await ring(first),selectedRing);
  await first.click();
  assert.equal(await opened(),'0');
  await second.press('Enter');
  assert.equal(await opened(),'1');
  // Delayed local poster responses, including the library image URL shape.
  const posterRequests=[];
  await page.route('https://preview.invalid/api/mediarr/library_image/**',async route=>{
    posterRequests.push(new URL(route.request().url()).pathname);
    await new Promise(resolve=>setTimeout(resolve,300));
    await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"/>'});
  });
  for(const [width,ahead] of [[390,10],[1440,17]]){
    await page.setViewportSize({width,height:820});
    await page.evaluate(async width=>{
      const {CinemaLibraryView}=await import('/cinema-library.js');
      const home=document.querySelector('main').shadowRoot.querySelector('.cinema-home');
      const entries=Array.from({length:60},(_,i)=>({key:String(i),title:'Title '+i,item:{},stage:'ready',refs:[],ids:{},
        poster:'/api/mediarr/library_image/rail'+width+'/'+i,banner:'/api/mediarr/library_image/rail'+width+'/'+i+'/art'}));
      const view=Object.assign(Object.create(CinemaLibraryView.prototype),{home,entries,railLimits:{},card:{},label:(_,en)=>en});
      home.innerHTML=view.rail('library',entries)+'<div style="height:6000px"></div>'+view.rail('trending',entries.map(e=>({...e,poster:e.poster+'-far'})));
      home.view=view;
      window.scrollTo(0,0);
      view.bindImages(home);
    },width);
    await page.waitForFunction(i=>document.querySelector('main').shadowRoot.querySelector('.cinema-rail').querySelectorAll('img')[i].naturalWidth>0,ahead,{timeout:3500});
    const requests=posterRequests.filter(path=>path.includes('/rail'+width+'/'));
    const next=requests.findIndex(path=>path.endsWith('/24'));
    const nearby=requests.findIndex(path=>path.endsWith('/'+ahead));
    assert.ok(nearby>=0 && (next<0 || next>nearby),'nearby covers before next page');
    assert.ok(!requests.some(path=>path.endsWith('-far')||path.endsWith('/23')||
      Number(path.split('/').pop())>=96),'bounded next page only');
    assert.ok(posterRequests.some(path=>path.endsWith('/0/art')));
    assert.ok(!posterRequests.some(path=>path.endsWith('/10/art')||path.endsWith('/23/art')),'offscreen banners remain idle');
    await home.locator('.cinema-rail').first().evaluate(el=>{el.scrollLeft=el.scrollWidth;});
    await page.waitForFunction(()=>document.querySelector('main').shadowRoot.querySelector('.cinema-rail').querySelectorAll('img')[23].naturalWidth>0,null,{timeout:3500});
    await home.evaluate(el=>{
      el.view.stopPosterLoading();
      Object.defineProperty(navigator.connection,'saveData',{value:true,configurable:true});
      el.view.bindImages(el);
      delete navigator.connection.saveData;
      if(el.view.railObserver || el.view.bannerObserver || el.view.posterObservers.size)throw Error('unexpected poster preloading');
      el.replaceChildren();
    });
    posterRequests.length=0;
  }
  await home.evaluate(el=>{
    const view=el.view;
    el.innerHTML='<span class="mediarr-search-status"></span><div class="library-results"></div>';
    Object.assign(view,{input:{value:'Title'},catalog:[],shell:el,results:el.querySelector('.library-results'),
      searchStatus:{},moreButton:{},localLimit:60});
    for(const entry of view.entries){
      entry.poster='/api/mediarr/library_image/results/'+entry.key;
      entry.banner=entry.poster+'/art';
    }
    view.renderSearch();
  });
  const resultImages=home.locator('.cinema-result-poster img');
  assert.equal(await resultImages.count(),60);
  await page.waitForFunction(()=>document.querySelector('main').shadowRoot.querySelector('.cinema-result-poster img').naturalWidth>0,null,{timeout:3500});
  assert.equal(await resultImages.first().getAttribute('fetchpriority'),'high');
  assert.ok(posterRequests.length>0 && posterRequests.length<60);
  assert.ok(!posterRequests.some(path=>path.endsWith('/art')));
  await home.evaluate(el=>{el.view.input.value='Title 59';el.view.renderSearch();});
  assert.equal(await resultImages.count(),1);
  await page.waitForFunction(()=>document.querySelector('main').shadowRoot.querySelector('.cinema-result-poster img').naturalWidth>0,null,{timeout:3500});
  assert.ok(posterRequests.some(path=>path.endsWith('/results/59')));
  // The same title can have different artwork in the sensor and full library.
  const firstPaint=await page.evaluate(async()=>{
    const {CinemaLibraryView}=await import('/cinema-library.js');
    const start=(warm=false,paged=false,art={})=>{
      const card=document.createElement('section');
      document.body.append(card);
      card.innerHTML='<div class="card-content"><div></div></div>';
      card.content=card.querySelector('.card-content div');
      const item={media_type:'movie',tmdb_id:42,title:'Orbit',poster:'/sensor-en.svg',banner:'/banner.svg',watched:false,...art};
      card._mediaLabel=de=>de;
      card.config={plex_entity:'sensor.plex'};
      let respond;
      const library=new Promise(resolve=>{respond=resolve;});
      card._hass={language:'de',states:{'sensor.plex':{state:'1',attributes:{data:[item]}}},
        callWS:async req=>req.type!=='mediarr/library'?{}:
          paged&&req.page===1?{revision:paged==='pinned'?'v1':undefined,total_pages:2,groups:{plex:[{...item,title:'First',tmdb_id:43,poster:'/first.svg'}]}}:library};
      const groups={plex:[{...item,poster:'/library-de.svg',banner:'/library-art.svg'}]};
      if(warm)card._fullLibraryState={groups,loaded:true};
      const view=new CinemaLibraryView(card);
      const poster=title=>card.querySelector('.cinema-poster[aria-label="'+title+'"] img')?.getAttribute('src');
      const cover=()=>poster('Orbit');
      view.mount();
      return {
        cover,card,view,poster,
        finish:async(fail=false)=>{
          respond(fail?{}:{total_pages:paged?2:1,complete:true,groups});
          await card._fullLibraryState.activeLoad;
          const src=cover();
          view.destroy();card.remove();
          return src;
        }
      };
    };
    const prefix='/local/mediarr/cache/plex_0123456789abcdef_42_';
    const poster=prefix+'poster_0123456789abcdef.jpg';
    const banner=prefix+'backdrop_fedcba9876543210.jpg';
    const instant=start(false,true,{poster,banner});
    if(instant.cover()!==poster || instant.view.home.hidden)throw Error('versioned cover blocked on mount');
    const image=instant.card.querySelector('[aria-label="Orbit"] img');
    if(image.fetchPriority!=='high')throw Error('first poster priority');
    await image.decode();
    const painted=()=>instant.card.querySelector('.cinema-hero-backdrop')?.style.backgroundImage.includes(banner);
    for(let i=0;i<60&&!painted();i++)await new Promise(resolve=>setTimeout(resolve,16));
    if(!painted()||instant.cover()!==poster)throw Error('versioned artwork missing during pagination');
    if(await instant.finish()!=='/library-de.svg')throw Error('updated library revision ignored');
    const mixed=start(false,false,{poster});
    if(mixed.cover()!==poster || mixed.card._backdropImages?.has('/banner.svg'))throw Error('unconfirmed banner');
    await mixed.finish();
    const secondPage=async fail=>{
      const pending=start(false,true);
      await new Promise(resolve=>setTimeout(resolve,30));
      const first=pending.poster('First'), interim=pending.cover();
      return [first,interim,await pending.finish(fail)];
    };
    const pinned=start(false,'pinned');
    await new Promise(resolve=>setTimeout(resolve,30));
    if(pinned.poster('First') || pinned.card._fullLibraryState.groups)throw Error('interim pinned row exposed');
    if(await pinned.finish()!=='/library-de.svg')throw Error('final pinned cover missing');
    const delayed=await secondPage(false), interrupted=await secondPage(true);
    const cold=start();
    const before=cold.cover();
    await new Promise(resolve=>setTimeout(resolve,200));
    const during=cold.cover();
    const after=await cold.finish();
    const warm=start(true);
    const cached=warm.cover();
    await warm.finish();
    const failed=await start().finish(true);
    const slow=start();
    await new Promise(resolve=>setTimeout(resolve,750));
    const slowTitle=slow.card.querySelector('.cinema-poster strong')?.textContent;
    const fallback=slow.cover();
    const recovered=await slow.finish();
    const searching=start();
    searching.view.input.value='Orbit';
    searching.view.render();
    const searchable=!!searching.card.querySelector('.cinema-search-result');
    await searching.finish();
    return {delayed,interrupted,before,during,after,cached,failed,slowTitle,fallback,recovered,searchable};
  });
  assert.deepEqual(firstPaint,{delayed:['/first.svg',undefined,'/library-de.svg'],
    interrupted:['/first.svg',undefined,'/sensor-en.svg'],before:undefined,during:undefined,after:'/library-de.svg',
    cached:'/library-de.svg',failed:'/sensor-en.svg',slowTitle:'Orbit',fallback:undefined,
    recovered:'/library-de.svg',searchable:true});
  await home.evaluate(async el=>{
    const view=el.view;
    view.prepareNextPosters('library',['/bad-cover']);
    const failed=view.nextImages.get('library').get('/bad-cover');
    view.prepareNextPosters('library',['/bad-cover']);
    // Speculative loads now wait for the viewport batch to settle.
    for(let i=0;i<120&&!failed.src;i++)await new Promise(resolve=>requestAnimationFrame(resolve));
    if(!failed.src)throw Error('deferred preload never started');
    await failed.decode().catch(()=>{});
    if(view.nextImages.get('library').size)throw Error('failed image retained after observer restart');
    Object.defineProperty(navigator.connection,'saveData',{value:true,configurable:true});
    view.prepareNextPosters('library',['/unused.svg']);
    delete navigator.connection.saveData;
    if(view.nextImages.has('library'))throw Error('data saver enabled during preload');
  });
  // Same image, renewed grant. Failed nodes must use the new source immediately.
  await page.route('https://preview.invalid/api/mediarr/library_image/grant/**',route=>
    route.request().url().endsWith('expired') ? route.fulfill({status:403,body:''}) :
      route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"/>'}));
  await home.evaluate(el=>{
    const view=el.view;
    view.input.value='Title 59';
    view.entries.find(e=>e.key==='59').poster='/api/mediarr/library_image/grant/59?v=1&authSig=expired';
    view.renderSearch();
  });
  await home.locator('.cinema-result-poster img[hidden]').waitFor({state:'attached'});
  await home.evaluate(el=>{
    const view=el.view;
    view.entries.find(e=>e.key==='59').poster='/api/mediarr/library_image/grant/59?v=1&authSig=renewed';
    view.renderSearch();
  });
  await page.waitForFunction(()=>document.querySelector('main').shadowRoot.querySelector('.cinema-result-poster img').naturalWidth>0,null,{timeout:3500});
  assert.match(await resultImages.first().getAttribute('src'),/renewed$/);
  // The next screenful should already have pixels when the user expands.
  for(const width of [390,1440]){
    await page.setViewportSize({width,height:820});
    await page.evaluate(async()=>{
      const {CinemaLibraryView}=await import('/cinema-library.js');
      const card=document.createElement('section');
      card.id='expand';
      card.className='mediarr-cinema';
      document.querySelector('main').shadowRoot.append(card);
      card.innerHTML='<div class="card-content"><div></div></div>';
      card.content=card.querySelector('.card-content div');
      card._mediaLabel=de=>de;
      card.config={};
      const groups={plex:Array.from({length:180},(_,i)=>({media_type:'movie',tmdb_id:i+1,
        title:'Movie '+String(i).padStart(2,'0'),poster:'/api/mediarr/library_image/more/'+i,
        banner:'/film.svg',watched:false}))};
      card._fullLibraryState={groups,loaded:true};
      card._hass={language:'de',states:{},callWS:async req=>req.type==='mediarr/library'?{total_pages:1,complete:true,groups}:{}};
      const view=card.view=new CinemaLibraryView(card);
      view.mount();
      await card._fullLibraryState.activeLoad;
    });
    const card=page.locator('#expand');
    const rail=card.locator('[data-rail="library"]');
    await rail.scrollIntoViewIfNeeded();
    const prepared=async (group,count)=>page.waitForFunction(({group,count})=>{
      const el=document.querySelector('main').shadowRoot.querySelector('#expand');
      const images=el.view.nextImages?.get(group);
      return images?.size===count && [...images.values()].every(img=>img.naturalWidth>0);
    },{group,count},{timeout:18000});
    await prepared('library',72);
    // Two quick forward steps trigger the fourth page even after a long pause.
    for(let i=0;i<2;i++){
      await rail.evaluate(node=>{node.scrollLeft+=node.clientWidth*.8;});
      await page.waitForTimeout(70);
    }
    await prepared('library',96);
    const original=await card.evaluateHandle(el=>[...el.view.nextImages.get('library').values()]);
    for(let step=0;step<4;step++){
      await rail.evaluate(node=>{node.scrollLeft=node.scrollWidth;});
      await page.waitForTimeout(65);
      const result=await card.evaluate((el,{original,step})=>{
        const offset=24*(step+1);
        el.querySelector('[data-more="library"]').click();
        const nodes=el.querySelectorAll('[data-rail="library"] .cinema-poster-art img');
        return original.slice(step*24,step*24+24).filter((img,i)=>
          nodes[offset+i]===img && img.complete && img.naturalWidth>0).length;
      },{original,step});
      assert.equal(result,24,'reused row '+step+' at '+width);
    }
    await original.dispose();
    // Four expansions leave exactly 60 more titles. Never fetch past the end.
    await prepared('library',60);
    await card.evaluate(el=>{el.view.input.value='Movie';el.view.render();});
    await card.locator('.library-load-more').scrollIntoViewIfNeeded();
    await prepared('search',width===390?8:16);
    assert.ok(await card.evaluate(el=>{
      const images=[...el.view.nextImages.get('search').values()];
      el.querySelector('.library-load-more').click();
      const nodes=el.querySelectorAll('.cinema-result-poster img');
      return images.every((img,i)=>nodes[60+i]===img && img.complete && img.naturalWidth>0);
    }),'ready on search click '+width);
    await card.evaluate(el=>{el.view.destroy();el.remove();});
  }
  // Drive the real hero and poster handlers with different text and action counts.
  await page.evaluate(async()=>{
    const {CinemaLibraryView}=await import('/cinema-library.js');
    const {cinemaStyles}=await import('/cinema-styles.js');
    const root=document.querySelector('main').shadowRoot;
    root.innerHTML='<style>'+cinemaStyles+'</style><div class="mediarr-cinema"><div class="cinema-home"></div></div>';
    const home=root.querySelector('.cinema-home');
    const entries=['Orbit','Die unglaubliche Reise durch die vergessenen Welten am Ende des Universums','X'.repeat(160)].map((title,i)=>({
      title,key:String(i),year:'2026',stage:'ready',kind:'movie',watched:false,
      summary:i?'Zwischen Welten und Sternen. '.repeat(24):'Ein kurzer Film.',
      refs:i?[{provider:'plex',item:{library_key:'movie'}}]:[],
      item:i?{runtime:145,genres:['Science Fiction','Dokumentation'],trailer:{url:'/test'}}:{}
    }));
    const view=Object.assign(Object.create(CinemaLibraryView.prototype),{
      home,entries,heroKey:'0',card:{_hass:{}},input:{value:''},railLimits:{},label:de=>de,
      playbackPlayers:[],render(){home.querySelector('.cinema-hero').outerHTML=this.heroMarkup(entries[this.heroKey]);}
    });
    home.innerHTML=view.heroMarkup(entries[0])+view.rail('library',entries);
    view.bindPosters();
  });
  const measure=()=>home.evaluate(el=>{
    const rect=selector=>el.querySelector(selector).getBoundingClientRect();
    const actions=rect('.cinema-hero-actions');
    const railTop=rect('.cinema-rail').top;
    return {railTop,actionsTop:actions.top,fit:actions.bottom<=railTop &&
      [...el.querySelectorAll('.cinema-hero-actions button')].every(button=>{
        const b=button.getBoundingClientRect();
        return b.right<=innerWidth && b.bottom<=railTop && button.scrollWidth<=button.clientWidth+1;
      })};
  });
  for(const width of [1920,1440,1024,720,390,360,320]){
    await page.setViewportSize({width,height:950});
    const positions=[];
    for(const i of [0,1,2]){
      const poster=home.locator('.cinema-poster').nth(i);
      if(width<=390)await poster.tap();
      else if(width===720)await poster.focus();
      else await poster.hover();
      await page.waitForFunction(i=>{
        const home=document.querySelector('main').shadowRoot.querySelector('.cinema-home');
        return home.querySelector('h1').textContent===home.querySelectorAll('.cinema-poster strong')[i].textContent;
      },i,{timeout:2000});
      positions.push(await measure());
    }
    for(const pos of positions){
      assert.ok(pos.fit,'all controls reachable at '+width);
      assert.equal(pos.railTop,positions[0].railTop,'stable rail at '+width);
      assert.equal(pos.actionsTop,positions[0].actionsTop,'stable controls at '+width);
    }
  }
  // Feed a failing versioned poster to the real retry handler. The timing
  // snippet must only emit measurements, even with query data in the URL.
  const timings=await readFile(new URL('../../dev/artwork-timings.js',import.meta.url),'utf8');
  const trace=[];
  page.on('console',message=>{if(message.text().startsWith('[{'))trace.push(message.text());});
  await page.route('**/local/mediarr/cache/plex_1234567890abcdef_80001_*.jpg',route=>route.fulfill({status:404}));
  await page.addScriptTag({content:'{const setTimeout=fn=>{window.finishTrace=fn;};'+timings+'\n}'});
  await page.evaluate(async()=>{
    const {CinemaLibraryView}=await import('/cinema-library.js');
    for(const type of ['poster','backdrop']){
      const local='/local/mediarr/cache/plex_1234567890abcdef_80001_'+type+'_1111111111111111.jpg';
      const remote='/api/mediarr/library_image/0/80001'+(type==='poster'?'':'/art')+'?v=1111111111111111&scope=private-fixture';
      const root=document.createElement('div'),image=new Image();
      root.append(image);
      document.body.append(root);
      const view=Object.assign(Object.create(CinemaLibraryView.prototype),{localArtwork:new Map([[local,remote]])});
      view.bindImages(root);
      image.src=local;
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('missing image timeout')),4000);
        image.addEventListener('load',()=>{clearTimeout(timer);resolve();},{once:true});
      });
      if(image.getAttribute('src')!==remote || image.hidden || !image.naturalWidth)throw Error('missing image recovery');
      root.remove();
    }
  });
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.evaluate(()=>window.finishTrace());

  assert.equal(trace.length,1);
  assert.doesNotMatch(trace[0],/80001|private-fixture|https?:|cache\/|library_image/);
  const rows=JSON.parse(trace[0]);
  assert.ok(rows.some(row=>row.source==='library'&&row.type==='banner'));
  assert.ok(rows.some(row=>row.source==='sensor'&&row.type==='cover'));
  assert.ok(rows.some(row=>row.source==='library'&&row.type==='cover'));
  assert.deepEqual(errors,[]);
  console.log('PASS: direct navigation, no SDK, responsive modal, fullscreen, focus, dismissal, delayed load, preview recovery, first artwork and stationary poster rails');
} finally {await browser.close();}
