import { showTrailerLoading } from './trailer-player.js';
import {MediaLibraryView, mediaEntriesForCard, mediaText, mediaNames, mediaImage, mediaBackdropImages, preloadMediaBackdrops, retainMediaBackdrops, prioritizeMediaBanner, prepareMediaPreview, setMediaBackdrop, mediaDownload, escapeMediaHtml, downloadBadge, hasUnwatchedMedia, seriesEpisodeLabel, metadataNamespace, mediaAddedTimestamp, inMediaLibrary} from './media-library.js';

const esc=escapeMediaHtml;
const identity=item=>`${item.media_type}:${item.tmdb_id}`;
const entryIdentity=entry=>`${entry.kind}:${entry.ids.tmdb}`;
// Sensor dev.14 keys local artwork by Plex server, item, type and revision.
const plexCache=/^\/local\/mediarr\/cache\/plex_[a-f0-9]{16}_([1-9][0-9]{0,18})_(poster|backdrop)_([a-f0-9]{16})\.jpg$/;
function cachedPlexImage(entry,field) {
  const url=entry?.[field];
  const match=plexCache.exec(url);
  return match?.[2]===(field==='poster'?'poster':'backdrop') &&
    entry.refs.some(ref=>ref.provider==='plex' && ref.item[field]===url &&
      (entry.kind==='tv' || !ref.item.plex_id || String(ref.item.plex_id)===match[1]));
}
// A Plex sensor file and an authenticated library URL can name the same
// image. A title match alone is insufficient, including for remakes.
function preferLocalPlex(entry,localArtwork) {
  if(entry.refs.length<2)return;
  const full=entry.refs.find(ref=>ref.entityKey==='plex_full_entity')?.item;
  const key=/^(\d+):([1-9]\d*)$/.exec(full?.library_key);
  if(!key)return;
  const sensor=entry.refs.find(ref=>ref.provider==='plex' && ref.entityKey!=='plex_full_entity' &&
    String(ref.item.plex_id)===key[2])?.item;
  if(!sensor)return;
  for(const field of ['poster','banner']){
    const local=sensor[field],match=plexCache.exec(local);
    if(!match || match[1]!==key[2] || match[2]!==(field==='poster'?'poster':'backdrop'))continue;
    const url=entry[field];
    const path='/api/mediarr/library_image/'+key[1]+'/'+key[2]+(field==='banner'?'/art':'');
    if(url!==full[field] || !url?.startsWith(path+'?'))continue;
    const params=new URLSearchParams(url.slice(path.length+1));
    if(params.get('v')!==match[3] || !params.get('scope') ||
       (full.library_scope && full.library_scope!==params.get('scope')))continue;
    localArtwork.set(local,url);
    entry[field]=local;
  }
}
function cinemaArtworkIdentity(value) {
  try {
    const url=new URL(value,location.origin);
    if(url.origin===location.origin&&url.pathname.startsWith('/api/mediarr/library_image/'))url.searchParams.delete('authSig');
    return url.href;
  }catch{return String(value||'');}
}
// Only defer our own Plex images. Other providers keep native lazy loading.
function posterSource(url) {
  const managed=window.IntersectionObserver && !navigator.connection?.saveData &&
    (/^\/api\/mediarr\/library_image\//.test(url)||plexCache.test(url));
  return (managed?'data-cover':'src')+'="'+esc(url)+'"';
}

// Preserve loaded images, focus and native controls during live HA updates.
function patchCinemaDOM(target, markup) {
  const template=document.createElement('template');template.innerHTML=markup;
  const patch=(parent,nextParent)=>{
    const desired=[...nextParent.childNodes];
    desired.forEach((next,index)=>{
      let current=parent.childNodes[index];
      if(!current){parent.append(next.cloneNode(true));return;}
      if(current.nodeType!==next.nodeType||current.nodeName!==next.nodeName||
         (current.dataset?.selectKey&&next.dataset?.selectKey&&current.dataset.selectKey!==next.dataset.selectKey)) {
        current.replaceWith(next.cloneNode(true));return;
      }
      if(current.nodeType===Node.TEXT_NODE){if(current.data!==next.data)current.data=next.data;return;}
      if(!(current instanceof Element))return;
      const sameArtwork=current instanceof HTMLImageElement&&next instanceof HTMLImageElement&&cinemaArtworkIdentity(current.dataset.cover||current.src)===cinemaArtworkIdentity(next.dataset.cover||next.src);
      const keepDecoded=sameArtwork&&current.complete&&current.naturalWidth>0;
      const keepSource=keepDecoded || (sameArtwork && current.dataset.cover===next.dataset.cover);
      if(current instanceof HTMLImageElement&&!keepSource){
        clearTimeout(current._artRetry);
        current._artRetry=null;
        current._artAttempts=0;
        current._artFailed=false;
        current._alternate=null;
        current.hidden=false;
        current._releaseCover?.();
      }
      for(const attr of [...current.attributes])if(!(keepSource&&next.dataset.cover&&attr.name==='src')&&!next.hasAttribute(attr.name)&&!(attr.name==='style'&&current.matches('.cinema-hero-backdrop,.library-backdrop')))current.removeAttribute(attr.name);
      for(const attr of next.attributes)if(!(attr.name==='src'&&keepDecoded)&&current.getAttribute(attr.name)!==attr.value)current.setAttribute(attr.name,attr.value);
      patch(current,next);
      if(current instanceof HTMLInputElement&&current.checked!==next.checked)current.checked=next.checked;
      if(current instanceof HTMLSelectElement&&current.value!==next.value)current.value=next.value;
    });
    while(parent.childNodes.length>desired.length)parent.lastChild.remove();
  };
  patch(target,template.content);
}
const timestamp=value=>{
  if(typeof value==='number')return value<1e12?value*1000:value;
  return /^\d+$/.test(String(value||''))?timestamp(Number(value)):Date.parse(value)||0;
};

export function curatedCinemaEntries(entries,{selection='recent',kind='all',genre='',unseen=true,collectionKeys=[]}={}) {
  return entries.filter(entry=>entry.stage==='ready' && (kind==='all'||entry.kind===kind) &&
    (selection!=='recent'||inMediaLibrary(entry)) &&
    (!genre||mediaNames(entry.item.genres||entry.item.genre).includes(genre)) && (!unseen||hasUnwatchedMedia(entry)) &&
    (selection==='unwatched'?hasUnwatchedMedia(entry):selection==='started'?entry.item.in_progress===true:
      selection.startsWith('collection:')?entry.refs.some(ref=>collectionKeys.includes(ref.item.library_key)):true))
    .sort((first,second)=>mediaAddedTimestamp(second)-mediaAddedTimestamp(first)||first.title.localeCompare(second.title));
}

export class CinemaLibraryView extends MediaLibraryView {
  constructor(card) {
    super(card);
    this.atomicLibrary=true;
    this.selection=card._cinemaSelection||'recent';this.kind='all';this.genre='';this.unseen=true;
    this.period='week';this.upcomingMode='tracked';this.discovery={trending:[],personal:[],upcoming:[],errors:{},account:{}};
    this.collections=[];this.collectionKeys=[];this.railLimits={};this.detailKey=card._initialLibrarySelection?.selectedKey;
    this.collectionVersion=0;this.discoveryVersion=0;this.alive=true;
    this.playbackPlayers=[];this.playbackBusy=new Set();
  }

  mount() {
    const content=this.card.querySelector('.card-content');
    this.card.querySelectorAll('.section, .media-details-panel').forEach(el=>el.remove());
    this.card.content.hidden=true;this.card.classList.add('mediarr-cinema');
    this.shell=document.createElement('div');this.shell.className='cinema-shell';
    this.shell.innerHTML=`<header class="cinema-toolbar"><span class="cinema-brand"><ha-icon icon="mdi:movie-open-outline"></ha-icon><strong>Mediarr</strong></span><label class="cinema-search-label"><span class="sr-only">${esc(this.label('Filme und Serien suchen','Search movies and series'))}</span><ha-icon icon="mdi:magnify" aria-hidden="true"></ha-icon><input class="mediarr-search" type="search" maxlength="128" placeholder="${esc(this.label('Filme und Serien suchen …','Search movies and series …'))}"></label><button class="cinema-refresh-connections" type="button" aria-label="${esc(this.label('Mediathek und Verbindungen aktualisieren','Refresh library and connections'))}" title="${esc(this.label('Mediathek und Verbindungen aktualisieren','Refresh library and connections'))}"><ha-icon icon="mdi:refresh" aria-hidden="true"></ha-icon></button><button class="cinema-download-shortcut" type="button" aria-label="${esc(this.label('Laufende Downloads','Active downloads'))}"><ha-icon icon="mdi:download-outline"></ha-icon><span></span></button></header><main class="cinema-body"><p class="cinema-library-status" role="status"></p><section class="cinema-detail" hidden><button type="button" class="cinema-back">← ${esc(this.label('Zurück zur Auswahl','Back to selection'))}</button><div class="library-focus"></div></section><div class="cinema-home"></div><section class="cinema-search-results" hidden><p class="mediarr-search-status" role="status"></p><p class="library-catalog-status" role="status"></p><div class="library-results"></div><button class="library-load-more" type="button">${esc(this.label('Weitere Treffer','More results'))}</button></section></main>`;
    content.append(this.shell);this.input=this.shell.querySelector('input');this.body=this.shell.querySelector('.cinema-body');
    this.nowPlaying=document.createElement('section');this.nowPlaying.className='cinema-now-playing';this.nowPlaying.hidden=true;
    this.nowPlaying.setAttribute('aria-label',this.label('Aktuelle Wiedergabe','Now playing'));
    this.body.before(this.nowPlaying);
    this.home=this.shell.querySelector('.cinema-home');this.focus=this.shell.querySelector('.library-focus');
    this.results=this.shell.querySelector('.library-results');this.searchStatus=this.shell.querySelector('.library-catalog-status');
    this.moreButton=this.shell.querySelector('.library-load-more');
    this.catalogButton=document.createElement('button');
    this.catalogButton.type='button';
    this.catalogButton.className='cinema-search-catalog';
    this.catalogButton.textContent=this.label('Auch im Katalog suchen','Search online catalog');
    this.catalogButton.onclick=()=>this.searchCatalog(1);
    this.searchStatus.after(this.catalogButton);
    this.input.oninput=()=>{if(this.detailKey)this.back(false);this.scheduleSearch();};
    this.shell.querySelector('.cinema-back').onclick=()=>this.back();
    this.shell.querySelector('.cinema-refresh-connections').onclick=async event=>{const button=event.currentTarget;button.disabled=true;await Promise.allSettled([this.loadLibrary(true),this.loadRequestCapabilities(),this.loadPlayback(),this.loadDiscovery()]);if(button.isConnected)button.disabled=false;};
    this.shell.querySelector('.cinema-download-shortcut').onclick=()=>{this.input.value='';this.back(false);this.scheduleSearch();this.home.querySelector('.cinema-downloads')?.scrollIntoView({behavior:'smooth',block:'start'});};
    // Sensors and discovery may have different artwork for the same title.
    // Give the first library page priority without waiting out a slow backend.
    const state=this.card._fullLibraryState;
    this.waitingForArtwork=!state.loaded && !state.error;
    if(this.waitingForArtwork && !state.groups && !this.detailKey){
      this.initialArtworkTimer=setTimeout(()=>{
        this.initialArtworkTimer=null;
        if(this.alive && this.card.isConnected)this.render();
      },600);
    }
    this.refresh();this.loadLibrary(false,true);this.loadDiscovery();this.loadCollections();
    this.startRequestChecks();
    this.loadPlayback();
    this.playbackTimer=setInterval(()=>{if(document.visibilityState==='visible'&&this.card.isConnected)this.loadPlayback();},15000);
    this.libraryTimer=setInterval(()=>{if(document.visibilityState==='visible'&&this.card.isConnected)this.loadLibrary(false,true);},15000);
  }

  patchDetailMarkup(markup) { patchCinemaDOM(this.focus,markup); }

  checkArtworkMetadata(entries) {
    this.artworkChecks ||= new Map();
    let budget=Math.max(0,4-this.metadataPending.size);
    for(const entry of entries.filter(Boolean)){
      if(!budget)break;
      const missing=!entry.poster||!entry.banner||entry.banner===entry.poster;
      const cached=this.card._mediaMetadataCache?.get(`${metadataNamespace(this.card)}:${entry.key}`)||this.card._mediaMetadataCache?.get(`${metadataNamespace(this.card)}:${entry.kind}:tmdb:${entry.ids.tmdb}`);
      if(!missing&&(!cached||Date.now()<(cached.expiresAt||cached.timestamp+6*3600000)))continue;
      if(Date.now()<(this.artworkChecks.get(entry.key)||0))continue;
      this.artworkChecks.set(entry.key,Date.now()+300000);budget--;
      void this.loadMetadata(entry);
    }
    while(this.artworkChecks.size>400)this.artworkChecks.delete(this.artworkChecks.keys().next().value);
  }

  async ws(type,data={}) {
    if(typeof this.card._hass?.callWS!=='function')throw {code:'unknown_command'};
    let timer;
    try{return await Promise.race([this.card._hass.callWS({type,...data}),new Promise((_,reject)=>timer=setTimeout(()=>reject({code:'metadata_unavailable'}),30000))]);}
    finally{clearTimeout(timer);}
  }

  async loadDiscovery() {
    const version=++this.discoveryVersion;this.discoveryLoading=true;
    try {
      const data=await this.ws('mediarr/cinema',{language:this.card._hass?.language||'en',region:this.card.config.streaming_region||'DE',period:this.period});
      if(!this.alive||version!==this.discoveryVersion)return;
      this.discovery={trending:[],personal:[],upcoming:[],errors:{},account:{},...data};this.discoveryError=null;
    }catch(error){if(version===this.discoveryVersion)this.discoveryError=error?.code||'metadata_unavailable';}
    finally{if(this.alive&&version===this.discoveryVersion){this.discoveryLoading=false;this.refresh();}}
  }

  async loadCollections(id) {
    const version=++this.collectionVersion;this.collectionLoading=true;this.render();
    try {
      const data=await this.ws('mediarr/collections',id?{collection_id:id}:{});
      if(!this.alive||version!==this.collectionVersion)return;
      if(id)this.collectionKeys=data.keys||[];else this.collections=data.collections||[];
      this.collectionError=null;
    }catch(error){if(version===this.collectionVersion)this.collectionError=error?.code||'library_unavailable';}
    finally{if(this.alive&&version===this.collectionVersion){this.collectionLoading=false;this.render();}}
  }

  refresh({hassUpdate=false}={}) {
    // HA publishes a new state object for a changed entity. Other devices can
    // update many times per second without changing any library source.
    const {config,_hass:hass,_fullLibraryState:library}=this.card;
    const inputs=[config,hass?.connection,hass?.user?.id,hass?.language,library?.groups];
    for(const [key,id] of Object.entries(config)){
      if(key.endsWith('_entity'))inputs.push(id,hass?.states?.[id]);
    }
    if(!hassUpdate || this.libraryInputs?.length!==inputs.length ||
       inputs.some((item,index)=>item!==this.libraryInputs[index])){
      const extra=[...this.catalog,...(this.collectionParts||[]),...this.discovery.trending,...this.discovery.personal,...this.discovery.upcoming];
      this.setLibraryEntries(mediaEntriesForCard(this.card,extra));
      this.localArtwork=new Map();
      for(const entry of this.entries)preferLocalPlex(entry,this.localArtwork);
      this.libraryInputs=inputs;
    }
    this.renderPlayback();
    this.render();
  }

  hasAvailablePlayer() {
    return this.playbackPlayers.some(player=>{const state=this.card._hass?.states?.[player.entity_id]?.state;return player.reason!=='disabled'&&(state?!['unavailable','unknown'].includes(state):player.available);});
  }

  async loadPlayback() {
    if(this.playbackLoading)return;
    this.playbackLoading=true;
    try {
      const data=await this.ws('mediarr/players');if(!this.alive)return;
      this.playbackPlayers=data.players||[];this.playbackStale=false;
    }catch{this.playbackStale=true;}
    finally{this.playbackLoading=false;if(this.alive){this.renderPlayback();this.render();}}
  }

  renderPlayback() {
    if(!this.nowPlaying)return;
    const active=this.playbackPlayers.map(player=>{
      const live=this.card._hass?.states?.[player.entity_id];
      const attributes=live?.attributes;
      return {...player,state:live?.state||player.state,title:attributes?.media_title||attributes?.media_series_title||player.title,
        can_pause:attributes?Boolean(Number(attributes.supported_features)&1):player.can_pause,
        can_resume:attributes?Boolean(Number(attributes.supported_features)&16384):player.can_resume};
    }).filter(player=>player.reason!=='disabled'&&['playing','paused'].includes(player.state));
    if(this.playbackExpected&&active.some(player=>player.entity_id===this.playbackExpected.entity&&player.state===this.playbackExpected.state)){
      this.playbackExpected=null;this.playbackMessage='';
    }
    this.nowPlaying.hidden=!active.length;
    const markup=active.map(player=>{
      const paused=player.state==='paused',action=paused?'resume':'pause',canControl=paused?player.can_resume:player.can_pause;
      return `<div class="cinema-playing-row"><ha-icon icon="mdi:cast-connected" aria-hidden="true"></ha-icon><span><strong>${esc(player.title||this.label('Plex-Wiedergabe','Plex playback'))}</strong><small>${esc((paused?this.label('Pausiert auf ','Paused on '):this.label('Läuft auf ','Playing on '))+player.name)}</small></span>${canControl?`<button type="button" data-playback-entity="${esc(player.entity_id)}" data-playback-action="${action}" aria-label="${esc((paused?this.label('Fortsetzen auf ','Resume on '):this.label('Pause auf ','Pause on '))+player.name)}" ${this.playbackStale||this.playbackBusy.has(player.entity_id)?'disabled':''}><ha-icon icon="${paused?'mdi:play':'mdi:pause'}" aria-hidden="true"></ha-icon></button>`:`<small>${esc(this.label('Fernsteuerung nicht verfügbar','Remote control unavailable'))}</small>`}</div>`;
    }).join('')+`${this.playbackStale?`<p role="status">${esc(this.label('Wiedergabestatus momentan nicht aktuell.','Playback status is currently stale.'))}</p>`:''}${this.playbackMessage?`<p role="status">${esc(this.playbackMessage)}</p>`:''}`;
    if(markup!==this.playbackMarkup){patchCinemaDOM(this.nowPlaying,markup);this.playbackMarkup=markup;}
    this.nowPlaying.querySelectorAll('[data-playback-entity]').forEach(button=>button.onclick=()=>this.controlPlayback(button.dataset.playbackEntity,button.dataset.playbackAction));
  }

  async controlPlayback(entity,action) {
    if(this.playbackBusy.has(entity))return;
    this.playbackBusy.add(entity);this.playbackMessage='';this.renderPlayback();
    try {
      await this.ws('mediarr/playback_control',{entity_id:entity,action});
      if(!this.alive)return;
      this.playbackMessage=action==='pause'?this.label('Pause angefordert.','Pause requested.'):this.label('Fortsetzen angefordert.','Resume requested.');
      this.playbackExpected={entity,state:action==='pause'?'paused':'playing'};
      await this.loadPlayback();
    }catch(error){if(this.alive)this.playbackMessage=error?.code==='unknown_command'?this.label('Für Pause/Fortsetzen die Mediarr-Integration aktualisieren.','Update Mediarr integration for pause/resume.'):this.label('Player hat die Steuerung nicht bestätigt.','The player did not confirm the command.');}
    finally{this.playbackBusy.delete(entity);if(this.alive)this.renderPlayback();}
  }

  status(entry) {
    if(entry.stage==='ready')return this.label('In deiner Mediathek','In your library');
    if(entry.stage==='waiting'&&!entry.optimistic&&!mediaDownload(entry))return this.label('Vorgemerkt · ','Tracked · ')+super.status(entry);
    if(entry.stage==='discover')return this.label('Neu entdecken','Discover');
    return super.status(entry);
  }

  sourceEntries(name) {
    const identities=new Set(this.discovery[name].map(identity));
    const entries=this.entries.filter(entry=>identities.has(entryIdentity(entry)));
    // Keep the upstream ordering. Existing library/queue data supplies status.
    const order=new Map(this.discovery[name].map((item,index)=>[identity(item),index]));
    return entries.sort((a,b)=>order.get(entryIdentity(a))-order.get(entryIdentity(b)));
  }

  provisionalArtwork(entry,field='poster') {
    if(!this.waitingForArtwork || !entry)return false;
    if(cachedPlexImage(entry,field))return false;
    // Page one may cover only a fraction of the titles shown by the sensors.
    const sources=entry.refs.filter(ref=>['plex','radarr','sonarr'].includes(ref.provider));
    return sources.length>0 && !sources.some(ref=>
      ['plex_full_entity','radarr_full_entity','sonarr_full_entity'].includes(ref.entityKey) &&
      mediaImage(ref.item[field])===entry[field]);
  }

  poster(entry,priority=false) {
    return `<button class="cinema-poster" type="button" data-select-key="${esc(entry.key)}" aria-label="${esc(entry.title)}"><span class="cinema-poster-art">${entry.poster&&!this.provisionalArtwork(entry)?`<img ${posterSource(entry.poster)} alt="" ${priority?'loading="eager" fetchpriority="high"':'loading="lazy"'}>`:'<ha-icon icon="mdi:movie-open-outline"></ha-icon>'}<span class="cinema-poster-status cinema-status-${entry.stage}" title="${esc(this.status(entry))}">${entry.stage==='ready'?'✓':entry.stage==='waiting'?'◷':'+'}</span>${downloadBadge(entry,this.label.bind(this))}</span><strong>${esc(entry.title)}</strong><small>${esc(entry.year||this.label(entry.kind==='tv'?'Serie':'Film',entry.kind==='tv'?'Series':'Movie'))}</small>${entry.stage==='ready'&&entry.kind==='tv'?`<span class="cinema-episode-status">${esc(seriesEpisodeLabel(entry,this.label.bind(this)))}</span>`:''}</button>`;
  }

  rail(name,entries,empty='') {
    const limit=this.railLimits[name]||24;
    this.nextRailPosters ||= new Map();
    const count=matchMedia('(max-width: 700px)').matches?4:8;
    const ahead=name==='library'?96:2*count;
    const covers=entries.slice(limit,limit+ahead)
      .filter(entry=>entry.poster&&!this.provisionalArtwork(entry)).map(entry=>entry.poster);
    if(name==='library')this.libraryPage=covers;
    else this.nextRailPosters.set(name,covers);
    return `<div class="cinema-rail" data-rail="${name}" role="region" aria-label="${esc(name)}">${entries.length?entries.slice(0,limit).map((entry,i)=>this.poster(entry,name==='library' && i<(count===4?3:6) && !navigator.connection?.saveData)).join(''):`<p class="cinema-empty">${esc(empty||this.label('Keine passenden Titel.','No matching titles.'))}</p>`}${entries.length>limit?`<button class="cinema-rail-more" type="button" data-more="${name}">${esc(this.label('Mehr anzeigen','Show more'))}</button>`:''}</div>`;
  }

  hasLibraryContent() {
    return !this.initialArtworkTimer && super.hasLibraryContent();
  }

  render() {
    if(!this.shell)return;
    const railScroll=new Map([...this.home.querySelectorAll('[data-rail]')].map(el=>[el.dataset.rail,el.scrollLeft]));
    const activeButton=this.home.querySelector('button:focus');
    const activeKey=activeButton?.dataset.selectKey;
    const state=this.card._fullLibraryState;
    // After 600 ms the controls become usable, but keep provisional sensor
    // art out of the home rails until confirmed, finished or interrupted.
    if(this.waitingForArtwork && (state.loaded || state.error))this.waitingForArtwork=false;
    if(this.initialArtworkTimer && (state.groups || this.entries.some(entry=>cachedPlexImage(entry,'poster')||cachedPlexImage(entry,'banner')) || !this.waitingForArtwork || this.detailKey || this.input.value.trim())){
      clearTimeout(this.initialArtworkTimer);
      this.initialArtworkTimer=null;
    }
    this.renderLibraryStatus(this.shell.querySelector('.cinema-library-status'));
    if(this.initialArtworkTimer || (state.loading&&!this.hasLibraryContent())){this.home.hidden=true;this.shell.querySelector('.cinema-detail').hidden=true;this.shell.querySelector('.cinema-search-results').hidden=true;return;}
    const downloads=this.entries.filter(entry=>mediaDownload(entry));
    this.shell.querySelector('.cinema-download-shortcut span').textContent=downloads.length||'';
    this.shell.querySelector('.cinema-detail').hidden=!this.detailKey;
    this.shell.querySelector('.cinema-search-results').hidden=!!this.detailKey||!this.input.value.trim();
    this.home.hidden=!!this.detailKey||!!this.input.value.trim();
    if(this.home.hidden){
      this.selectTouchPoster(null);
      retainMediaBackdrops(this.card,'cinema',[]);
    }
    for(const img of this.coverQueue?.keys()||[]){
      const search=img._preparedGroup?img._preparedGroup==='search':this.results.contains(img);
      if(this.detailKey||this.home.hidden!==search)this.coverQueue.delete(img);
    }
    if(this.detailKey) {
      const entry=this.inheritCollection(this.entries.find(entry=>entry.key===this.detailKey));
      this.checkArtworkMetadata([entry]);
      const signature=JSON.stringify([entry,this.metadataMessage(entry||{}),this.messages.get(entry?.key),this.busy.has(entry?.key),this.requestCapabilities,this.requestCheckError,this.hasAvailablePlayer()]);
      if(this.detailSignature===signature){
        const markup=entry?this.collectionMarkup(entry):'';
        const section=this.focus.querySelector('.library-collection');
        if(section && markup && markup!==this.collectionRailMarkup){
          const template=document.createElement('template');template.innerHTML=markup;
          const position=section.querySelector('.library-collection-rail')?.scrollLeft||0;
          patchCinemaDOM(section,template.content.firstElementChild.innerHTML);
          const rail=section.querySelector('.library-collection-rail');if(rail)rail.scrollLeft=position;
          section.querySelectorAll('[data-collection-key]').forEach(button=>button.onclick=()=>this.selectCollectionPart(button.dataset.collectionKey,entry));
          const retry=section.querySelector('.library-collection-retry');if(retry)retry.onclick=()=>void this.loadMetadata(entry,true);
          this.collectionRailMarkup=markup;
        }
        return;
      }
      this.detailSignature=signature;
      this.selectedKey=this.detailKey;super.renderDetails(entry);
      this.collectionRailMarkup=entry?this.collectionMarkup(entry):'';
      this.focus.querySelector('.library-play')?.remove();
      if(entry?.stage==='ready'&&entry.refs.some(ref=>ref.provider==='plex'&&ref.item.library_key)) {
        const play=document.createElement('button');play.type='button';play.className='library-request cinema-detail-play';play.innerHTML=`<ha-icon icon="mdi:play" aria-hidden="true"></ha-icon>${esc(this.label('Abspielen','Play'))}`;
        play.disabled=!this.hasAvailablePlayer();play.title=play.disabled?this.label('Kein erreichbarer Plex-Player.','No reachable Plex player.'):'';
        play.onclick=()=>this.play(entry);this.focus.querySelector('.library-actions').prepend(play);
      }
      const trailer=this.focus.querySelector('.library-trailer');
      if(trailer)trailer.onclick=event=>{event.preventDefault();this.showTrailer(entry,trailer.href,event.currentTarget);};
      this.bindImages(this.focus);return;
    }
    if(this.input.value.trim()){this.renderSearch();return;}
    const own=curatedCinemaEntries(this.entries,{selection:this.selection,kind:this.kind,genre:this.genre,unseen:this.unseen,collectionKeys:this.collectionKeys});
    const genres=[...new Set(this.entries.filter(entry=>entry.stage==='ready').flatMap(entry=>mediaNames(entry.item.genres||entry.item.genre)))].sort();
    const discovered=this.sourceEntries('trending');
    const trending=discovered.length?discovered:this.entries.filter(entry=>entry.stage==='discover'&&entry.refs.some(ref=>ref.provider==='tmdb'&&!ref.entityKey.includes('upcoming'))).slice(0,20);
    const personal=this.sourceEntries('personal').filter(entry=>entry.stage==='discover');
    const upcoming=this.upcomingMode==='all'?this.sourceEntries('upcoming'):this.entries.filter(entry=>entry.stage==='waiting'&&!mediaDownload(entry));
    const hero=[...own,...trending,...personal,...upcoming].find(entry=>entry.key===this.heroKey)||own[0]||trending[0];
    this.heroKey=hero?.key;
    // Interleave rails so discovery never waits behind the entire library.
    const rails=[
      own.slice(0,this.railLimits.library||24),
      trending.slice(0,this.railLimits.trending||24),
      personal.slice(0,this.railLimits.personal||24),
      upcoming.slice(0,12)
    ];
    const artwork=[];
    const longest=Math.max(...rails.map(rail=>rail.length));
    for(let i=0;i<longest;i++)for(const rail of rails)if(rail[i])artwork.push(rail[i]);

    const options=[['recent',this.label('Zuletzt hinzugefügt','Recently added')],['unwatched',this.label('Noch nicht gesehen','Unwatched')],['started',this.label('Angefangen','Started')]];
    const homeMarkup=`${hero?this.heroMarkup(hero):`<section class="cinema-hero cinema-hero-empty"><div class="cinema-hero-copy"><h1>${esc(this.label('Dein nächster Filmabend','Your next movie night'))}</h1><p>${esc(this.label('Durchsuche Filme und Serien oder lade deine Plex-Mediathek.','Search movies and series or load your Plex library.'))}</p><button type="button" class="cinema-reload">${esc(this.label('Mediathek laden','Load library'))}</button></div></section>`}
      <section class="cinema-library-section"><div class="cinema-section-heading"><h2>${esc(this.label('Aus deiner Mediathek','From your library'))}</h2><div class="cinema-filters"><label><span class="sr-only">${esc(this.label('Auswahl','Selection'))}</span><select class="cinema-selection">${options.map(([key,title])=>`<option value="${key}" ${this.selection===key?'selected':''}>${esc(title)}</option>`).join('')}${this.collections.length?`<optgroup label="Plex">${this.collections.map(c=>`<option value="collection:${esc(c.id)}" ${this.selection==='collection:'+c.id?'selected':''}>${esc(c.title)}</option>`).join('')}</optgroup>`:''}</select></label><label><span class="sr-only">${esc(this.label('Medientyp','Media type'))}</span><select class="cinema-kind">${[['all',this.label('Filme & Serien','Movies & series')],['movie',this.label('Filme','Movies')],['tv',this.label('Serien','Series')]].map(([key,title])=>`<option value="${key}" ${this.kind===key?'selected':''}>${esc(title)}</option>`).join('')}</select></label><label><span class="sr-only">Genre</span><select class="cinema-genre"><option value="">Genre</option>${genres.map(g=>`<option value="${esc(g)}" ${this.genre===g?'selected':''}>${esc(g)}</option>`).join('')}</select></label><label class="cinema-unseen"><input type="checkbox" ${this.unseen||this.selection==='unwatched'?'checked':''} ${this.selection==='unwatched'?'disabled':''}>${esc(this.label('Ungesehen','Unwatched'))}</label></div></div>${this.selection.startsWith('collection:')&&this.collectionLoading?`<p role="status">${esc(this.label('Sammlung wird geladen …','Loading collection …'))}</p>`:this.selection.startsWith('collection:')&&this.collectionError?`<p role="status">${esc(this.label('Plex-Sammlung nicht erreichbar.','Plex collection unavailable.'))}</p>`:''}${this.rail('library',own)}</section>
      <div class="cinema-discovery"><section><div class="cinema-section-heading"><h2>Trending</h2><label><span class="sr-only">${esc(this.label('Zeitraum','Period'))}</span><select class="cinema-period"><option value="week" ${this.period==='week'?'selected':''}>${esc(this.label('Diese Woche','This week'))}</option><option value="day" ${this.period==='day'?'selected':''}>${esc(this.label('Heute','Today'))}</option></select></label></div>${this.rail('trending',trending,this.discoveryLoading?this.label('Trending wird geladen …','Loading trending …'):this.label('Trending momentan nicht verfügbar.','Trending is currently unavailable.'))}</section><section><div class="cinema-section-heading"><h2>${esc(this.label('Für deinen Geschmack','Picked for you'))}</h2><button type="button" class="cinema-account-settings">${esc(this.discovery.account.connected?'TMDB ✓':this.label('TMDB-Konto','TMDB account'))}</button></div>${personal.length?this.rail('personal',personal):this.accountMarkup()}</section></div>
      <section class="cinema-upcoming"><div class="cinema-section-heading"><h2>${esc(this.label('Demnächst','Coming soon'))}</h2><label><span class="sr-only">${esc(this.label('Kommende Titel','Upcoming titles'))}</span><select class="cinema-upcoming-mode"><option value="tracked" ${this.upcomingMode==='tracked'?'selected':''}>${esc(this.label('Deine vorgemerkten Titel','Your tracked titles'))}</option><option value="all" ${this.upcomingMode==='all'?'selected':''}>${esc(this.label('Kommende Veröffentlichungen','Upcoming releases'))}</option></select></label></div><div class="cinema-upcoming-rail">${upcoming.slice(0,12).map(entry=>`<button type="button" class="cinema-upcoming-card" data-select-key="${esc(entry.key)}"><span>${(entry.banner||entry.poster)&&!this.provisionalArtwork(entry,entry.banner?'banner':'poster')?`<img src="${esc(entry.banner||entry.poster)}" alt="" loading="lazy">`:'<ha-icon icon="mdi:movie-open-outline"></ha-icon>'}</span><strong>${esc(entry.title)}</strong><small>${esc(this.releaseLabel(entry))}</small></button>`).join('')||`<p class="cinema-empty">${esc(this.label('Keine kommenden Titel in dieser Auswahl.','No upcoming titles in this selection.'))}</p>`}</div></section>
      <section class="cinema-downloads"><div class="cinema-section-heading"><h2>${esc(this.label('Wird gerade geladen','Downloading'))}</h2><button type="button" class="cinema-reload">${esc(this.label('Aktualisieren','Refresh'))}</button></div><div class="cinema-download-grid">${downloads.map(entry=>`<button class="cinema-download-item" type="button" data-select-key="${esc(entry.key)}">${entry.poster&&!this.provisionalArtwork(entry)?`<img src="${esc(entry.poster)}" alt="" loading="lazy">`:'<ha-icon icon="mdi:movie-open-outline"></ha-icon>'}<span><strong>${esc(entry.title)}</strong>${downloadBadge(entry,this.label.bind(this))}</span></button>`).join('')||`<p class="cinema-empty">${esc(this.label('Gerade keine aktiven Downloads.','No active downloads.'))}</p>`}</div></section>`;
    const signature=homeMarkup+JSON.stringify([this.waitingForArtwork,hero?.key,mediaBackdropImages(hero),hero?.poster,this.libraryPage]);
    this.checkArtworkMetadata([hero,...artwork.slice(0,84)]);
    if(this.homeSignature===signature)return;
    // Start the selected wide image before eager posters occupy all connections.
    if(hero && !this.provisionalArtwork(hero,'banner')){
      preloadMediaBackdrops(this.card,[hero]);
      prioritizeMediaBanner(this.card,hero);
    }
    if(!hero)setMediaBackdrop(this.home.querySelector('.cinema-hero-backdrop'),null,this.card);
    this.homeSignature=signature;patchCinemaDOM(this.home,homeMarkup);
    this.bindHome(hero);
    for(const el of this.home.querySelectorAll('[data-rail]'))el.scrollLeft=railScroll.get(el.dataset.rail)||0;
    if(activeKey && !activeButton.isConnected)[...this.home.querySelectorAll('[data-select-key]')].find(el=>el.dataset.selectKey===activeKey)?.focus({preventScroll:true});
    this.bindImages(this.home);
    // Manager lists may have IDs but no cover; enrich only a bounded visible set.
    for(const entry of upcoming.slice(0,12).filter(entry=>!entry.poster))void this.loadMetadata(entry);
    setMediaBackdrop(this.home.querySelector('.cinema-hero-backdrop'),this.provisionalArtwork(hero,'banner')?null:hero,this.card,this.preparedPreview);
    this.preparedPreview=undefined;
    if(hero && (!hero.banner || hero.banner===hero.poster || hero.item.trailer===undefined))void this.loadMetadata(hero);
  }

  heroMarkup(entry) {
    const canPlay=entry.stage==='ready'&&entry.refs.some(ref=>ref.provider==='plex'&&ref.item.library_key);
    const canRequest=entry.stage==='discover';
    const requestAllowed=this.requestService(entry);
    const action=canPlay?this.label('Abspielen','Play'):canRequest?this.label('Hinzufügen','Add'):this.label('Details','Details');
    return `<section class="cinema-hero"><div class="cinema-hero-backdrop"></div><div class="cinema-hero-copy"><h1>${esc(entry.title)}</h1><p class="cinema-hero-meta">${esc([entry.year,mediaNames(entry.item.genres).slice(0,2).join(' · '),entry.item.runtime?`${entry.item.runtime} min`:null,entry.rating?`★ ${entry.rating}`:null].filter(Boolean).join(' · '))}</p><span class="cinema-availability cinema-availability-${entry.stage}">${esc(this.status(entry))}</span><p class="cinema-hero-synopsis">${esc(entry.summary||this.label('Öffne den Film für Handlung und Besetzung.','Open this title for synopsis and cast.'))}</p><div class="cinema-hero-actions"><button type="button" class="cinema-primary" ${canPlay&&!this.hasAvailablePlayer()?`disabled title="${esc(this.label('Kein erreichbarer Plex-Player.','No reachable Plex player.'))}"`:canRequest&&!requestAllowed?`disabled title="${esc(this.requestUnavailableMessage(entry))}"`:""} data-hero-action="${canPlay?'play':canRequest?'request':'details'}">${canPlay?'<ha-icon icon="mdi:play" aria-hidden="true"></ha-icon>':''}${esc(action)}</button>${entry.item.trailer?.url?`<button type="button" class="cinema-hero-trailer"><ha-icon icon="mdi:movie-play-outline" aria-hidden="true"></ha-icon>${esc(this.label('Trailer','Trailer'))}</button>`:''}${canPlay||canRequest?`<button type="button" data-select-key="${esc(entry.key)}">${esc(this.label('Details','Details'))}</button>`:''}</div></div></section>`;
  }

  accountMarkup() {
    const errors=this.discovery.errors||{};
    const text=this.accountMessage||(!this.discovery.account.connected?this.label('Verbinde dein TMDB-Konto für persönliche Empfehlungen.','Connect your TMDB account for personal recommendations.'):errors.personal?this.label('TMDB-Empfehlungen sind momentan nicht verfügbar.','TMDB recommendations are currently unavailable.'):this.label('Noch keine neuen Kontoempfehlungen. Bewertungen in TMDB helfen bei der Auswahl.','No new account recommendations yet. Ratings in TMDB help guide suggestions.'));
    return `<div class="cinema-account"><ha-icon icon="mdi:account-star-outline"></ha-icon><p role="status">${esc(text)}</p>${this.accountUrl?`<a href="${esc(this.accountUrl)}" target="_blank" rel="noopener noreferrer">${esc(this.label('TMDB-Freigabe öffnen','Open TMDB authorization'))}</a><button type="button" data-account="finish">${esc(this.label('Ich habe bestätigt','I approved it'))}</button>`:!this.discovery.account.connected?`<button type="button" data-account="start" ${!this.discovery.account.can_connect||this.requestCapabilities?.tmdb_account?.available!==true||this.discoveryLoading||this.discoveryError?'disabled':''}>${esc(this.label('TMDB-Konto verbinden','Connect TMDB account'))}</button>`:''}</div>`;
  }

  releaseLabel(entry) {
    const raw=this.discovery.upcoming.find(item=>identity(item)===entryIdentity(entry));
    const value=entry.item.release_date||entry.item.first_air_date||entry.item.digitalRelease||raw?.release_date;
    const time=timestamp(value);
    const kind=entry.item.release_kind;
    const caption=kind==='cinema'?this.label('Kinostart: ','Cinema release: '):kind==='digital'?this.label('Digital: ','Digital release: '):kind==='physical'?this.label('Disc: ','Disc release: '):kind==='episode'?this.label('Nächste Folge: ','Next episode: '):this.label('Veröffentlichung: ','Release: ');
    return time>Date.now()?`${caption}${new Date(time).toLocaleDateString(this.card._hass?.language||'en')}`:this.label('Wartet auf Verfügbarkeit','Awaiting availability');
  }

  selectTouchPoster(poster) {
    this.touchPoster?.removeAttribute('aria-current');
    this.touchPoster=poster;
    poster?.setAttribute('aria-current','true');
  }

  bindPosters() {
    // DOM patches remove transient attributes on retained buttons.
    const selected=this.touchPoster;
    if(selected)this.selectTouchPoster(this.home.contains(selected) && selected.dataset.selectKey===this.heroKey ? selected : null);
    const cancelPreview=()=>{clearTimeout(this.previewTimer);this.previewPoster=null;};
    const preview=event=>{
      const poster=event.currentTarget,key=poster.dataset.selectKey;
      cancelPreview();
      if(event.pointerType==='touch')return;
      this.selectTouchPoster(null);
      if(key===this.heroKey)return;
      if(this.provisionalArtwork(this.entries.find(item=>item.key===key),'banner')){
        this.heroKey=key;
        this.render();
        return;
      }
      this.previewPoster=poster;
      prioritizeMediaBanner(this.card,this.entries.find(item=>item.key===key));
      const current=()=>this.previewPoster===poster && poster.isConnected && !this.home.hidden && !this.detailKey && !this.input.value.trim();
      this.previewTimer=setTimeout(async()=>{
        if(!current())return;
        const entry=this.entries.find(item=>item.key===key);
        if(!entry)return;
        const url=await prepareMediaPreview(this.card,entry,current);
        if(!current() || url===null)return;
        this.preparedPreview=url;
        this.heroKey=key;
        this.render();
        if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
          this.home.querySelector('.cinema-hero-copy')?.animate([{opacity:0.2},{opacity:1}],{duration:220,easing:'ease-out'});
      },120);
    };
    for(const poster of this.home.querySelectorAll('.cinema-poster,.cinema-upcoming-card')) {
      // Only a completed click selects. Native scrolling cancels the gesture.
      // Older WebKit sends a MouseEvent without pointerType for touch clicks.
      let touchUp=false;
      poster.onpointerup=event=>{touchUp=event.pointerType==='touch';};
      poster.onclick=event=>{
        const touch=event.pointerType ? event.pointerType==='touch' : touchUp && event.detail>0;
        touchUp=false;
        const key=poster.dataset.selectKey;
        if(!touch || this.touchPoster===poster){
          this.openDetails(key,poster);
          return;
        }
        cancelPreview();
        this.selectTouchPoster(poster);
        if(this.heroKey!==key){
          this.heroKey=key;
          this.render();
        }
      };
      poster.onpointerenter=event=>{
        this.home.toggleAttribute('data-touch',event.pointerType==='touch');
        preview(event);
      };
      poster.onfocus=event=>{if(poster.matches(':focus-visible'))preview(event);};
      poster.onpointerleave=poster.onblur=()=>{if(this.previewPoster===poster)cancelPreview();};
    }
  }

  bindHome(hero) {
    this.bindPosters();
    this.home.querySelectorAll('[data-select-key]:not(.cinema-poster,.cinema-upcoming-card)').forEach(button=>button.onclick=()=>this.openDetails(button.dataset.selectKey,button));
    const primary=this.home.querySelector('.cinema-primary');
    if(primary)primary.onclick=()=>{
      const action=this.home.querySelector('.cinema-primary').dataset.heroAction;
      if(action==='play')this.play(hero);
      else if(action==='request'){this.openDetails(hero.key,primary);this.request(hero);}
      else this.openDetails(hero.key,primary);
    };
    const trailer=this.home.querySelector('.cinema-hero-trailer');
    if(trailer)trailer.onclick=event=>this.showTrailer(hero,hero.item.trailer?.url,event.currentTarget);
    this.home.querySelector('.cinema-selection').onchange=event=>{this.selection=event.target.value;this.card._cinemaSelection=this.selection;this.heroKey=null;this.collectionKeys=[];this.render();if(this.selection.startsWith('collection:'))this.loadCollections(this.selection.slice(11));};
    this.home.querySelector('.cinema-kind').onchange=event=>{this.kind=event.target.value;this.heroKey=null;this.render();};
    this.home.querySelector('.cinema-genre').onchange=event=>{this.genre=event.target.value;this.heroKey=null;this.render();};
    this.home.querySelector('.cinema-unseen input').onchange=event=>{this.unseen=event.target.checked;this.heroKey=null;this.render();};
    this.home.querySelector('.cinema-period').onchange=event=>{this.period=event.target.value;this.loadDiscovery();};
    this.home.querySelector('.cinema-upcoming-mode').onchange=event=>{this.upcomingMode=event.target.value;this.render();};
    this.home.querySelectorAll('.cinema-reload').forEach(button=>button.onclick=()=>this.loadLibrary(true));
    this.home.querySelectorAll('[data-more]').forEach(button=>button.onclick=()=>{this.railLimits[button.dataset.more]=(this.railLimits[button.dataset.more]||24)+24;this.render();});
    this.home.querySelectorAll('[data-account]').forEach(button=>button.onclick=()=>this.accountAction(button.dataset.account));
    this.home.querySelector('.cinema-account-settings').onclick=()=>{if(this.discovery.account.connected){this.accountMessage=this.label('Das TMDB-Konto ist verbunden.','TMDB account is connected.');this.showAccount=true;this.home.querySelector('.cinema-account-settings').outerHTML=`<button class="cinema-disconnect" type="button">${esc(this.label('TMDB trennen','Disconnect TMDB'))}</button>`;this.home.querySelector('.cinema-disconnect').onclick=()=>this.accountAction('disconnect');}else this.accountAction('start');};
  }

  async accountAction(action) {
    try {
      const data=await this.ws('mediarr/tmdb_account',{action});
      if(!this.alive)return;
      this.accountUrl=data.authorization_url&&/^https:\/\/www\.themoviedb\.org\/auth\/access\?/.test(data.authorization_url)?data.authorization_url:null;
      this.discovery.account=data;this.accountMessage=null;
      if(action==='finish'||action==='disconnect')this.loadDiscovery();
    }catch(error){if(['tmdb_account_auth','tmdb_account_expired'].includes(error?.code))this.accountUrl=null;this.accountMessage=error?.code==='tmdb_read_token_required'?this.label('In den Mediarr-TMDB-Optionen den API Read Access Token hinterlegen.','Set the API Read Access Token in the Mediarr TMDB options.'):error?.code==='unknown_command'?this.label('Für die Kontoverbindung die Mediarr-Integration aktualisieren.','Update Mediarr integration to connect your account.'):this.label('TMDB-Freigabe noch nicht abgeschlossen oder nicht erreichbar.','TMDB authorization is not complete or is unavailable.');}
    finally{if(this.alive)this.render();}
  }

  async play(entry) {
    if(this.playerDialog)return;
    const ref=entry.refs.find(ref=>ref.provider==='plex'&&ref.item.library_key);
    if(!ref)return;
    const dialog=this.playerDialog=document.createElement('dialog');dialog.className='cinema-player-dialog';
    dialog.innerHTML=`<h2>${esc(this.label('Auf welchem Gerät?','Choose a player'))}</h2><div class="cinema-player-list" role="status">${esc(this.label('Plex-Player werden geladen …','Loading Plex players …'))}</div><button class="cinema-player-refresh" type="button">${esc(this.label('Liste aktualisieren','Refresh players'))}</button><button class="cinema-player-close" type="button">${esc(this.label('Schließen','Close'))}</button>`;
    this.shell.append(dialog);dialog.showModal();
    const close=()=>{dialog.close();dialog.remove();this.playerDialog=null;};
    dialog.querySelector('.cinema-player-close').onclick=close;
    dialog.addEventListener('cancel',event=>{event.preventDefault();event.stopPropagation();close();});
    dialog.querySelector('.cinema-player-refresh').onclick=()=>this.loadPlayers(dialog,ref);
    await this.loadPlayers(dialog,ref);
  }

  async loadPlayers(dialog,ref) {
    const refresh=dialog.querySelector('.cinema-player-refresh');refresh.disabled=true;
    try {
      const data=await this.ws('mediarr/players');if(!dialog.isConnected)return;
      const list=dialog.querySelector('.cinema-player-list');
      list.innerHTML=data.players?.length?data.players.map(player=>`<button type="button" data-player="${esc(player.entity_id)}" ${player.available?'':'disabled'}>${esc(player.name)}${!player.available?` · ${esc(player.reason==='disabled'?this.label('In HA deaktiviert','Disabled in HA'):player.reason==='not_loaded'?this.label('Nicht geladen','Not loaded'):this.label('Nicht erreichbar','Unavailable'))}`:''}</button>`).join(''):`<p>${esc(this.label('Kein Plex-Player verfügbar. Öffne Plex auf dem Zielgerät und richte die offizielle Plex-Integration in Home Assistant ein.','No Plex player available. Open Plex on your device and configure the official Plex integration in Home Assistant.'))}</p>`;
      if(data.players?.length&&!data.players.some(player=>player.available)){const hint=document.createElement('p');hint.textContent=this.label('Öffne Plex auf dem Zielgerät, erlaube dort die Fernsteuerung und aktualisiere nach einigen Sekunden die Liste. Deaktivierte Player in HA unter Einstellungen → Geräte & Dienste → Entitäten aktivieren.','Open Plex on the target device, allow remote control and refresh this list after a few seconds. Enable disabled players under HA Settings → Devices & services → Entities.');list.append(hint);}
      list.querySelectorAll('[data-player]').forEach(button=>button.onclick=async()=>{
        button.disabled=true;
        try {
          await this.ws('mediarr/play',{entity_id:button.dataset.player,library_key:ref.item.library_key,...(ref.item.library_scope?{library_scope:ref.item.library_scope}:{})});
          if(dialog.isConnected){list.textContent=this.label('Wiedergabe angefordert.','Playback requested.');void this.loadPlayback();}
        }catch{if(dialog.isConnected){button.disabled=false;const message=document.createElement('p');message.textContent=this.label('Wiedergabe konnte nicht gestartet werden. Prüfe Plex und das Zielgerät.','Could not start playback. Check Plex and the selected device.');list.append(message);}}
      });
    }catch{if(dialog.isConnected)dialog.querySelector('.cinema-player-list').textContent=this.label('Plex-Player nicht erreichbar. Prüfe die Mediarr-Integration.','Plex players unavailable. Check the Mediarr integration.');}
    finally{if(dialog.isConnected)refresh.disabled=false;}
  }

  showTrailer(entry,url,opener) {
    const match=/^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/.exec(url);
    if(!match)return;
    this.closeTrailer(true);this.trailerOpener=opener;
    const window=this.trailerWindow=document.createElement('dialog');
    window.autofocus=true;
    window.className='cinema-trailer-window';window.setAttribute('role','dialog');
    window.setAttribute('aria-label',this.label('Trailer','Trailer')+' · '+entry.title);
    const external=this.label('Auf YouTube öffnen','Open on YouTube');
    window.innerHTML=`<header>
      <strong>${esc(entry.title)}</strong>
      <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(external)}" title="${esc(external)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 18 6M7 6h11v11"/></svg>
      </a>
      <button class="cinema-trailer-close" type="button" aria-label="${esc(this.label('Trailer schließen','Close trailer'))}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
      </button>
    </header><iframe title="${esc(this.label('Trailer zu ','Trailer for ')+entry.title)}" src="https://www.youtube-nocookie.com/embed/${match[1]}?autoplay=1&playsinline=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    this.disposeTrailer=showTrailerLoading(window.querySelector('iframe'),this.label('de','en'));
    window.querySelector('button').onclick=()=>this.closeTrailer();
    window.oncancel=event=>{event.preventDefault();this.closeTrailer();};
    window.onclick=event=>{
      if(event.target!==window)return;
      const rect=window.getBoundingClientRect();
      if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom)this.closeTrailer();
    };
    this.trailerKeyHandler=event=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();this.closeTrailer();}};
    this.shell.addEventListener('keydown',this.trailerKeyHandler,true);
    this.shell.append(window);
    window.showModal();
  }

  closeTrailer(immediate=false) {
    this.trailerExit?.remove();
    this.trailerExit=null;
    if(!this.trailerWindow)return;
    this.disposeTrailer?.();this.disposeTrailer=null;
    this.trailerWindow.querySelector('iframe')?.remove();
    this.trailerWindow.close();
    this.trailerWindow.remove();this.trailerWindow=null;
    this.shell.removeEventListener('keydown',this.trailerKeyHandler,true);
    this.trailerKeyHandler=null;
    if(this.trailerOpener?.isConnected)this.trailerOpener.focus({preventScroll:true});
    this.trailerOpener=null;

    // Playback and modal focus must end immediately. Animate only the empty
    // glass surface. It never contains an iframe or an interactive element.
    if(immediate || !this.shell.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const exit=document.createElement('div');
    if(!exit.showPopover || !exit.animate)return;
    exit.popover='manual';
    exit.className='cinema-trailer-exit';
    exit.setAttribute('aria-hidden','true');
    exit.inert=true;
    this.trailerExit=exit;
    this.shell.append(exit);
    exit.showPopover();
    const remove=()=>{
      exit.remove();
      if(this.trailerExit===exit)this.trailerExit=null;
    };
    exit.animate([{opacity:.85,transform:'scale(1)'},{opacity:0,transform:'scale(.96)'}],
      {duration:160,easing:'ease-out'}).finished.then(remove,remove);
  }

  scheduleSearch() {
    // Keep typed text local until the user explicitly requests discovery.
    super.scheduleSearch(true);
  }

  renderSearch() {
    const query=this.input.value.trim().toLocaleLowerCase();
    const ids=new Set(this.catalog.map(identity));
    this.searchText ||= new WeakMap();
    const visible=this.entries.filter(entry=>{
      if(ids.has(entryIdentity(entry)))return true;
      const text=`${entry.title} ${entry.year} ${entry.summary}`;
      let indexed=this.searchText.get(entry);
      if(indexed?.text!==text){
        indexed={text,lower:text.toLocaleLowerCase()};
        this.searchText.set(entry,indexed);
      }
      return indexed.lower.includes(query);
    });
    // Results only show posters. Load full backdrops when opening details.
    this.shell.querySelector('.mediarr-search-status').textContent=`${visible.length} ${this.label('Treffer · Deine Mediathek und neue Titel','matches · Your library and new titles')}`;
    if(this.catalogButton)this.catalogButton.hidden=query.length<2 || this.searchPage>0;
    if(this.catalogButton)this.catalogButton.disabled=this.searching;
    this.searchStatus.textContent=this.searching?this.label('Suche läuft …','Searching …'):this.searchError?this.label('Katalogsuche nicht verfügbar. Treffer aus deinen Daten werden angezeigt.','Catalog search unavailable. Showing matches from your data.'):query.length<2?this.label('Ab zwei Zeichen ist die Katalogsuche verfügbar.','Type two characters to enable catalog search.'):'';
    const resultsMarkup=visible.slice(0,this.localLimit).map((entry,index)=>`<button type="button" class="cinema-search-result" data-select-key="${esc(entry.key)}"><span class="cinema-result-poster">${entry.poster?`<img loading="lazy" fetchpriority="${index<4?'high':'auto'}" ${posterSource(entry.poster)} alt="">`:'<ha-icon icon="mdi:movie-open-outline"></ha-icon>'}${downloadBadge(entry,this.label.bind(this))}</span><span class="cinema-result-copy"><strong>${esc(entry.title)}</strong><small>${esc([entry.year,entry.kind==='tv'?this.label('Serie','Series'):this.label('Film','Movie'),entry.rating?`★ ${entry.rating}`:''].filter(Boolean).join(' · '))}</small><span>${esc(entry.summary)}</span></span><span class="cinema-availability cinema-availability-${entry.stage}">${esc(this.status(entry))}</span></button>`).join('')||`<p class="cinema-empty">${esc(this.label('Keine passenden Titel gefunden.','No matching titles found.'))}</p>`;
    if(this.resultsMarkup!==resultsMarkup){patchCinemaDOM(this.results,resultsMarkup);this.resultsMarkup=resultsMarkup;}
    this.results.querySelectorAll('[data-select-key]').forEach(button=>button.onclick=()=>this.openDetails(button.dataset.selectKey,button));
    this.moreButton.hidden=visible.length<=this.localLimit && this.searchPage>=this.totalPages;
    this.moreButton.disabled=this.searching;
    this.moreButton.onclick=()=>{if(visible.length>this.localLimit){this.localLimit+=60;this.renderSearch();}else this.searchCatalog(this.searchPage+1);};
    this.bindImages(this.results);
    this.nextSearchObserver?.disconnect();
    this.nextSearchObserver=null;
    if(visible.length>this.localLimit && window.IntersectionObserver && !navigator.connection?.saveData){
      const next=visible.slice(this.localLimit,this.localLimit+(matchMedia('(max-width: 700px)').matches?8:16)).map(entry=>entry.poster).filter(Boolean);
      const observer=this.nextSearchObserver=new IntersectionObserver(changes=>{
        if(observer!==this.nextSearchObserver || !changes.some(change=>change.isIntersecting))return;
        observer.disconnect();
        this.prepareNextPosters('search',next);
      },{rootMargin:'800px 0px'});
      observer.observe(this.moreButton);
    }
  }

  openDetails(key,button) {
    clearTimeout(this.previewTimer);this.previewPoster=null;
    this.returnButton=button;
    this.returnRail=button?.closest('[data-rail]')?.dataset.rail;
    this.returnSurface=this.scrollSurface();this.previousScroll=this.returnSurface.scrollTop;this.returnKey=key;this.detailKey=key;this.render();this.scrollSurface().scrollTop=0;
    this.shell.querySelector('.cinema-back').focus({preventScroll:true});
  }

  back(restore=true) {
    this.detailKey=null;this.render();
    if(restore){
      (this.returnSurface||this.scrollSurface()).scrollTop=this.previousScroll||0;
      const container=this.returnRail?this.home.querySelector(`[data-rail="${CSS.escape(this.returnRail)}"]`):this.input.value.trim()?this.results:this.home;
      const opener=this.returnButton?.isConnected?this.returnButton:this.returnButton?.matches('.cinema-primary')?this.home.querySelector('.cinema-primary'):container?.querySelector(`[data-select-key="${CSS.escape(this.returnKey)}"]`);
      opener?.focus({preventScroll:true});
    }
  }

  scrollSurface() {
    let node=this.body;
    while(node instanceof HTMLElement) {
      if(/auto|scroll/.test(getComputedStyle(node).overflowY))return node;
      node=node.parentElement||node.getRootNode()?.host;
    }
    return document.scrollingElement;
  }

  queueCover(img,priority,valid=()=>img.isConnected) {
    if(this.alive===false||img.hasAttribute('src')||!img.dataset.cover)return;
    const queue=this.coverQueue ||= new Map();
    if((queue.get(img)?.priority??Infinity)<=priority)return;
    queue.set(img,{priority,valid});
    // Let viewport observers promote newly visible posters before speculative work.
    if(priority>0 && this.shell && !this.prefetchFrame){
      this.prefetchFrame=requestAnimationFrame(()=>{
        this.prefetchFrame=null;
        this.pumpCovers();
      });
    }
    if(!this.prefetchFrame || priority===0)this.pumpCovers();
  }

  pumpCovers() {
    this.activeCovers ||= new Set();
    if(this.alive===false || this.pumping)return;
    this.pumping=true;
    try {
      const tasks=[...(this.coverQueue||[])].sort((a,b)=>a[1].priority-b[1].priority);
      for(const [img,{priority,valid}] of tasks){
        if(!valid()||img.hasAttribute('src')||!img.dataset.cover){this.coverQueue.delete(img);continue;}
        // A slow response already includes any backend queue time. Avoid
        // applying a second backoff and keep two slots for visible covers.
        const urgent=priority<=0.5;
        if(this.activeCovers.size>=6)break;
        if(priority>0 && (this.prefetchFrame || this.prefetchCount>=4 ||
          [...this.activeCovers].some(active=>active._visibleCover)))break;
        img._visibleCover=priority===0;
        if(priority>0)this.prefetchCount=(this.prefetchCount||0)+1;
        this.coverQueue.delete(img);
        this.activeCovers.add(img);
        const release=()=>{
          clearTimeout(timer);
          img.removeEventListener('load',release);
          img.removeEventListener('error',release);
          delete img._releaseCover;
          delete img._visibleCover;
          if(this.activeCovers.delete(img) && priority>0)this.prefetchCount--;
          this.pumpCovers();
        };
        img._releaseCover=release;
        const timer=setTimeout(()=>{
          if(!img.complete){
            img.removeAttribute('src');
            img.dispatchEvent(new Event('error'));
          }
          release();
        },15000);
        img.addEventListener('load',release);
        img.addEventListener('error',release);
        img.loading='eager';
        img.fetchPriority=urgent?'high':'low';
        img.src=img._alternate||img.dataset.cover;
        if(img._preparedGroup){
          img.decode().catch(()=>{
            const active=this.nextImages?.get(img._preparedGroup);
            if(active?.get(img.dataset.cover)===img)active.delete(img.dataset.cover);
          });
        }
      }
    } finally { this.pumping=false; }
  }

  watchCovers(root) {
    if(!window.IntersectionObserver)return;
    const search=root===this.results;
    const name=search?'resultCovers':'railCovers';
    this[name]?.disconnect();
    if(search){
      this.nearResults?.disconnect();
      const near=this.nearResults=new IntersectionObserver(changes=>{
        if(this.nearResults!==near)return;
        for(const {target:img,isIntersecting} of changes){
          if(isIntersecting)this.queueCover(img,1);
          else this.coverQueue?.delete(img);
        }
      },{rootMargin:'250px 0px'});
    }
    const observer=this[name]=new IntersectionObserver(changes=>{
      if(this[name]!==observer)return;
      for(const {target:img,isIntersecting} of changes){
        if(img._releaseCover)img._visibleCover=isIntersecting;
        if(isIntersecting){
          if(img._releaseCover)img.fetchPriority='high';
          this.queueCover(img,0);
        }else if(this.coverQueue?.get(img)?.priority===0){
          this.coverQueue.get(img).priority=1;
        }
      }
      this.pumpCovers();
    });
    for(const img of root.querySelectorAll('img[data-cover]')){
      if(img.getAttribute('fetchpriority')==='high')this.queueCover(img,0);
      if(!img.hasAttribute('src')||img._releaseCover){
        observer.observe(img);
        if(search)this.nearResults.observe(img);
      }
    }
  }

  // Reuse loaded nodes across expansions, including with a cold HTTP cache.
  prepareNextPosters(group,urls,atEdge=false) {
    if(navigator.connection?.saveData || !urls.length){
      this.nextImages?.delete(group);
      return;
    }
    this.nextImages ||= new Map();
    const previous=this.nextImages.get(group);
    const images=new Map();
    this.nextImages.set(group,images);
    for(const url of new Set(urls)){
      const img=previous?.get(url)||new Image();
      images.set(url,img);
      if(!img.src){
        img.alt='';
        img.dataset.cover=url;
        img._preparedGroup=group;
        const page=group==='library'?Math.floor((images.size-1)/24):0;
        img._nearEdge=atEdge && images.size<=8;
        this.queueCover(img,img._nearEdge?0.5:2+page,()=>!navigator.connection?.saveData &&
          this.nextImages?.get(group)?.get(url)===img);
      }
    }
  }

  useNextPosters(root,group) {
    const images=this.nextImages?.get(group);
    if(!images?.size)return;
    for(const img of root.querySelectorAll('img')){
      const url=img.dataset.cover||img.getAttribute('src');
      const prepared=images.get(url);
      if(!prepared || img._artBound)continue;
      images.delete(url);
      if(!prepared.src || (prepared.complete && !prepared.naturalWidth))continue;
      delete prepared._preparedGroup;
      if(!img.dataset.cover)delete prepared.dataset.cover;
      img.replaceWith(prepared);
    }
    if(group==='library' && this.libraryPage){
      for(const url of images.keys())if(!this.libraryPage.includes(url))images.delete(url);
    }
    if(!images.size)this.nextImages.delete(group);
  }

  libraryBudget(delta,elapsed,width,now) {
    // Two rail widths per second. Ignore the first poster's scroll snap inset.
    if(delta>4 && width>0 && delta*1000>=2*width*Math.max(16,elapsed)){
      this.libraryBoostUntil=now+1500;
    }
    return now<this.libraryBoostUntil?96:72;
  }

  watchLibraryExpansion(rail) {
    const controller=this.libraryScroll=new AbortController();
    const {signal}=controller;
    let frame,last=performance.now(),left=rail.scrollLeft,capacity=0,near=false;
    const prepare=()=>{
      if(signal.aborted || this.home.hidden)return;
      const now=performance.now(),width=rail.clientWidth,x=rail.scrollLeft;
      if(Math.abs(x-left)>4)this.libraryMotionUntil=now+250;
      const budget=this.libraryBudget(x-left,now-last,width,now);
      last=now;
      left=x;
      const edge=rail.scrollWidth-width-x<width*0.75;
      // Let the extra page drain on expansion instead of discarding it on slow scroll.
      if(capacity>=budget && (!edge || near))return;
      capacity=Math.max(capacity,budget);
      near=edge;
      this.prepareNextPosters('library',this.libraryPage.slice(0,capacity),edge);
    };
    signal.addEventListener('abort',()=>cancelAnimationFrame(frame),{once:true});
    rail.addEventListener('scroll',prepare,{passive:true,signal});
    // Refill immediately after a 24-item expansion. On first paint give
    // viewport observers a frame to register nearby covers first.
    if(left>4)prepare();
    else frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(prepare);});
  }

  stopPosterLoading() {
    this.libraryScroll?.abort();
    if(navigator.connection?.saveData)this.nextImages?.delete('library');
    this.railCovers?.disconnect();
    this.railCovers=null;
    clearTimeout(this.bannerDelay);
    this.bannerObserver?.disconnect();
    this.bannerObserver=null;
    this.railObserver?.disconnect();
    this.railObserver=null;
    this.posterObservers?.forEach(observer=>observer.disconnect());
    this.posterObservers?.clear();
  }

  watchPosterRails() {
    this.stopPosterLoading();
    this.watchCovers(this.home);
    if(!window.IntersectionObserver || navigator.connection?.saveData){
      retainMediaBackdrops(this.card,'cinema',[]);
      return;
    }
    // Only warm wide artwork for posters the user can actually select.
    // The viewport observer also accounts for horizontal clipping and hidden rails.
    const visible=new Set();
    const banners=this.bannerObserver=new IntersectionObserver(changes=>{
      if(this.bannerObserver!==banners)return;
      for(const {target,isIntersecting} of changes){
        if(isIntersecting)visible.add(target);
        else visible.delete(target);
      }
      const keys=new Set([...visible].map(button=>button.dataset.selectKey));
      const entries=this.entries.filter(entry=>keys.has(entry.key)&&!this.provisionalArtwork(entry,'banner'));
      clearTimeout(this.bannerDelay);
      retainMediaBackdrops(this.card,'cinema',[]);
      const warm=()=>{
        if(this.bannerObserver!==banners||this.home.hidden)return;
        // Avoid spending bandwidth on background banners while posters fly by.
        // Explicit hover and keyboard previews have their own immediate path.
        const remaining=this.libraryMotionUntil-performance.now();
        if(remaining>0){
          this.bannerDelay=setTimeout(warm,remaining);
          return;
        }
        const expanding=[...(this.nextImages?.values()||[])].some(group=>
          [...group.values()].some(img=>img._releaseCover && img._nearEdge));
        if(expanding || [...visible].some(node=>{
          const img=node.querySelector('img');
          return img?._releaseCover || this.coverQueue?.has(img);
        })){
          this.bannerDelay=setTimeout(warm,80);
          return;
        }
        retainMediaBackdrops(this.card,'cinema',entries);
      };
      this.bannerDelay=setTimeout(warm,50);
    });
    this.home.querySelectorAll('.cinema-poster,.cinema-upcoming-card').forEach(button=>banners.observe(button));
    // A rail clips its children horizontally. Observe the rail in the page
    // first so offscreen rows don't all start fetching at once.
    const observers=this.posterObservers=new Map();
    const rows=this.railObserver=new IntersectionObserver(changes=>{
      if(this.railObserver!==rows)return;
      for(const {target:rail,isIntersecting} of changes){
        if(!isIntersecting){
          for(const img of rail.querySelectorAll('img[data-cover]'))this.coverQueue?.delete(img);
          if(rail.dataset.rail==='library'){
            this.libraryScroll?.abort();
            this.nextImages?.delete('library');
          }
          observers.get(rail)?.disconnect();
          observers.delete(rail);
          continue;
        }
        // Phones show fewer than three posters at once, desktops up to six.
        const mobile=matchMedia('(max-width: 700px)').matches;
        const ahead=mobile?'300%':'200%';
        const posters=new IntersectionObserver(items=>{
          if(observers.get(rail)!==posters)return;
          // The More button takes a poster slot. A rapid jump to the end
          // should also prepare the partly clipped poster beside this screen.
          if(rail.scrollLeft>0 && rail.scrollWidth-rail.clientWidth-rail.scrollLeft<4){
            const last=[...rail.querySelectorAll('.cinema-poster-art img[data-cover]')].slice(mobile?-3:-6);
            for(const img of last)this.queueCover(img,0);
          }
          for(const {target:img,isIntersecting:near} of items){
            if(!near){this.coverQueue?.delete(img);continue;}
            if(img.dataset.cover){
              const box=rail.getBoundingClientRect();
              const bounds=img.getBoundingClientRect();
              const visible=bounds.right>box.left && bounds.left<box.right &&
                bounds.bottom>0 && bounds.top<innerHeight;
              this.queueCover(img,visible?0:1);
              continue;
            }
            posters.unobserve(img);
            if(img.matches('[data-more]')){
              const atEdge=rail.scrollWidth-rail.clientWidth-rail.scrollLeft<4;
              this.prepareNextPosters(rail.dataset.rail,this.nextRailPosters.get(rail.dataset.rail)||[],atEdge);
              continue;
            }
            if(!img.complete)img.loading='eager';
          }
        },{root:rail,rootMargin:'0px '+ahead+' 0px 40%'});
        observers.set(rail,posters);
        const more=rail.querySelector('[data-more]');
        if(rail.dataset.rail==='library'){
          this.libraryScroll?.abort();
          if(more)this.watchLibraryExpansion(rail);
          else this.nextImages?.delete('library');
        }else if(more)posters.observe(more);
        rail.querySelectorAll('.cinema-poster-art img').forEach(img=>{
          if(!img.complete||img.dataset.cover)posters.observe(img);
        });
      }
    },{rootMargin:'120px 0px'});
    this.home.querySelectorAll('.cinema-rail').forEach(rail=>rows.observe(rail));
  }

  bindImages(root) {
    if(root===this.home){
      for(const rail of root.querySelectorAll('[data-rail]'))this.useNextPosters(rail,rail.dataset.rail);
      this.watchPosterRails();
    }else if(root===this.results){
      this.useNextPosters(root,'search');
      this.watchCovers(root);
    }
    this.artworkTimers ||= new Set();
    root.querySelectorAll('img').forEach(img=>{
      img.onerror=null;
      const fallback=()=>{
        const alternate=this.localArtwork?.get(img.getAttribute('src'));
        if(!alternate)return false;
        clearTimeout(img._artRetry);
        this.artworkTimers.delete(img._artRetry);
        img._artRetry=null;
        if(img.dataset.cover){
          img._alternate=alternate;
          img.removeAttribute('src');
          img.hidden=false;
          // Finish dispatching the original error before installing listeners
          // for the replacement. Both images consume the same queue budget.
          queueMicrotask(()=>this.queueCover(img,0));
        }else img.src=alternate;
        return true;
      };
      if(img._artBound){
        if(img._artFailed){
          const renewed=this.localArtwork?.get(img.dataset.cover);
          if(renewed&&img._alternate&&img._alternate!==renewed){
            clearTimeout(img._artRetry);
            this.artworkTimers.delete(img._artRetry);
            img._artRetry=null;
            img._alternate=renewed;
            img.removeAttribute('src');
            img.hidden=false;
            this.queueCover(img,0);
          }else fallback();
        }
        return;
      }
      img._artBound=true;
      img.addEventListener('load',()=>{img._artFailed=false;img._artAttempts=0;img.hidden=false;clearTimeout(img._artRetry);this.artworkTimers.delete(img._artRetry);img._artRetry=null;});
      const scheduleRetry=()=>{
        if(img._artRetry)return;
        const attempts=img._artAttempts=(img._artAttempts||0)+1;
        const delay=Math.min(300000,15000*2**Math.min(attempts-1,5));
        img._artRetry=setTimeout(()=>{
          this.artworkTimers.delete(img._artRetry);img._artRetry=null;
          if(!this.alive||!img.isConnected)return;
          if(document.visibilityState!=='visible'||img.parentElement?.closest('[hidden]'))return scheduleRetry();
          if(img.dataset.cover){
            img.hidden=false;
            img._alternate=this.localArtwork?.get(img.dataset.cover)||null;
            img.removeAttribute('src');
            this.queueCover(img,1);
          }else img.src=img.getAttribute('src');
        },delay);
        this.artworkTimers.add(img._artRetry);
      };
      img.addEventListener('error',()=>{img._artFailed=true;if(fallback())return;img.hidden=true;scheduleRetry();});
    });
  }
  destroy() {
    this.alive=false;
    cancelAnimationFrame(this.prefetchFrame);this.coverQueue?.clear();
    this.nearResults?.disconnect();
    this.nearResults=null;
    this.resultCovers?.disconnect();
    this.resultCovers=null;
    for(const img of this.activeCovers||[])img._releaseCover?.();
    this.nextSearchObserver?.disconnect();this.nextImages?.clear();clearTimeout(this.initialArtworkTimer);this.stopPosterLoading();retainMediaBackdrops(this.card,'cinema',[]);clearInterval(this.playbackTimer);this.closeTrailer(true);for(const timer of this.artworkTimers||[])clearTimeout(timer);this.artworkTimers?.clear();++this.discoveryVersion;++this.collectionVersion;if(this.playerDialog){this.playerDialog.close();this.playerDialog.remove();this.playerDialog=null;}super.destroy();this.card.classList.remove('mediarr-cinema');}
}
