// The direct iframe is already configured by Cinema. Attach feedback before
// connecting it to the document, without delaying or replacing navigation.
export function showTrailerLoading(frame,language) {
  const dialog=frame.closest('dialog');
  const loading=document.createElement('div');
  loading.className='cinema-trailer-loading';
  loading.setAttribute('role','status');
  loading.textContent=language==='de'?'Trailer wird geladen …':'Loading trailer…';
  dialog.append(loading);

  // The cross-origin load event signals navigation, not playback.
  const loaded=()=>{
    loading.remove();
    dialog.classList.add('trailer-loaded');
  };
  // Key events inside YouTube do not bubble out of its cross-origin frame.
  // On fullscreen exit, restore a keyboard target inside this dialog.
  const fullscreenChanged=()=>{
    if(dialog.open && !dialog.ownerDocument.fullscreenElement){
      dialog.querySelector('.cinema-trailer-close')?.focus({preventScroll:true});
    }
  };
  frame.addEventListener('fullscreenchange',fullscreenChanged);
  frame.addEventListener('load',loaded,{once:true});
  return ()=>{
    frame.removeEventListener('fullscreenchange',fullscreenChanged);
    frame.removeEventListener('load',loaded);
    loading.remove();
  };
}
