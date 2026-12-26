// Fresh kept for offline (notes/core-design.md, E6, row 25a): the closed site's service worker, registered by the
// loader (editor/loader.js, closed only), copied beside it by tools/to-site.sh. Made from today's viewer/sw.js
// (viewer-source), whose page is not closed and so never touches another site; this one also keeps GitHub's answers for
// the data repository the page reads Fresh and its maps from. Nothing here sends anything.
//   The page (a navigation to this worker's scope): the network first, the copy kept when there is no answer in WAIT ms
//   or no connection; a page is kept only when it is the one served. So a release is taken at the next load with a
//   connection, never under an open page. The site's other files: the network first, the copy when it fails.
//   GitHub's API (GET of api.github.com/repos/...): the network first, kept on 200; the copy only when the request
//   fails for want of a connection (a 401, 403 or 404 is passed on as it is, so a refused token brings the sign-in
//   back), and only to a request with the same token: each copy carries a digest of the Authorization it came with.
//   GitHub's copies are one person's: a copy kept with another token drops every earlier one first (a token that
//   changes), a 401 drops them all (the token refused), and so does the page's { forget: true } (signing out, the
//   loader's FreshSignOut), as a person on a shared computer would expect; the site's own files stay.
//   Download PDF's writer and fonts (app/vendor/, row 29w2): read by the page only at the first Download PDF, so a page
//   kept from a visit with no PDF made would have none offline. So each time Fresh's one file (app/fresh.json) is kept
//   from GitHub, the folder app/vendor/ is listed with the same token and each of its files whose sha (else size) is
//   not the one kept is read and kept, in the background (about 1.3 MB once, then one listing a load).
// One copy per address (a query is kept in the key for GitHub, left out for the site's own files).
// KILL: a release with true drops every copy this scope kept and unregisters the worker (today's sw.js KILL, the
// unregister asked for while it installs, before it takes over).
var LAYOUT = 1;   // the copies' layout: a new number drops the copies of the earlier one
var KILL = false;
var WAIT = 4000;
var SCOPE = new URL(self.registration.scope).pathname;
var NAME = 'fresh-offline-' + LAYOUT + ':' + SCOPE;
// GitHub's API; registered as sw.js?api=test (editor/loader.js, a test that asks, row 29r) the site's own fresh-api-test/
// beside this worker, where the test's server plays GitHub (Playwright routes no worker's request outside Chromium)
var API = new URL(location.href).searchParams.get('api') === 'test' ? new URL('fresh-api-test/repos/', location.href).href : 'https://api.github.com/repos/';
var TOKEN = 'x-fresh-token';   // the digest of the token a copy of GitHub's came with
var down = false;   // a fetch failed for want of a connection, none has come through since
function net(d) {   // the pages are told when that changes: navigator.onLine stays true in some browsers with no network
  if (d === down) return;
  down = d;
  self.clients.matchAll({ type: 'window' }).then(function (cs) { cs.forEach(function (c) { c.postMessage({ net: d ? 'down' : 'up' }); }); });
}

self.addEventListener('install', function (e) {
  if (!KILL) return void self.skipWaiting();
  self.registration.unregister().catch(function () {});   // queued behind this install, never waited on here
  e.waitUntil(drop(true).catch(function () {}).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(drop(KILL).then(function () { return KILL ? self.registration.unregister() : self.clients.claim(); }));
});
function mine(k) { return k.indexOf('fresh-offline-') === 0 && k.slice(k.indexOf(':') + 1) === SCOPE; }
function drop(all) {   // the copies of this scope: all of them, or those of an earlier layout
  return caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return mine(k) && (all || k !== NAME); }).map(function (k) { return caches.delete(k); })); });
}
self.addEventListener('message', function (e) {   // the page asks which copies answer it, and how the connection is
  if (e.data === 'kept?' && e.source) e.source.postMessage({ kept: NAME, net: down ? 'down' : 'up' });
  if (e.data && e.data.forget) e.waitUntil(forget(null).then(function () { if (e.source) e.source.postMessage({ forgot: true }); }));
});
var queue = Promise.resolve();   // GitHub's copies changed one at a time, so a forget and a keep never cross
function inTurn(f) { var p = queue.then(f).catch(function () {}); queue = p; return p; }
function forget(but) {   // every copy of GitHub's, or every one kept with a token other than the digest but
  return inTurn(function () {
    return caches.has(NAME).then(function (h) {
      if (!h) return;
      return caches.open(NAME).then(function (c) {
        return c.keys().then(function (rs) {
          return Promise.all(rs.filter(function (r) { return r.url.indexOf(API) === 0; }).map(function (r) {
            if (but === null) return c.delete(r);
            return c.match(r).then(function (k) { if (!k || k.headers.get(TOKEN) !== but) return c.delete(r); });
          }));
        });
      });
    });
  });
}
var owner = null;   // the digest GitHub's copies were last kept with, known in this worker's life

