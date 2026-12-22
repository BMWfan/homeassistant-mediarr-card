import test from 'node:test';
import assert from 'node:assert/strict';
import {CinemaLibraryView,curatedCinemaEntries} from '../cinema-library.js';
import {seriesEpisodeLabel} from '../media-library.js';
const entry=(key,extra={})=>({key,title:key,stage:'ready',kind:'movie',watched:false,item:{added:1,genres:['Thriller']},refs:[{provider:'plex',item:{}}],...extra});
test('unwatched series depend on episodes after current progress, not old season gaps',()=>{
 const caughtUp=entry('old gap',{kind:'tv',item:{episode_progress:{available:true,started:true,unwatched_count:0,ranges:[]}}});
 const newEpisodes=entry('current',{kind:'tv',item:{episode_progress:{available:true,started:true,unwatched_count:3,ranges:[{season:4,first:6,last:8}]}}});
 assert.deepEqual(curatedCinemaEntries([caughtUp,newEpisodes],{selection:'unwatched'}).map(e=>e.key),['current']);
 assert.deepEqual(curatedCinemaEntries([caughtUp,newEpisodes],{unseen:false}).map(e=>e.key),['current','old gap']);
 assert.equal(seriesEpisodeLabel(newEpisodes,de=>de),'3 neue Folgen · S04 E06–E08');
 assert.equal(seriesEpisodeLabel(caughtUp,de=>de),'Auf dem neuesten Stand');
 assert.equal(seriesEpisodeLabel(entry('unknown',{kind:'tv'}),de=>de),'Folgenstatus nicht verfügbar');
});
test('curated selection excludes watched/queued titles and sorts actual added timestamps',()=>{
 const day='2026-01-02';
 const entries=[
  entry('Alpha',{refs:[{provider:'plex',item:{added:day,added_at:'1767326400'}}]}),
  entry('Zulu',{item:{genres:['Drama']},refs:[{provider:'jellyfin',item:{added:day,added_at:day+'T15:00:00Z'}}]}),
  entry('Missing',{item:{added_at:'2030-01-01'},refs:[{provider:'plex',item:{added_at:'invalid'}}]}),
  entry('Seerr only',{refs:[{provider:'seer',item:{media_status:5}}]}),
  entry('watched',{watched:true}),entry('queued',{stage:'waiting'}),
 ];
 assert.deepEqual(curatedCinemaEntries(entries).map(e=>e.key),['Zulu','Alpha','Missing']);
 assert.equal(entries.length,6);
 assert.deepEqual(curatedCinemaEntries(entries,{genre:'Thriller'}).map(e=>e.key),['Alpha']);
});
test('started and Plex smart collection filters use source state and stable membership IDs',()=>{
 const entries=[entry('started',{item:{in_progress:true}}),entry('collection',{refs:[{item:{library_key:'0:42'}}]}),entry('other-server',{refs:[{item:{library_key:'1:42'}}]})];
 assert.deepEqual(curatedCinemaEntries(entries,{selection:'started'}).map(e=>e.key),['started']);
 assert.deepEqual(curatedCinemaEntries(entries,{selection:'collection:0:7',collectionKeys:['0:42']}).map(e=>e.key),['collection']);
});

test('unrelated HA updates keep library rows while playback and changed artwork stay live',()=>{
  const plex=poster=>({state:'1',attributes:{data:[{title:'Orbit',media_type:'movie',poster}]}});
  const card={config:{plex_entity:'p'},_hass:{states:{p:plex('/first')}}};
  const view=new CinemaLibraryView(card);
  let playback=0,renders=0;
  view.renderPlayback=()=>playback++;
  view.render=()=>renders++;
  view.refresh();
  const first=view.entries;
  const update=()=>view.refresh({hassUpdate:true});
  card._hass={...card._hass,states:{...card._hass.states,light:{state:'on'}}};
  update();
  assert.equal(view.entries,first);
  card._hass.states.p=plex('/second');
  update();
  assert.equal(view.entries[0].poster,'/second');
  const second=view.entries;
  card._hass.user={id:'next'};
  update();
  assert.notEqual(view.entries,second);
  card._hass.states.p={state:'unavailable'};
  update();
  assert.equal(view.entries.length,0);
  assert.equal(playback,5);
  assert.equal(renders,5);
});

