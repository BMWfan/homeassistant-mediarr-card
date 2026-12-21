// Exercise the real preview modules without contacting an image or video provider.
import {chromium} from '../../dev/node_modules/playwright/index.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
  const page=await browser.newPage({hasTouch:true});
  const modules=['/plyr-vendor.js','/trailer-player.js','/media-library.js','/media-metadata.js','/cinema-library.js','/cinema-styles.js'];
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  // Only the YouTube API is simulated. Run the shipped Plyr code in its real sandbox.
  let fail=false,mode='normal';
  const sdk=`window.YT={Player:class {
    constructor(el,options){
      this.o=options;
      this.state=({paused:2,playing:1,buffering:3})[mode]??-1;
      this.calls=0;
      if(options.host!=='https://www.youtube-nocookie.com'||options.videoId!=='abcdefghijk')throw Error('wrong provider');
      const frame=document.createElement('iframe');
      frame.src=options.host+'/embed/'+options.videoId;
      el.appendChild(frame);
      setTimeout(()=>{
        options.events.onReady({target:this});
        if(mode==='buffering')setTimeout(()=>{
          this.state=1;
          this.o.events.onStateChange({target:this,data:1});
        },350);
      },mode==='blocked'?550:10);
    }
    getDuration(){return 120} getCurrentTime(){return 0} getPlaybackRate(){return 1}
    getAvailablePlaybackRates(){return [1]} getVideoLoadedFraction(){return 1}
    getVideoUrl(){return 'https://www.youtube.com/watch?v=abcdefghijk'}
    mute(){} unMute(){} setVolume(){} setPlaybackRate(){} seekTo(){} stopVideo(){}
    getPlayerState(){return this.state}
    playVideo(){
      document.body.dataset.calls=String(++this.calls);
      if(mode==='blocked'&&this.calls===1)return;
      document.body.dataset.played='yes';this.state=1;
      this.o.events.onStateChange({target:this,data:1});
    }
    pauseVideo(){document.body.dataset.paused='yes'}
  }};
  window.onYouTubeIframeAPIReady();`;
  let release,started,releaseNative;
  const nativeResponse=new Promise(resolve=>{releaseNative=resolve;});
  const requested=new Promise(resolve=>{started=resolve;});
  const stalled=new Promise(resolve=>{release=resolve;});
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.href==='https://www.youtube.com/iframe_api')return route.fulfill({contentType:'text/javascript',body:fail?"parent.postMessage('mediarr-trailer:failed','*')":"const mode="+JSON.stringify(mode)+";"+sdk});
    if(fail && url.hostname==='www.youtube-nocookie.com')await nativeResponse;
    if(url.hostname==='www.youtube-nocookie.com')return route.fulfill({contentType:'text/html',body:'Video fixture'});
    if(url.origin!=='https://preview.invalid')return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<main></main>'});
    if(modules.includes(url.pathname))return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('../..'+url.pathname,import.meta.url))});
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
  for(const [width,height,close] of [[1440,900,'Escape'],[390,844,'button'],[844,390,'backdrop']]){
    await page.setViewportSize({width,height});
    await button.click();
    await modal.locator('iframe').waitFor();
    await modal.evaluate(el=>Promise.all(el.getAnimations().map(anim=>anim.finished)));
    const player=modal.frameLocator('iframe');
    await player.locator('body[data-played=yes]').waitFor({timeout:2700});
    await player.locator('.startup').waitFor({state:'hidden',timeout:1500});
    assert.equal(await player.locator('body').getAttribute('data-calls'),'1');
    await modal.getByRole('status').waitFor({state:'detached',timeout:1000});
    assert.equal(await modal.locator('iframe').getAttribute('sandbox'),'allow-scripts');
    await player.locator('.plyr__controls').waitFor({timeout:4500});
    assert.ok(await player.locator('body').evaluate(()=>{try{void parent.document;return false;}catch{return true;}}));
    assert.ok(await player.locator('body').evaluate(()=>![document.baseURI,document.referrer].some(value=>value.includes('syntheticDashboard'))),'dashboard query must remain private');
    assert.ok(await player.locator('.plyr__controls svg:visible').first().evaluate(svg=>svg.getBBox().width>0),'local controls need visible icons');
    if(width===1440){
      await player.locator('.plyr').hover();
      await player.locator('.plyr:not(.plyr--hide-controls)').waitFor({timeout:1500});
      const full=player.locator('[data-plyr=fullscreen]');
      await full.click({timeout:2000});
      await page.waitForFunction(()=>!!document.fullscreenElement,null,{timeout:2000});
      await player.locator('[data-plyr=fullscreen][aria-pressed=true]').waitFor({timeout:2000});
      await page.mouse.move(width/2,height/2,{steps:5});
      await player.locator(".plyr:not(.plyr--hide-controls)").waitFor({timeout:1500});
      await full.click({timeout:2000});
      await page.waitForFunction(()=>!document.fullscreenElement,null,{timeout:2000});
    }
    assert.equal(await player.locator('.plyr').evaluate(el=>getComputedStyle(el).getPropertyValue('--plyr-color-main').trim()),'#6ce6ed');

    assert.equal(await player.locator('body').getAttribute('data-played'),'yes');
    assert.ok(await modal.evaluate(el=>el.matches(':modal') && getComputedStyle(el,'::backdrop').backdropFilter.includes('blur')));
    const rect=await modal.boundingBox();
    if(process.env.PREVIEW_SHOTS)await page.screenshot({path:process.env.PREVIEW_SHOTS+width+'.png'});
    assert.ok(Math.abs(rect.x+rect.width/2-width/2)<2 && Math.abs(rect.y+rect.height/2-height/2)<2);
    assert.ok(rect.width<=width && rect.height<=height);
    assert.ok(rect.width<=width*.85+1 && Math.abs(rect.width/rect.height-16/9)<.02);
    const bar=player.locator('.plyr__controls');
    await bar.locator('[data-plyr=play]').focus();
    assert.ok(await bar.evaluate(el=>getComputedStyle(el).backdropFilter.includes('blur') && el.scrollWidth<=el.clientWidth+1));
    {
      await page.mouse.move(width/2+5,height/2,{steps:4});
      await page.waitForFunction(()=>!document.querySelector('main').shadowRoot.querySelector('.trailer-idle'),null,{timeout:1500});
      await page.waitForFunction(()=>document.querySelector('main').shadowRoot.querySelector('.trailer-idle'),null,{timeout:4500});
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('main').shadowRoot.querySelector('header')).opacity==='0',null,{timeout:1000});
      await bar.evaluate(el=>Promise.all(el.getAnimations().map(anim=>anim.finished)));
      assert.equal(await modal.locator('header').evaluate(el=>getComputedStyle(el).opacity),'0');
      assert.equal(await bar.evaluate(el=>getComputedStyle(el).opacity),'0');
      if(width===390)await page.touchscreen.tap(width/2,height/2);
      else if(width===844)await page.keyboard.press('Tab');
      else await page.mouse.move(width/2+30,height/2);
      await page.waitForFunction(()=>!document.querySelector('main').shadowRoot.querySelector('.trailer-idle'),null,{timeout:1500});
    }
    if(close==='Escape')await page.keyboard.press('Escape');
    if(close==='button')await modal.locator('button').click();
    if(close==='backdrop')await page.mouse.click(4,4);
    assert.equal(await modal.count(),0,'synchronous dialog removal');
    assert.equal(await page.locator('iframe').count(),0,'synchronous playback teardown');
    await page.locator('.cinema-trailer-exit').waitFor({state:'detached',timeout:1000});
    assert.ok(await button.evaluate(el=>el.matches(':focus')));
  }
  for(mode of ['blocked','paused']){
    await button.click();
    const player=modal.frameLocator('iframe');
    if(mode==='blocked')await modal.getByRole('status').waitFor({timeout:1200});
    const play=player.getByRole('button',{name:'Trailer starten',exact:true});
    await play.waitFor({timeout:3000});
    await modal.getByRole('status').waitFor({state:'detached',timeout:1200});
    assert.equal(await player.locator('body').getAttribute('data-calls'),mode==='paused'?null:'1');
    assert.equal(await player.locator('body').getAttribute('data-played'),null);
    if(mode==='blocked')await play.tap();
    else await play.press('Enter');
    await player.locator('body[data-played=yes]').waitFor({timeout:1500});
    await play.waitFor({state:'hidden',timeout:1200});
    await modal.locator('button').click();
    assert.equal(await modal.count(),0);
  }
  for(mode of ['playing','buffering']){
    await button.click();
    const player=modal.frameLocator('iframe');
    await player.locator('.plyr__controls').waitFor({timeout:3000});
    await player.locator('.startup').waitFor({state:'hidden',timeout:1500});
    assert.equal(await player.locator('body').getAttribute('data-calls'),null,'never restart a playing or buffering video');
    await modal.locator('button').click();
    assert.equal(await modal.count(),0);
  }
  fail=true;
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
  assert.deepEqual(errors,[]);
  console.log('PASS: trailer startup, blocked autoplay, provider states, focus, dismissal and preview recovery');
} finally {await browser.close();}
