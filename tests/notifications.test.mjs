import test from 'node:test';
import assert from 'node:assert/strict';
import {collectMediaLibrary,matchMediaLink} from '../media-library.js';

const row = id => ({title:'Same',year:2020,plex_id:id,media_type:'movie'});
const entries = collectMediaLibrary({plex_entity:'sensor.plex'}, {states:{
  'sensor.plex':{state:'2',attributes:{data:[row('12'),row('13')]}}
}});
const route = 'mediarr_source=plex&mediarr_entity=sensor.plex&media_type=movie&mediarr_id=12';
const match = (query,list=entries) => matchMediaLink(list,new URLSearchParams(query));

test('identical titles remain distinct and links require exact server and type',()=>{
  assert.equal(entries.length,2);
  assert.equal(match(route).entry.item.plex_id,'12');
  for(const query of [route+'&mediarr_id=13',route+'&tmdb_id=1',route.replace('movie','tv'),
    route.replace('sensor.plex','sensor.other'),route.replace('plex','javascript:'),
    route.replace('12','0'),route.replace('12','12.0'),route.replace('12','999'),'title=Same']) {
    assert.equal(match(query),null);
  }
  assert.equal(match(route,[...entries,...entries]),null);
});
test('TMDB links require a typed unique identity',()=>{
  const rows = ['tv','movie'].map(kind=>({kind,ids:{tmdb:'12'}}));
  assert.equal(match('tmdb_id=12&media_type=tv',rows).entry.kind,'tv');
  assert.equal(match('tmdb_id=12',rows),null);
});
