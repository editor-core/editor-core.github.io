// The page's loader (notes/page-design.md, Where it lives): Fresh's scripts and style put into the page in the order
// files.json gives, from one of two places:
//   local:  this repository served as it is (editor/index.html): the files by their paths
//   closed: the closed site (site/index.html): after sign-in, the private data repository read through GitHub's API with
//           the person's token, its app/ folder holding the same files; its maps/ folder listed for the page
// Then window.FreshSource: { name, maps() -> [{ name, path }], read(path) -> text, bytes(path) -> Uint8Array } for the maps kept there (none
// locally), and the page started (FreshPage.start).
(function () {
  'use strict';
  var me = document.currentScript, how = me.getAttribute('data-source') || 'local';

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
      read: function () { return Promise.reject(new Error('no maps kept here')); }
    };
  }

  // the closed site: the data repository's name and the token typed once, kept in this browser
  var KEY = 'fresh-sign-in';
  function closed(sign) {
    var repo = 'https://api.github.com/repos/' + sign.repo, api = repo + '/contents/';
    var head = { Authorization: 'Bearer ' + sign.token };
    var refusedBy = function (r) { var e = new Error('sign-in'); e.signIn = true; e.status = r.status; return e; };
    // a missing file is no sign-in fault: only the token refused (401, 403) or the repository not found with it
    var get = function (p, raw) {   // raw: true the text, 'bytes' a Uint8Array; else the JSON listing
      return fetch(api + p.split('/').map(encodeURIComponent).join('/'), { headers: Object.assign({ Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json' }, head), cache: 'no-store' })
        .then(function (r) {
          if (r.status === 401 || r.status === 403) throw refusedBy(r); if (r.status === 404) { var e = new Error(p + ' is not in the repository'); e.status = 404; throw e; } if (!r.ok) throw new Error(p + ': ' + r.status);
          return raw === 'bytes' ? r.arrayBuffer().then(function (a) { return new Uint8Array(a); }) : raw ? r.text() : r.json();
        });
    };
    return {
      name: sign.repo,
      check: function () { return fetch(repo, { headers: head, cache: 'no-store' }).then(function (r) { if (!r.ok) throw refusedBy(r); }); },
      files: function () { return get('app/files.json', true).then(JSON.parse); },
      url: function (p) {
        return get('app/' + p, true).then(function (t) {
          return URL.createObjectURL(new Blob([t], { type: /\.css$/.test(p) ? 'text/css' : 'application/javascript' }));
        });
      },
      maps: function () {
        var walk = function (dir) {
          return get(dir).then(function (items) {
            return Promise.all(items.map(function (it) { return it.type === 'dir' ? walk(it.path) : [{ name: it.name, path: it.path }]; }));
          }).then(function (ls) { return [].concat.apply([], ls); }, function (e) { if (e.status === 404) return []; throw e; });
        };
        return walk('maps');
      },
      read: function (p) { return get(p, true); },
      bytes: function (p) { return get(p, 'bytes'); }   // a set of maps (a zip) read whole
    };
  }

  async function start(src) {
    if (src.check) await src.check();
    var files = await src.files();
    var at = function (part) { return function (f) { return src.url(part + '/' + f); }; };
    for (var i = 0; i < files.style.length; i++) addStyle(await at('editor')(files.style[i]));
    await inOrder(files.lib, at('lib'));
    await inOrder(files.editor, at('editor'));
    window.FreshSource = { name: src.name, maps: src.maps, read: src.read, bytes: src.bytes };
    window.FreshPage.start({ adapters: files.adapters.map(function (n) { return window[n]; }), sets: (files.sets || []).map(function (n) { return window[n]; }), endings: files.endings });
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
      go(sign);
    }, { once: true });
  }
  function go(sign) {
    start(closed(sign)).catch(function (e) {
      if (e.signIn) { try { localStorage.removeItem(KEY); } catch (x) {} return signInForm('The repository or the token was not accepted (' + e.status + ').'); }
      if (e.status === 404) e.message = 'Fresh is not in the repository yet (' + e.message + ')';
      document.body.appendChild(document.createTextNode('Fresh did not start: ' + e.message));
    });
  }

  if (how === 'local') start(local()).catch(function (e) { document.body.appendChild(document.createTextNode('Fresh did not start: ' + e.message)); });
  else {
    var sign = null;
    try { sign = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (x) {}
    if (sign && sign.repo && sign.token) go(sign); else signInForm();
  }
})();