function keyOf(req) { var u = new URL(req.url); return u.origin === location.origin && req.url.indexOf(API) !== 0 ? u.origin + u.pathname : u.href; }
function digest(req) {
  var a = req.headers.get('authorization') || '';
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(a)).then(function (b) {
    return Array.prototype.map.call(new Uint8Array(b), function (x) { return (x + 256).toString(16).slice(1); }).join('');
  });
}
var SHA = 'x-fresh-sha';   // a vendor file's sha (or size) in GitHub's listing, so an unchanged one is not read again
function keep(req, r, sha) {   // a whole answer kept under its address, with the digest of its token for GitHub's
  if (!r || r.status !== 200 || (r.type !== 'basic' && r.type !== 'cors')) return Promise.resolve();
  var api = req.url.indexOf(API) === 0;
  return Promise.all([r.blob(), digest(req)]).then(function (got) {
    var h = new Headers(r.headers);
    h.set(TOKEN, got[1]);
    if (sha) h.set(SHA, sha);
    var put = function () { return caches.open(NAME).then(function (c) { return c.put(keyOf(req), new Response(got[0], { status: 200, statusText: r.statusText, headers: h })); }); };
    if (!api) return put();
    var told = function () { return self.clients.matchAll({ type: 'window' }).then(function (cs) { cs.forEach(function (c) { c.postMessage({ stored: NAME }); }); }); };   // the pages read the copies again: the answer was served before it was kept (offline-keep-c)
    if (owner === got[1]) return inTurn(put).then(told);
    return forget(got[1]).then(function () { owner = got[1]; return inTurn(put); }).then(told);   // another token: the earlier one's copies go first
  }).catch(function () {});
}
function kept(req) {   // the copy, or null; GitHub's only to the same token
  return caches.has(NAME).then(function (h) { return h ? caches.open(NAME).then(function (c) { return c.match(keyOf(req)); }) : null; }).then(function (k) {
    if (!k || req.url.indexOf(API) !== 0) return k || null;
    return digest(req).then(function (d) { return k.headers.get(TOKEN) === d ? k : null; });
  });
}
var ONE = /\/contents\/app\/fresh\.json$/, VENDOR = 'app/vendor';
function vendor(req) {   // after Fresh's one file is kept: app/vendor/ beside it, each file read only when it changed
  var base = req.url.split('?')[0].replace(ONE, '/contents/'), auth = req.headers.get('authorization') || '';
  var ask = function (u, raw) { return new Request(u, { headers: { Authorization: auth, Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json' }, cache: 'no-store' }); };
  return fetch(ask(base + VENDOR)).then(function (r) { return r.ok ? r.json() : []; }).then(function (items) {
    if (!Array.isArray(items)) return;
    return items.filter(function (it) { return it && it.type === 'file' && typeof it.name === 'string'; }).reduce(function (p, it) {
      var q = ask(base + VENDOR + '/' + encodeURIComponent(it.name), true), sha = String(it.sha || it.size || '');
      return p.then(function () { return kept(q); }).then(function (k) {
        if (k && sha && k.headers.get(SHA) === sha) return;
        return fetch(q).then(function (r) { return keep(q, r, sha); });
      });
    }, Promise.resolve());
  }).catch(function () {});
}
function network(req, e, wait) {   // the network's answer at once, kept beside it (e.waitUntil); null when it fails.
  // wait: the answer served; a page is kept only when it is the one served (a late one would leave code of another release)
  var copy, got = fetch(req).then(function (r) {
    net(false); copy = r.clone();
    if (r.status === 401 && req.url.indexOf(API) === 0) { owner = null; e.waitUntil(forget(null)); }   // the token refused
    return r;
  }, function (x) { if (!x || x.name !== 'AbortError') net(true); return null; });
  e.waitUntil(got.then(function (r) {
    if (!r) return;
    return (wait || Promise.resolve(r)).then(function (served) {
      if (served !== r) return;
      return keep(req, copy).then(function () { if (r.status === 200 && req.url.indexOf(API) === 0 && ONE.test(req.url.split('?')[0])) return vendor(req); });
    });
  }));
  return got;
}
function late(p, ms) { return Promise.race([p, new Promise(function (res) { setTimeout(function () { res(null); }, ms); })]); }
function fallback(p, req) { return p.then(function (r) { return r || kept(req).then(function (k) { return k || Response.error(); }); }); }

self.addEventListener('fetch', function (e) {
  var req = e.request, u = new URL(req.url);
  if (KILL || req.method !== 'GET' || req.headers.has('range')) return;
  if (req.url.indexOf(API) === 0) return void e.respondWith(fallback(network(req, e), req));
  if (u.origin !== location.origin) return;   // any other site: as without the worker
  if (req.mode === 'navigate') {
    if (u.pathname !== SCOPE && u.pathname !== SCOPE + 'index.html') return;   // another page of the site: as without the worker
    var served, said = new Promise(function (res) { served = res; });
    var got = network(req, e, said);
    var answer = late(got, WAIT).then(function (r) {
      if (r) return r;
      return kept(req).then(function (k) { return k || got.then(function (g) { return g || Response.error(); }); });   // nothing kept: the network's answer, however late
    });
    answer.then(served, function () { served(null); });
    e.respondWith(answer);
    return;
  }
  e.respondWith(fallback(network(req, e), req));
});
