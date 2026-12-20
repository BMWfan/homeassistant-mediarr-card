// Exercise the real preview modules without contacting an image or video provider.
import {chromium} from '../../dev/node_modules/playwright/index.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
  const page=await browser.newPage();
  const modules=['/media-library.js','/media-metadata.js','/cinema-library.js','/cinema-styles.js'];
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  let release,started;
  const requested=new Promise(resolve=>{started=resolve;});
  const stalled=new Promise(resolve=>{release=resolve;});
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='www.youtube-nocookie.com')return route.fulfill({contentType:'text/html',body:'Video fixture'});
    if(url.origin!=='http://preview.invalid')return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<main></main>'});
    if(modules.includes(url.pathname))return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('../..'+url.pathname,import.meta.url))});
    if(url.pathname==='/slow'){started();await stalled;}
    return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>'});
  });
  await page.goto('http://preview.invalid/');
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
    assert.ok(await modal.evaluate(el=>el.matches(':modal') && getComputedStyle(el,'::backdrop').backdropFilter.includes('blur')));
    const rect=await modal.boundingBox();
    assert.ok(Math.abs(rect.x+rect.width/2-width/2)<2 && Math.abs(rect.y+rect.height/2-height/2)<2);
    assert.ok(rect.width<=width && rect.height<=height);
    if(close==='Escape')await page.keyboard.press('Escape');
    if(close==='button')await modal.locator('button').click();
    if(close==='backdrop')await page.mouse.click(4,4);
    assert.equal(await modal.count(),0);
    assert.ok(await button.evaluate(el=>el.matches(':focus')));
  }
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
  console.log('PASS: modal positioning, backdrop, focus, dismissal and preview recovery');
} finally {await browser.close();}
