import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync(new URL('../dev/artwork-timings.js',import.meta.url),'utf8');

function simulate(mode) {
  let now=0,visibility,click,frame,end,output;
  const slots=['secret1','secret2','offscreen'].map((selectKey,i)=>({
    dataset:{selectKey},getBoundingClientRect:()=>({width:100,left:i*100,right:i*100+100}),
    querySelector:()=>i===0||mode==='complete'&&now>=700?{complete:true,naturalWidth:120}:null,
  }));
  const rail={isConnected:true,querySelectorAll:()=>slots,getBoundingClientRect:()=>({width:200,left:0,right:200})};
  const document={querySelector:s=>s.includes('data-rail')?rail:null,querySelectorAll:()=>[],
    addEventListener(type,fn){if(type==='click')click=fn;else visibility=fn;},
    removeEventListener(type){if(type==='click')click=null;else visibility=null;}};
  vm.runInNewContext(script,{document,innerWidth:800,performance:{now:()=>now},
    requestAnimationFrame:fn=>frame=fn,cancelAnimationFrame:()=>frame=null,
    setTimeout:fn=>end=fn,clearTimeout(){},PerformanceObserver:class{observe(){} disconnect(){}},
    console:{table(){},log:value=>{if(value.startsWith('{'))output=value;}}});
  now=50;click();now=150;frame();
  if(mode==='interrupted')rail.isConnected=false;
  if(mode==='changed') slots[1].dataset.selectKey='different';
  if(mode==='hidden'){document.hidden=true;visibility();document.hidden=false;}
  now=700;frame?.();end();
  assert.equal(visibility,null);
  assert.equal(click,null);
  assert.equal(frame,null);
  assert.doesNotMatch(output,/secret|different|offscreen/);
  return JSON.parse(output).row;
}

test('row timing includes click, rail creation and late queued cover',()=>{
  assert.deepEqual(simulate('complete'),{status:'complete',count:2,ready:2,start:'last_click',
    railMs:100,firstMs:100,rowMs:650,afterRailMs:550});
});
test('missing or replaced slots cannot report success',()=>{
  assert.equal(simulate('hidden').status,'interrupted');
  for(const mode of ['incomplete','changed','interrupted']) {
    const row=simulate(mode);
    assert.equal(row.status,mode);
    assert.equal(row.rowMs,undefined);
  }
});
