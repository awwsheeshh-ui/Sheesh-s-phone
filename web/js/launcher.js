(() => {
  // Temporary bootstrap: load last known-good launcher, then apply Music Store defaults.
  // Full inlined restore lands in the feature PR.
  const GOOD = 'https://raw.githubusercontent.com/awwsheeshh-ui/Shytphone/cd5390b62e0aab59dc2f27c74299860477c27b5c/web/js/launcher.js';
  const run = (code) => {
    const old = "const UNINSTALLED_KEY='shytphone-uninstalled-apps-v1';\n  const uninstalledApps=new Set(read(UNINSTALLED_KEY,[]));";
    const neu = "const UNINSTALLED_KEY='shytphone-uninstalled-apps-v1';\n  const DEFAULT_UNINSTALLED=['musicPulse','musicStudio','musicAtlas'];\n  const uninstalledApps=new Set(read(UNINSTALLED_KEY,null)??DEFAULT_UNINSTALLED);\n  DEFAULT_UNINSTALLED.forEach(id=>{\n    const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>(node.dataset.launcherId||node.dataset.open)===id);\n    if(el&&uninstalledApps.has(id))el.hidden=true;\n  });";
    if (code.includes(old)) code = code.replace(old, neu);
    // eslint-disable-next-line no-eval
    eval(code);
  };
  fetch(GOOD, { cache: 'no-store' })
    .then((r) => {
      if (!r.ok) throw new Error('launcher fetch failed ' + r.status);
      return r.text();
    })
    .then(run)
    .catch((err) => {
      console.error('[Shytphone] launcher restore failed', err);
    });
})();
