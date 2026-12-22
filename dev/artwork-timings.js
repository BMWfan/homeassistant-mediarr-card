// Optional local browser diagnostic. Run before opening Mediarr in the same tab.
// Only observes completed same-origin Mediarr images. No requests, persistent
// storage, titles, identifiers, address output or changes to Home Assistant.
(() => {
  const started = performance.now();
  const rows = [];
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
    if (rows.length >= 250) finish();
  });
  function finish() {
    clearTimeout(timer);
    observer.disconnect();
    rows.sort((a,b) => a.startMs - b.startMs);
    console.table(rows);
    console.log(JSON.stringify(rows));
  }
  const timer = setTimeout(finish, 45000);
  observer.observe({type: 'resource'});
  console.log('Mediarr · Messung gestartet. Jetzt im selben Tab öffnen. Ausgabe nach 45 Sekunden oder 250 Bildern.');
})();
