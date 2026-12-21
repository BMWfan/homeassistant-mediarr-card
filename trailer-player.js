import {plyrScript,plyrCSS,plyrIcons} from './plyr-vendor.js';

// Only validated video IDs and two fixed locale values enter this document.
// The YouTube SDK and Plyr run in an opaque origin without dashboard access.
function playerDocument(id,lang) {
  return `<!doctype html><html lang="${lang}"><head>
<meta charset="utf-8"><base href="about:srcdoc"><meta name="referrer" content="strict-origin-when-cross-origin">
<style>${plyrCSS}
html,body,#player,.plyr{margin:0;width:100%;height:100%;overflow:hidden;background:#080f17;color:white;font:14px system-ui}
.plyr{--plyr-color-main:#6ce6ed;--plyr-video-control-color-hover:#07151e;
 --plyr-control-radius:18px;--plyr-range-thumb-height:13px;--plyr-range-track-height:4px;
 --plyr-video-controls-background:linear-gradient(transparent,rgba(5,14,24,.94));
 --plyr-control-icon-size:18px;--plyr-control-spacing:11px}
.plyr__control--overlaid{background:#6ce6ed;color:#07151e;box-shadow:0 6px 32px #05131e66}
.plyr--video .plyr__controls{
  --inset:clamp(8px,2.4vw,36px);
  left:var(--inset);bottom:var(--inset);width:calc(100% - 2 * var(--inset));
  padding:clamp(6px,1vw,12px) clamp(10px,1.3vw,20px);
  background:linear-gradient(115deg,#203447bd,#091625cc);
  border:1px solid #e1fbff38;border-radius:clamp(18px,2.4vw,32px);
  -webkit-backdrop-filter:blur(22px) saturate(1.35);backdrop-filter:blur(22px) saturate(1.35);
  box-shadow:inset 0 1px #ffffff12,0 6px 26px #0005;
  font-variant-numeric:tabular-nums
}
.plyr--video .plyr__progress input{color:#6ce6ed;filter:drop-shadow(0 0 5px #6ce6ed85)}
.plyr--video .plyr__progress{--plyr-range-thumb-background:#cbfcff}
.plyr--video.plyr--hide-controls .plyr__controls{opacity:0;pointer-events:none}
.plyr--video .plyr__time{font-size:clamp(12px,1.4vw,15px)}
@media(max-width:500px){
  .plyr--video .plyr__controls{padding:5px 7px}
  .plyr__controls .plyr__control{min-height:36px;min-width:36px}
  .plyr__controls .plyr__volume{min-width:36px;width:36px;flex:none}
}
@media(max-width:320px){.plyr__controls .plyr__time{display:none}}
.plyr button:focus-visible{outline:2px solid #fff;outline-offset:2px}
@media(max-width:500px){.plyr{--plyr-control-spacing:7px;--plyr-control-icon-size:16px}.plyr--full-ui .plyr__volume input[type=range]{display:none}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
.startup{
  position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:5;
  white-space:nowrap;pointer-events:none;font:600 15px/1.3 system-ui
}
.startup button{background:#6ce6ed;color:#07151e;border:0;border-radius:32px;
  padding:13px 22px;cursor:pointer;pointer-events:auto;font:inherit;box-shadow:0 4px 24px #6ce6ed40}
.startup button:focus-visible{outline:2px solid white;outline-offset:3px}
.startup:not([hidden]) ~ .plyr .plyr__control--overlaid{display:none}
</style></head><body>
<div class="startup">
  <button type="button" hidden><span aria-hidden="true">▶　</span>${lang==='de'?'Trailer starten':'Play trailer'}</button>
</div>
<div hidden>${plyrIcons}</div><div id="player" data-plyr-provider="youtube" data-plyr-embed-id="${id}"></div>
<script>${plyrScript}</script>
<script>
const report=type=>parent.postMessage('mediarr-trailer:'+type,'*');
const lang=document.documentElement.lang;
document.addEventListener('error',event=>{
  if(event.target instanceof HTMLScriptElement)report('failed');
},true);
const player=new Plyr('#player',{
  autoplay:true,playsinline:true,ratio:'16:9',hideControls:true,loadSprite:false,
  storage:{enabled:false},keyboard:{focused:true,global:true},hl:lang,
  youtube:{noCookie:true,customControls:true,rel:0,playsinline:1},
  urls:{youtube:{api:'data:application/json,%7B%7D'}},
  controls:['play-large','play','progress','current-time','mute','volume','fullscreen'],
  i18n:lang==='de'?{play:'Abspielen',pause:'Pause',mute:'Stummschalten',unmute:'Ton einschalten',
    volume:'Lautstärke',seek:'Spulen',enterFullscreen:'Vollbild',exitFullscreen:'Vollbild beenden',
    currentTime:'Wiedergabezeit',duration:'Dauer'}:{}
});
// Plyr can be ready long before YouTube actually starts. Only confirmed
// playback dismisses the initial UI. Never retry a pause or change volume.
const startup=document.querySelector('.startup');
const start=startup.querySelector('button');
let promptTimer;
function started(){
  clearTimeout(promptTimer);
  startup.hidden=true;
  report('presented');
}
function offerPlay(){
  if(startup.hidden)return;
  start.hidden=false;
  report('presented');
}
player.on('playing',started);
player.on('ready',()=>{
  report('ready');
  const video=player.embed;
  const state=video.getPlayerState?.();
  if(state===1 || startup.hidden)return started();
  promptTimer=setTimeout(offerPlay,1200);
  // Only an unstarted or cued video needs an explicit start request.
  if(state===-1 || state===5)video.playVideo();
  else if(state!==3)offerPlay();
});
start.addEventListener('click',()=>player.embed.playVideo());
player.on('error',()=>report('failed'));
// Let Plyr decide when it is safe to hide controls (seeking, touch, pause).
player.on('controlshidden',()=>{if(startup.hidden)report('idle');});
player.on('controlsshown',()=>report('active'));
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!document.fullscreenElement&&!player.fullscreen.active)report('close');
});
</script></body></html>`;
}