test('reuse a sensor image only for the same Plex item, artwork type and image revision',()=>{
  const base='/local/mediarr/cache/plex_1234567890abcdef_42_';
  const poster=base+'poster_0123456789abcdef.jpg';
  const banner=base+'backdrop_fedcba9876543210.jpg';
  const movie={title:'Orbit',media_type:'movie',year:2025};
  const item={...movie,library_key:'0:42',poster:'/api/mediarr/library_image/0/42?v=0123456789abcdef&scope=test',
    banner:'/api/mediarr/library_image/0/42/art?v=fedcba9876543210&scope=test'};
  const sensor={...movie,plex_id:'42',poster,banner};
  const card={config:{plex_entity:'p'},_hass:{states:{p:{state:'1',attributes:{data:[sensor]}}}},
    _fullLibraryState:{groups:{plex:[item]},loaded:true}};
  const view=new CinemaLibraryView(card);
  view.render=view.renderPlayback=()=>{};
  view.refresh();
  assert.equal(view.entries[0].poster,poster);
  assert.equal(view.entries[0].banner,banner);
  assert.equal(view.localArtwork.get(poster),item.poster);
  assert.equal(view.localArtwork.get(banner),item.banner);
  const wrongId=poster.replace('_42_','_99_');
  sensor.poster=wrongId;
  view.refresh();
  assert.equal(view.entries[0].poster,item.poster);
  assert.equal(view.localArtwork.has(wrongId),false);
  sensor.poster=poster;
  const old=item.poster;
  item.poster=old.replace('0123456789abcdef','0000000000000000');
  view.refresh();
  assert.equal(view.entries[0].poster,item.poster);
  assert.equal(view.entries[0].banner,banner);
  item.poster=old;
  sensor.plex_id='100';
  view.refresh();
  assert.equal(view.entries[0].poster,item.poster);
  assert.equal(view.entries[0].banner,item.banner);
  assert.equal(view.localArtwork.size,0);
});

test('slow library traffic leaves room for visible covers and recovers gradually',()=>{
  const view=Object.create(CinemaLibraryView.prototype);
  const started=[];
  const image=n=>{
    const img=new EventTarget();
    img.dataset={cover:'/api/mediarr/library_image/0/'+n};
    img.isConnected=true;
    img.hasAttribute=()=>!!img.started;
    return Object.defineProperty(img,'src',{set(){img.started=true;started.push(n);}});
  };
  const pics=Array.from({length:8},(_,n)=>image(n));
  for(let i=0;i<12;i++)view.recordCoverTime(1600);
  assert.equal(view.libraryLimit,3);
  try{
    for(const img of pics.slice(0,5))view.queueCover(img,2);
    assert.deepEqual(started,[0]);
    view.queueCover(pics[4],0);
    view.queueCover(pics[5],0);
    view.queueCover(pics[6],0);
    view.queueCover(pics[6],2);
    pics[7].dataset.cover='/local/mediarr/cache/poster.jpg';
    view.queueCover(pics[7],1);
    assert.deepEqual(started,[0,4,5]);
    pics[7].isConnected=false;
    pics[0].dispatchEvent(new Event('load'));
    assert.deepEqual(started,[0,4,5,6]);
    assert.equal(pics[6].fetchPriority,'high');
    view.queueCover(pics[1],0.5);
    pics[4].dispatchEvent(new Event('load'));
    assert.equal(pics[1].started,undefined,'a queued expansion must respect a reduced limit');
    pics[2].isConnected=false;
    for(let i=0;i<24;i++)view.recordCoverTime(110);
    assert.equal(view.libraryLimit,6);
    view.pumpCovers();
    assert.deepEqual(started,[0,4,5,6,1,3]);
  }finally{
    view.alive=false;
    for(const img of view.activeCovers)img._releaseCover();
  }
});
