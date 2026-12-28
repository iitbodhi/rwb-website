/* RWB App service worker: keeps the app shell available offline and loads it fast.
   Bump VERSION whenever app files change so phones pick up the new version. */
const VERSION = 'rwb-app-v334';
const SHELL = ['./', 'index.html', 'config.js', 'css/app.css', 'js/app.js', 'js/api.js', 'js/split.js', 'js/offline.js', 'js/xmas.js', 'js/newyear.js', '../js/data.js', '../js/terms.js', '../js/pdfview.js',
    'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/app-icon-256.webp', 'icons/logo-128.webp', 'icons/logo-384.webp'];

self.addEventListener('install', e => {
    e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
const IMG = 'rwb-img-v1';   /* survives app updates (photo addresses don't change) */
let trimming = false;
function trimImages(c) {   /* keep the newest 600 photos (about 25 MB) */
    if (trimming) return; trimming = true;
    c.keys().then(ks => Promise.all(ks.slice(0, Math.max(0, ks.length - 600)).map(k => c.delete(k)))).finally(() => { trimming = false; });
}
/* RWB Gallery photos (Google Drive via lh3.googleusercontent.com, Nov 2026): kept on the phone so they open instantly
   next time and work offline. Google allows this (it sends Access-Control-Allow-Origin: *), so they're fetched as CORS
   and stored at their real size. Small copies (grid/strip, ~40-70 KB) and big viewer copies (~250 KB) have separate
   limits, and a separate cache from the members' photos above so neither pushes the other out. */
const GAL_IMG = 'rwb-gal-img-v1', GAL_BIG = 'rwb-gal-big-v1';
const trimBusy = {};
function trimTo(c, name, max) {
    if (trimBusy[name]) return; trimBusy[name] = true;
    c.keys().then(ks => Promise.all(ks.slice(0, Math.max(0, ks.length - max)).map(k => c.delete(k)))).finally(() => { trimBusy[name] = false; });
}
self.addEventListener('activate', e => {
    e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => ![VERSION, IMG, GAL_IMG, GAL_BIG].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
    const url = new URL(e.request.url);
    if (e.request.method !== 'GET') return;
    /* our own files: network first, always asking the server for the newest copy (never the browser's
       10-minute HTTP cache), falling back to the saved copy when offline */
    /* videos stream straight from the server (they need range requests, and are too big to keep offline) */
    if (url.origin === location.origin && /\.mp4$/i.test(url.pathname)) return;
    /* Fast start (Nov 28 2026): the app's own files (page, code, styles, icons) open straight from the phone,
       no waiting for the internet. A fresh copy is fetched in the background for next time. A new version
       (VERSION bumped) is downloaded whole by the new worker, and the app switches to it when it's next hidden. */
    if (url.origin === location.origin && (e.request.mode === 'navigate' || /\.(js|css|html|webp|png|jpe?g|svg|webmanifest)$/i.test(url.pathname))) {
        const nav = e.request.mode === 'navigate';
        const net = fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => {
            if (r.ok && !r.redirected) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(nav ? 'index.html' : e.request, copy)); }
            return r;
        });
        e.waitUntil(net.then(() => {}, () => {}));
        e.respondWith(caches.open(VERSION).then(c => c.match(nav ? 'index.html' : e.request, { ignoreSearch: true }))
            .then(hit => hit || net.catch(() => caches.match(nav ? 'index.html' : e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))));
        return;
    }
    if (url.origin === location.origin) {
        e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => {
            if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
            return r;
        }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
        return;
    }
    /* RWB Gallery photos: cache first (a Drive photo's address never changes; a deleted one simply stops being listed) */
    if (url.hostname === 'lh3.googleusercontent.com' && url.pathname.startsWith('/d/')) {
        const big = /=w(1080|1600|1920)/.test(url.pathname), name = big ? GAL_BIG : GAL_IMG, key = e.request.url;
        e.respondWith(caches.open(name).then(c => c.match(key).then(hit => hit || fetch(key, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' }).then(res => {
            if (res.ok) { c.put(key, res.clone()); trimTo(c, name, big ? 120 : 800); }   /* ~30 MB + ~40 MB at most */
            return res;
        }).catch(() => fetch(e.request)))));
        return;
    }
    /* Guides files on GitHub (served by jsDelivr, setup file 66): videos and PDFs stream straight from the CDN
       (range requests, too big to keep); preview pictures and images are kept with the other photos */
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/gh/')) {
        if (!/\.(jpe?g|webp)$/i.test(url.pathname)) return;
        const key = e.request.url;
        e.respondWith(caches.open(IMG).then(c => c.match(key).then(hit => hit || fetch(key, { mode: 'cors', credentials: 'omit' }).then(res => {
            if (res.ok) { c.put(key, res.clone()); trimImages(c); }
            return res;
        }).catch(() => fetch(e.request)))));
        return;
    }
    /* pinned library and fonts: cache first */
    if (url.hostname === 'cdn.jsdelivr.net' || url.hostname.endsWith('gstatic.com') || url.hostname === 'fonts.googleapis.com') {
        e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
            if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
            return res;
        })));
    }
    /* photos from Supabase Storage (profile photos, Motomart photos): kept on the phone and shown from there.
       A changed profile photo has a new address (?v=…), and Motomart photos never change, so a saved copy is always right.
       This keeps Supabase's free data allowance (egress) for what really needs the network. */
    if (/\/storage\/v1\/object\/public\//.test(url.pathname)) {
        const key = e.request.url;   /* fetched as CORS (not "opaque"), so the browser stores just the photo's real size */
        e.respondWith(caches.open(IMG).then(c => c.match(key).then(hit => hit || fetch(key, { mode: 'cors', credentials: 'omit' }).then(res => {
            if (res.ok) { c.put(key, res.clone()); trimImages(c); }
            return res;
        }).catch(() => fetch(e.request)))));
        return;
    }
    /* everything else (Supabase data, Google Sheets, Drive) goes straight to the network */
});

/* ---------- push notifications ---------- */
self.addEventListener('push', e => {
    let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'RWB', body: e.data && e.data.text() }; }
    const sos = !!d.sos;
    e.waitUntil(Promise.all([
        self.registration.showNotification(d.title || 'RWB', {
            body: d.body || '', tag: sos ? 'rwb-sos' : d.tag, data: { url: d.url || '#home' },
            icon: 'icons/icon-192.png', badge: 'icons/badge-96.png',
            /* SOS: long strong vibration, stays on screen until tapped, alerts again even if one is showing */
            ...(sos ? { vibrate: [900, 250, 900, 250, 900, 250, 900, 250, 900, 250, 900, 250, 900], requireInteraction: true, renotify: true, silent: false } : {})
        }),
        /* the RWB App is open: it plays the 10-second siren */
        sos ? clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => list.forEach(c => c.postMessage({ type: 'sos', title: d.title, body: d.body }))) : null
    ]));
});
self.addEventListener('notificationclick', e => {
    e.notification.close();
    const target = new URL('./' + (e.notification.data?.url || '#home'), self.registration.scope).href;
    e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
        for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.navigate(target).catch(() => {}); return c.focus(); }
        return clients.openWindow(target);
    }));
});
