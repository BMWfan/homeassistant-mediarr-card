// Optional local browser diagnostic. Run before opening Mediarr in the same tab.
// Only observes completed same-origin Mediarr images. No requests, persistent
// storage, titles, identifiers, address output or changes to Home Assistant.
(() => {
  const started = performance.now();
  const rows = [];
  // Track one horizontal screenful of the library, including unscheduled slots.
  const row = {status:'not_seen', count:0, ready:0};
  let reference, rail, frame, lastScan = -Infinity, clicked, origin, stopped = false;
  function click() {
    if (!reference) clicked = performance.now();
  }
  function locate(root) {
    const found = root.querySelector('[data-rail="library"]');
    if (found && found.getBoundingClientRect().width) return found;
    for (const host of root.querySelectorAll('*')) {
      if (host.shadowRoot) {
        const nested = locate(host.shadowRoot);
        if (nested) return nested;
      }
    }
  }
  function watch() {
    if (stopped) return;
    const now = performance.now();
    if (reference && (!rail.isConnected || document.hidden)) {
      row.status = 'interrupted';
      return;
    }
    if (!rail?.isConnected && now - lastScan >= 75) {
      lastScan = now;
      rail = locate(document.querySelector('mediarr-overlay-host')?.shadowRoot || document);
    }
    if (rail?.isConnected) {
      const bounds = rail.getBoundingClientRect();
      const slots = [...rail.querySelectorAll('.cinema-poster')].filter(el => {
        const box = el.getBoundingClientRect();
        return box.width && box.right > Math.max(0,bounds.left) && box.left < Math.min(innerWidth,bounds.right);
      });
      if (!slots.length && reference) {
        row.status = 'interrupted';
        return;
      }
      if (slots.length) {
        const keys = slots.map(el => el.dataset.selectKey);
        if (!reference) {
          reference = keys;
          origin = clicked ?? now;
          Object.assign(row,{status:'incomplete',count:keys.length,
            start:clicked == null?'rail':'last_click',railMs:Math.round(now-origin)});
        }
        if (keys.length !== reference.length || keys.some((key,i)=>key!==reference[i])) {
          row.status = 'changed';
          return;
        }
        const images = slots.map(el => el.querySelector('img'));
        row.ready = images.filter(img => img?.complete && img.naturalWidth > 0).length;
        if (row.ready && row.firstMs == null) row.firstMs = Math.round(now-origin);
        if (row.ready === row.count) {
          row.status = 'complete';
          row.rowMs = Math.round(now-origin);
          row.afterRailMs = row.rowMs-row.railMs;
          return;
        }
      }
    }
    frame = requestAnimationFrame(watch);
  }
  function visibility() {
    if (document.hidden && ['not_seen','incomplete'].includes(row.status)) {
      row.status = 'interrupted';
      cancelAnimationFrame(frame);
    }
  }
  document.addEventListener('visibilitychange',visibility);
  document.addEventListener('click',click,true);
  frame = requestAnimationFrame(watch);

  const observer = new PerformanceObserver(list => {
    for (const r of list.getEntries()) {
      if (r.startTime < started || rows.length >= 250) continue;
      const url = new URL(r.name);
      if (url.origin !== location.origin) continue;
      const local = /^\/local\/mediarr\/cache\/plex_[\da-f]{16}_\d+_(poster|backdrop)_[\da-f]{16}\.jpg$/.exec(url.pathname);
      const library = /^\/api\/mediarr\/library_image\/\d+\/\d+(\/art)?$/.exec(url.pathname);
      if (!local && !library) continue;
      // Cached responses may replay Server-Timing from an older request.
      const timing = library && r.transferSize > 0 && r.serverTiming?.find(t => /^mediarr_(plex|memory|disk)$/.test(t.name));
      rows.push({
        startMs: Math.round(r.startTime - started),
        backend: timing ? timing.name.slice(8) : null,
        backendMs: timing ? Math.round(timing.duration) : null,
        source: local ? 'sensor' : 'library',
        type: (local ? local[1] === 'backdrop' : library[1]) ? 'banner' : 'cover',
        beforeRequestMs: r.requestStart ? Math.round(r.requestStart - r.startTime) : null,
        firstByteMs: r.requestStart && r.responseStart ? Math.round(r.responseStart - r.requestStart) : null,
        transferMs: r.responseStart ? Math.round(r.responseEnd - r.responseStart) : null,
        totalMs: Math.round(r.duration),
        bytes: r.transferSize,
        status: r.responseStatus || null,
      });
    }
    if (rows.length >= 250) observer.disconnect();
  });
  function finish() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange',visibility);
    document.removeEventListener('click',click,true);
    clearTimeout(timer);
    observer.disconnect();
    rows.sort((a,b) => a.startMs - b.startMs);
    console.table(rows);
    console.log(JSON.stringify({row}));
    console.log(JSON.stringify(rows));
  }
  const timer = setTimeout(finish, 45000);
  observer.observe({type: 'resource'});
  console.log('Mediarr · Messung gestartet. Jetzt im selben Tab öffnen. Ausgabe nach 45 Sekunden (max. 250 Bilder).');
})();
