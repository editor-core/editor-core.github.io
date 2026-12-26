// The page's loader (notes/page-design.md, Where it lives; notes/book/loading.md): Fresh's scripts and style put into the
// page in the order files.json gives, from one of two places:
//   local:  this repository served as it is (editor/index.html): the files by their paths
//   closed: the closed site (site/index.html): after sign-in, the private data repository read through GitHub's API with
//           the person's token: Fresh as one file, app/fresh.json (tools/to-site.sh: files.json and every script and
//           style with its path), asked for side by side with the sign-in check and with the file of the map last shown,
//           so the page waits for three requests in a row, not for one per script; each script put in the page as its
//           own piece named by its path (//# sourceURL), so an error names the source file and its line; the maps/
//           folder listed for the page
// Then window.FreshSource: { name, maps() -> [{ name, path, size }], read(path) -> text, bytes(path) -> Uint8Array, first } for
// the maps kept there (none locally; first: { path, got } the map last shown and its file asked for, else none), and the
// page started (FreshPage.start).
(function () {
  'use strict';
  var me = document.currentScript, how = me.getAttribute('data-source') || 'local';
  // the theme kept (editor/themes.js, rows 24g and P1) on html before the page is built: none for White and blue, the
  // default, which keeps no key; a removed theme's key moved to its heir (FreshThemes.OLD, the same table, as today's head)
  try {
    var th = localStorage.getItem('fresh-theme'), OLDTH = { 'fog-grey': 'fog', 'fog-dark': 'fog', 'fog-new': 'fog', 'fog-blue': 'fog', 'fog-light': 'fog', 'washi-plain': 'washi', grey: null, 'manga-light': 'manga',
      'cast-iron-brushed': 'cast-iron', dark: 'dark-flat', linen: 'linen-blue', white: null, neutral: null, pathwaydesigner: null };
    if (th !== null && Object.prototype.hasOwnProperty.call(OLDTH, th)) { th = OLDTH[th]; if (th) localStorage.setItem('fresh-theme', th); else localStorage.removeItem('fresh-theme'); }
    if (th) document.documentElement.setAttribute('data-theme', th);
  } catch (e) {}

  function addScript(src) {
    return new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = src;
      s.onload = function () { if (/^blob:/.test(src)) URL.revokeObjectURL(src); ok(); }; s.onerror = function () { no(new Error('not loaded: ' + src)); };
      document.head.appendChild(s);
    });
  }
  function addStyle(href) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); }
  async function inOrder(list, url) { for (var i = 0; i < list.length; i++) await addScript(await url(list[i])); }

  function local() {
    var root = new URL('..', me.src).href;
    return {
      name: null,
      url: function (p) { return root + p; },
      files: function () { return fetch(root + 'editor/files.json', { cache: 'no-store' }).then(function (r) { return r.json(); }); },
      maps: function () { return Promise.resolve([]); },
      script: function (p) { return addScript(root + p); },   // a file loaded when first asked (editor/vendor/, row 29w)
      asset: function (p) { return fetch(root + p).then(function (r) { if (!r.ok) throw new Error(p + ': ' + r.status); return r.arrayBuffer(); }).then(function (a) { return new Uint8Array(a); }); },
      read: function () { return Promise.reject(new Error('no maps kept here')); }
    };
  }

  // GitHub's API, or in a browser driven by a test that asks (fresh-api-test, row 29r) the page's own address under
  // fresh-api-test/, where the test's server plays GitHub: Playwright routes no request of a service worker outside
  // Chromium, so the worker (site/sw.js, told by ?api=test) and the page read the same address the server answers.
  // Same origin, so the page's connect-src ('self') covers it; a real browser never takes it (navigator.webdriver).
  var GH = 'https://api.github.com/repos/', TESTAPI = false;
  try { if (how !== 'local' && navigator.webdriver && localStorage.getItem('fresh-api-test')) { GH = new URL('fresh-api-test/repos/', me.src).href; TESTAPI = true; } } catch (x) {}
  window.FreshGitHub = GH;   // editor/offline.js reads the worker's copies by it

  // the closed site: the data repository's name and the token typed once, kept in this browser
  var KEY = 'fresh-sign-in', LAST = 'fresh-last-kept';   // LAST: the kept map last shown, written by the page (page.js remember)
  // Two keys (row 34c1): the sign-in is the closed site's way in (Fresh itself and maps/ read with it); the write key
  // (fresh-github: { repo, token }) is the place GitHub's, what saves and lists the kept maps go by. It is set from the
  // sign-in at the first sign-in on the closed site (sign.keyed marks it done, so a Disconnect is not undone at the next
  // visit), and typed in Switch's token step (editor/switch.js) on either page. Disconnect drops it alone, with the
  // places.tsv copy (fresh-places); Sign out drops both.
  //   window.FreshKey: { get() -> { repo, token } or null, set(repo, token) -> true if kept, drop() }
  var WKEY = 'fresh-github', PLACES = 'fresh-places';
  window.FreshKey = {
    get: function () { try { var k = JSON.parse(localStorage.getItem(WKEY) || 'null'); return k && k.repo && k.token ? k : null; } catch (x) { return null; } },
    set: function (repo, token) { try { localStorage.setItem(WKEY, JSON.stringify({ repo: repo, token: token })); return true; } catch (x) { return false; } },
    drop: function () { try { localStorage.removeItem(WKEY); localStorage.removeItem(PLACES); } catch (x) {} }
  };
  // a repository's maps read and listed with the write key (row 34c2): Connect on either page lists that repository's maps
  window.FreshGitHubSource = function (key) { var s = closed(key); return { name: s.name, maps: s.maps, read: s.read, config: s.config, sha: s.sha, bytes: s.bytes, github: { repo: key.repo, token: key.token }, first: null }; };
  function keyed(sign) {   // the first sign-in here: the write key set from it, once
    if (sign.keyed) return;
    window.FreshKey.set(sign.repo, sign.token); sign.keyed = true;
    try { localStorage.setItem(KEY, JSON.stringify(sign)); } catch (x) {}
  }
  function closed(sign) {
    var repo = GH + sign.repo, api = repo + '/contents/';
    var head = { Authorization: 'Bearer ' + sign.token };
    var refusedBy = function (r) { var e = new Error('sign-in'); e.signIn = true; e.status = r.status; e.rateZero = r.headers && r.headers.get('x-ratelimit-remaining') === '0'; return e; };
    // a missing file is no sign-in fault: only the token refused (401, 403) or the repository not found with it
    var get = function (p, raw) {   // raw: true the text, 'bytes' a Uint8Array; else the JSON listing
      return fetch(api + p.split('/').map(encodeURIComponent).join('/'), { headers: Object.assign({ Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json' }, head), cache: 'no-store' })
        .then(function (r) {
          if (r.status === 401 || r.status === 403) throw refusedBy(r); if (r.status === 404) { var e = new Error(p + ' is not in the repository'); e.status = 404; throw e; } if (!r.ok) throw new Error(p + ': ' + r.status);
          return raw === 'bytes' ? r.arrayBuffer().then(function (a) { return new Uint8Array(a); }) : raw ? r.text() : r.json().then(function (d) { return dirWhole(p, d).then(function (w) { return w || d; }); });
        });
    };
    // a folder listed whole (row P9; today's core.js dirWhole, 553cd49): GitHub's contents listing stops at 1,000 entries,
    // so past that the folder's git tree is read, in the listing's form; a truncated or refused tree null (the caller
    // keeps the listing it had). tests/unit/dir-whole.test.js runs it against a GitHub played there
    var treeApi = function (p) { return fetch(repo + p, { headers: Object.assign({ Accept: 'application/vnd.github+json' }, head), cache: 'no-store' }); };
    function dirWhole(path, d) {
      if (!Array.isArray(d) || d.length < 1000) return Promise.resolve(d);
      return treeApi('/git/trees/main:' + path.split('/').map(encodeURIComponent).join('/')).then(function (r) { return r.ok ? r.json() : null; }).then(function (t) {
        if (!t || !Array.isArray(t.tree) || t.truncated) return null;
        return t.tree.map(function (e) { return { name: e.path, path: path + '/' + e.path, sha: e.sha, size: e.size, type: e.type === 'tree' ? 'dir' : e.type === 'blob' ? 'file' : e.type }; });
      }).catch(function () { return null; });
    }
    // the map last shown here, if kept in this repository: its file asked for at once (a zip as bytes)
    var last = null; try { last = JSON.parse(localStorage.getItem(LAST) || 'null'); } catch (x) {}
    var first = !location.hash.slice(1) && last && last.repo === sign.repo && typeof last.path === 'string' && /^maps\//.test(last.path) ? { path: last.path, got: get(last.path, /\.zip$/i.test(last.path) ? 'bytes' : true) } : null;
    if (first) first.got.catch(function () {});   // said, or forgotten, by the page when it opens it
    return {
      name: sign.repo,
      github: { repo: sign.repo, token: sign.token },   // the page's place for kept maps (row 34b, lib/places/github.js)
      first: first,
      check: function () { return fetch(repo, { headers: head, cache: 'no-store' }).then(function (r) { if (!r.ok) throw refusedBy(r); }); },
      one: function () { return get('app/fresh.json', true).then(JSON.parse); },
      maps: function () {
        var walk = function (dir) {
          return get(dir).then(function (items) {
            return Promise.all(items.map(function (it) { return it.type === 'dir' ? walk(it.path) : [{ name: it.name, path: it.path, size: it.size, sha: it.sha }]; }));
          }).then(function (ls) { return [].concat.apply([], ls); }, function (e) { if (e.status === 404) return []; throw e; });
        };
        return walk('maps');
      },
      sha: function (p) {   // a file's sha from its folder's listing, which has a save's at once (row 34b)
        return get(p.replace(/\/[^\/]*$/, '')).then(function (items) { var it = items.filter(function (i) { return i.path === p; })[0]; return it ? it.sha : null; });
      },
      read: function (p) { return get(p, true); },
      config: function () { return get('_config.yml', true).then(null, function (e) { if (e.status === 404) return null; throw e; }); },   // the site's _config.yml beside places.tsv, null where it has none (map_ids, row 37c)
      // editor/vendor/ read when first asked (row 29w): copied to app/vendor/ by tools/to-site.sh, a script put in as blob:
      script: function (p) { return get('app/' + p.replace(/^editor\//, ''), true).then(function (t) { return addScript(URL.createObjectURL(new Blob([t + '\n//# sourceURL=' + p + '\n'], { type: 'application/javascript' }))); }); },
      asset: function (p) { return get('app/' + p.replace(/^editor\//, ''), 'bytes'); },
      bytes: function (p) { return get(p, 'bytes'); }   // a set of maps (a zip) read whole
    };
  }

  // Fresh's one file: every script a piece of its own, named by its path, all put in at once and run in their order
  function pieces(one) {
    var blob = function (t, type) { return URL.createObjectURL(new Blob([t], { type: type })); };
    one.styles.forEach(function (x) { addStyle(blob(x[1] + '\n/*# sourceURL=' + x[0] + ' */\n', 'text/css')); });
    return Promise.all(one.scripts.map(function (x) {
      return new Promise(function (ok, no) {
        var s = document.createElement('script'), u = blob(x[1] + '\n//# sourceURL=' + x[0] + '\n', 'application/javascript');
        s.async = false; s.src = u;
        s.onload = function () { URL.revokeObjectURL(u); ok(); }; s.onerror = function () { no(new Error('not loaded: ' + x[0])); };
        document.head.appendChild(s);
      });
    })).then(function () { return one.files; });
  }

  async function start(src) {
    var files;
    if (src.one) {   // the closed site: the sign-in check and Fresh's one file side by side
      var both = await Promise.all([src.check(), src.one().catch(function (e) { return { failed: e }; })]);
      if (both[1].failed) throw both[1].failed;
      files = await pieces(both[1]);
    } else {
      files = await src.files();
      var at = function (part) { return function (f) { return src.url(part + '/' + f); }; };
      for (var i = 0; i < files.style.length; i++) addStyle(await at('editor')(files.style[i]));
      await inOrder(files.lib, at('lib'));
      await inOrder(files.editor, at('editor'));
    }
    window.FreshSource = { name: src.name, maps: src.maps, read: src.read, config: src.config || null, bytes: src.bytes, script: src.script, asset: src.asset, first: src.first || null, github: src.github || null, sha: src.sha || null };
    window.FreshAdapters = files.adapters.map(function (n) { return window[n]; });   // the readers, also for editor/image-save.js (row 28a)
    window.FreshPage.start({ adapters: window.FreshAdapters, sets: (files.sets || []).map(function (n) { return window[n]; }), endings: files.endings });
  }

  // the words of a sign-in refused: a copy of FreshMessages.why (editor/messages.js, the master), as the sign-in comes
  // before the editor's files are read; tests/unit/messages-layer.test.js keeps the two in step
  function why(status, rateZero) {
    var s = Number(status);
    return s === 401 ? 'The token was not accepted.' : s === 404 ? 'The token cannot read the maps.' :
      (s === 403 && rateZero) || s === 429 ? 'GitHub is busy. Try again in a few minutes.' :
      s === 403 ? 'The token has no access to the maps.' :
      s >= 500 ? 'GitHub is not answering (' + s + '). Try again later.' : 'GitHub refused (' + status + ').';
  }
  function signInForm(why) {
    var f = document.getElementById('sign-in');
    f.hidden = false;
    if (why) document.getElementById('sign-in-why').textContent = why;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var sign = { repo: f.elements.repo.value.trim(), token: f.elements.token.value.trim() };
      if (!/^[\w.-]+\/[\w.-]+$/.test(sign.repo)) { f.hidden = false; document.getElementById('sign-in-why').textContent = 'The repository is written owner/name.'; return signInForm(); }
      try { localStorage.setItem(KEY, JSON.stringify(sign)); } catch (x) {}
      f.hidden = true;
      go(sign, true);
    }, { once: true });
  }
  function go(sign, typed) {   // typed: just signed in; else the sign-in kept, written before row 34c1 if not keyed
    var src = closed(sign);
    if (!typed && !sign.keyed) keyed(sign);   // a sign-in kept from before the two keys: keyed now, as at a first sign-in
    if (typed) src.check = (function (c) { return function () { return c().then(function () { keyed(sign); }); }; })(src.check);   // keyed once accepted
    start(src).catch(function (e) {
      if (e.signIn) { try { localStorage.removeItem(KEY); } catch (x) {} forget(); return signInForm(why(e.status, e.rateZero)); }
      if (e.status === 404) e.message = 'Fresh is not in the repository yet (' + e.message + ')';
      document.body.appendChild(document.createTextNode('Fresh did not start: ' + e.message));
    });
  }

  // kept for offline (site/sw.js, notes/core-design.md E6): the closed site's worker; none locally, none in a browser
  // driven by a test unless it asks (fresh-sw-test), so its routes see every request (today's atlas-sw-test)
  function worker() {
    if (!('serviceWorker' in navigator)) return;
    try { if (navigator.webdriver && !localStorage.getItem('fresh-sw-test')) return; } catch (x) { return; }
    var sw = navigator.serviceWorker, had = !!sw.controller;
    sw.register(new URL('sw.js' + (TESTAPI ? '?api=test' : ''), me.src).href, { updateViaCache: 'none' }).catch(function () {});
    if (had) return;
    // a first visit: Fresh's files and maps are read only once the worker answers, so they are kept from the start
    // (it takes over at once, clients.claim); the page and the loader, read before it, are asked again to be kept
    return new Promise(function (ok) {
      var t = setTimeout(ok, 3000);
      sw.addEventListener('controllerchange', function () {
        clearTimeout(t);
        [location.pathname, me.src].forEach(function (u) { fetch(u, { cache: 'no-cache' }).catch(function () {}); });
        ok();
      }, { once: true });
    });
  }

  // signing out: the token and the map last shown forgotten, and every answer of GitHub's the worker kept (site/sw.js);
  // the page shows the sign-in again. Also when a token is refused (go). Resolves once the worker has dropped them.
  function forget() {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return Promise.resolve();
    var sw = navigator.serviceWorker;
    return new Promise(function (ok) {
      var t = setTimeout(ok, 3000);
      var heard = function (e) { if (e.data && e.data.forgot) { clearTimeout(t); sw.removeEventListener('message', heard); ok(); } };
      sw.addEventListener('message', heard);
      sw.controller.postMessage({ forget: true });
    });
  }
  window.FreshSignOut = function () {
    try { localStorage.removeItem(KEY); localStorage.removeItem(LAST); localStorage.removeItem('fresh-pages'); window.FreshKey.drop(); Object.keys(localStorage).forEach(function (k) { if (/^fresh-offline-/.test(k)) localStorage.removeItem(k); }); } catch (x) {}   // with the choices to keep for offline and the maps opened (editor/offline.js)
    // the edits kept across a reload (editor/keep-edits.js, IndexedDB fresh-edits) go too: its connection closes on
    // the version change (editor/browser-store.js), so the delete is not held up
    var gone = function (n) { return new Promise(function (ok) { try { var r = indexedDB.deleteDatabase(n); r.onsuccess = r.onerror = r.onblocked = function () { ok(); }; } catch (x) { ok(); } }); };
    var edits = Promise.all([gone('fresh-edits'), gone('fresh-list')]);   // and the own maps' list kept over a reload (editor/list-store.js)
    return edits.then(forget).then(function () { if (how !== 'local') location.reload(); });
  };
  window.FreshSignOut.offered = how !== 'local';   // Settings' Private maps row, Sign out, on the closed site only (editor/settings.js signOut)

  if (how === 'local') start(local()).catch(function (e) { document.body.appendChild(document.createTextNode('Fresh did not start: ' + e.message)); });
  else {
    Promise.resolve(worker()).then(function () {
      var sign = null;
      try { sign = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (x) {}
      if (sign && sign.repo && sign.token) go(sign); else signInForm();
    });
  }
})();