export function mountTrailerPlayer(frame,id,language,close) {
  if(!/^[A-Za-z0-9_-]{11}$/.test(id))throw new Error('Invalid video');
  const nativeFrame=frame.cloneNode(false);
  const dialog=frame.closest('dialog');
  // The dialog survives SDK startup and frame replacement. Never look
  // inside the external frame or classify the page returned by YouTube.
  const loading=document.createElement('div');
  loading.className='cinema-trailer-loading';
  loading.setAttribute('role','status');
  loading.textContent=language==='de'?'Trailer wird geladen …':'Loading trailer…';
  dialog.append(loading);
  const presented=()=>loading.remove();
  const detach=()=>{
    dialog.classList.remove('trailer-idle');
    clearTimeout(timer);
    window.removeEventListener('message',onMessage);
  };
  const dispose=()=>{
    detach();
    nativeFrame.removeEventListener('load',presented);
    presented();
  };
  const fallback=()=>{
    detach();
    if(!frame.isConnected)return;
    if(!loading.isConnected)dialog.append(loading);
    nativeFrame.addEventListener('load',presented,{once:true});
    frame.replaceWith(nativeFrame);
  };
  const onMessage=event=>{
    if(event.source!==frame.contentWindow || event.origin!=='null' || !frame.isConnected)return;
    if(event.data==='mediarr-trailer:idle')dialog.classList.add('trailer-idle');
    if(event.data==='mediarr-trailer:active')dialog.classList.remove('trailer-idle');
    if(event.data==='mediarr-trailer:presented')presented();
    if(event.data==='mediarr-trailer:ready')clearTimeout(timer);
    if(event.data==='mediarr-trailer:failed')fallback();
    if(event.data==='mediarr-trailer:close')close();
  };
  const timer=setTimeout(fallback,9000);
  window.addEventListener('message',onMessage);
  frame.referrerPolicy="origin";
  frame.allow="autoplay *; fullscreen *; encrypted-media *; picture-in-picture *";
  frame.setAttribute('sandbox','allow-scripts');
  frame.srcdoc=playerDocument(id,language==='de'?'de':'en');
  return dispose;
}
