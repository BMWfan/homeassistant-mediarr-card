import { chromium } from '../../dev/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const bundle = await readFile(new URL('../../mediarr-card.js',import.meta.url),'utf8');
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,args:['--no-sandbox']});
const errors=[];
try {
  for(const width of [390,1024]) {
    const page=await browser.newPage({viewport:{width,height:840}});
    page.on('pageerror',err=>{errors.push(err.message); console.error(err.message);});
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
    const path='/media?keep=1&mediarr_source=plex&mediarr_entity=sensor.plex&media_type=movie&mediarr_id=12#here';
    await page.goto('http://localhost'+path);
    await page.addScriptTag({content:bundle});
    await page.evaluate(()=>{
      window.cards=[1,2].map(()=>{
        const card=document.createElement('mediarr-card');
        card.setConfig({plex_entity:'sensor.plex',library_layout:innerWidth > 800 ? 'classic' : 'cinema'});
        document.body.append(card);
        card.hass={language:'en',states:{}};
        return card;
      });
      window.refresh=()=>cards.forEach(card=>{
        card.hass={language:'en',states:{'sensor.plex':{state:'2',attributes:{data:[
          {title:'Newer series',media_type:'tv',plex_id:'24'},
          {title:'Original movie',watched:true,media_type:'movie',plex_id:'12'}
        ]}}}};
      });
      window.navigate=url=>{
        history.pushState({ha:true},'',url);
        dispatchEvent(new CustomEvent('location-changed'));
      };
    });
    const overlay=page.locator('mediarr-overlay-host');
    assert.equal(await overlay.count(),0);
    await page.evaluate(()=>refresh());
    await overlay.locator('h1').filter({hasText:'Original movie'}).first().waitFor({timeout:3000});
    assert.equal(await overlay.count(),1);
    assert.equal(page.url(),'http://localhost/media?keep=1#here');
    await page.evaluate(url=>navigate(url),path.replace('movie','tv').replace('12','24'));
    await overlay.locator('h1').filter({hasText:'Newer series'}).first().waitFor({timeout:3000});
    // A detached dialog can still have a queued close event. Finish that
    // interaction before testing a separate navigation to the same movie.
    await overlay.locator('dialog').evaluate(dialog=>{
      window.notificationDialogClosed=false;
      dialog.addEventListener('close',()=>{window.notificationDialogClosed=true;},{once:true});
    });
    await overlay.locator('.mediarr-overlay-close').click({timeout:3000});
    await page.waitForFunction(()=>window.notificationDialogClosed,null,{timeout:3000});
    await page.evaluate(()=>refresh());
    assert.equal(await overlay.count(),0);
    await page.evaluate(url=>navigate(url),path.replace('12','999'));
    assert.equal(await overlay.count(),0);
    await page.evaluate(url=>navigate(url),path);
    await overlay.locator('h1').filter({hasText:'Original movie'}).first().waitFor({timeout:3000});
    assert.equal(await overlay.count(),1);
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Notification navigation passed on phone and tablet');
} finally { await browser.close(); }
