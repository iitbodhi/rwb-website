/* RWB — shared.js (loaded on every page): header, footer, dialog and helpers */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Menu, bottom bar, footer and popup are built here once, so editing them changes every page */
(function buildPage() {
    const FB_URL = 'https://www.facebook.com/profile.php?id=61556220173720', WA_CHANNEL_URL = 'https://whatsapp.com/channel/0029VaiK6QHEgGfTItym9t2H';
    const here = document.body.dataset.page, link = (href, label, key) => `<a href="${href}"${key === here ? ' aria-current="page"' : ''}>${label}</a>`;
    const rides = link('rides.html', 'Rides', 'rides'), crew = link('crew.html', 'Crew', 'crew'), app = link('rwb-app.html', 'App', 'app'), garage = link('maintenance.html', 'Garage', 'maintenance'), gear = link('accessories.html', 'Gear', 'accessories'), merch = link('merch.html', 'Merch', 'merch');
    document.body.insertAdjacentHTML('afterbegin', `
<a class="skip" href="#main">Skip to content</a>
<header class="top"><a href="index.html" class="brand" aria-label="Ronin Warriors of Bengal, home"><img src="assets/logo-96.webp" alt="" width="48" height="48"></a>
  <nav aria-label="Main">${rides}${crew}${app}${garage}${gear}${merch}</nav><a href="join/" class="btn join-link">Join RWB</a></header>`);
    document.querySelector('main').id = 'main';
    document.body.insertAdjacentHTML('beforeend', `
<div class="tyre" style="--a:var(--mist);--b:var(--tar)" aria-hidden="true"></div>
<footer class="ft">
  <p class="bye" lang="bn">দেখা হবে রাস্তায়</p><p class="bye-en">See you on the road.</p>
  <div class="ft-in">
    <nav aria-label="Footer">${link('index.html', 'Home', 'home')}${rides}${crew}${app}${garage}${gear}${merch}</nav>
    <nav aria-label="Follow RWB"><a href="${CONFIG.INSTAGRAM_URL}" target="_blank" rel="noopener">Instagram</a><a href="${FB_URL}" target="_blank" rel="noopener">Facebook</a><a href="${WA_CHANNEL_URL}" target="_blank" rel="noopener">WhatsApp channel</a><a href="mailto:ronin.warriors.bengal@gmail.com">Email us</a><a href="join/" class="join-link">Join RWB</a></nav>
    <nav aria-label="Legal" class="legal">${link('privacy.html', 'Privacy policy')}${link('terms.html', 'Terms and conditions', 'terms')}<a href="delete-account.html">Delete your account</a></nav>
  </div>
  <p class="fine">© ${new Date().getFullYear()} Ronin Warriors of Bengal. A riders’ community, not affiliated with TVS Motor Company.</p>
</footer>
<nav class="dock" aria-label="Quick menu">${rides}${crew}${app}${gear}<button type="button" id="more" aria-expanded="false" aria-controls="menu">Menu</button></nav>
<dialog id="menu" aria-label="Menu"><div class="sign">${link('index.html', 'Home', 'home')}${rides}${crew}${app}${garage}${gear}${merch}<a href="join/" class="join-link">Join RWB</a></div><button type="button" class="btn" id="menu-x">Close menu</button></dialog>
<dialog id="dialog" aria-label="Details"><button class="dialog-close" aria-label="Close">Close</button><div id="dialog-body"></div></dialog>`);
    /* the footer's tyre starts from the colour of the page's last section */
    const last = [...document.querySelectorAll('main > .field')].pop(), t = document.querySelector('.ft').previousElementSibling;
    if (here !== 'home') t.style.setProperty('--a', last ? getComputedStyle(last).backgroundColor : '#fff'); else t.style.setProperty('--a', 'var(--night)');
    /* every .tyre is a wheel that rolls across the page as you scroll, laying the next colour behind it */
    const kn = Array.from({ length: 36 }, (_, i) => `<path d="M${i % 2 ? 48 : 52} 1.5h9l1.5 7h-11z" transform="rotate(${i * 10} 50 50)"/>`).join(''), sp = Array.from({ length: 9 }, (_, i) => `<path d="M47.6 44 46 20h3.4L50 43zM52.4 44 54 20h-3.4L50 43z" transform="rotate(${i * 40} 50 50)"/>`).join('');
    const svg = `<svg viewBox="0 0 100 100"><g fill="#121315"><circle cx="50" cy="50" r="46"/>${kn}</g><circle cx="50" cy="50" r="33" fill="#2b2e34"/><circle cx="50" cy="50" r="31.5" fill="none" stroke="#d3a13b" stroke-width="3.4"/><g fill="#d3a13b">${sp}</g><circle cx="50" cy="50" r="16" fill="none" stroke="#aeb4ba" stroke-width="3" stroke-dasharray="4 1.6"/><circle cx="50" cy="50" r="7" fill="#121315"/><circle cx="50" cy="50" r="2.6" fill="#aeb4ba"/></svg>`;
    document.querySelectorAll('.tyre').forEach(x => x.innerHTML = `<i></i><span>${svg}</span>`);
})();

$$('.join-link').forEach(a => a.href = CONFIG.JOIN_FORM_URL);
$$('.ig-link').forEach(a => a.href = CONFIG.INSTAGRAM_URL);

/* Menu */
const menu = $('#menu'), more = $('#more');
more.addEventListener('click', () => { menu.showModal(); more.setAttribute('aria-expanded', 'true'); });
$('#menu-x').addEventListener('click', () => menu.close());
menu.addEventListener('close', () => more.setAttribute('aria-expanded', 'false'));
menu.addEventListener('click', e => { if (e.target === menu) menu.close(); });

/* Popup (photo viewer, warrior profile, PDF reader). Clicking a photo closes it. */
const dialog = $('#dialog'), dialogBody = $('#dialog-body');
function openDialog(html, cls = '') { dialogBody.className = cls; dialogBody.innerHTML = html; dialog.showModal(); }
dialog.addEventListener('click', e => { if (e.target === dialog || e.target.closest('.dialog-close') || e.target.closest('.lb img')) dialog.close(); });
dialog.addEventListener('close', () => { dialogBody.innerHTML = ''; });

/* Filter buttons */
function tabs(sel, onChange) {
    $(sel).addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        $$(sel + ' button').forEach(x => x.classList.toggle('active', x === b));
        onChange(b.dataset.filter);
    });
}

/* Google Sheet (CSV) loading. Handles quotes and line breaks inside cells. */
const fetchText = u => fetch(u).then(r => { if (!r.ok) throw 0; return r.text(); });
const fetchCSV = u => fetchText(u).catch(() => fetchText(CONFIG.CORS_PROXY + encodeURIComponent(u)));
function parseCSV(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
        else if (c === '"') q = true;
        else if (c === ',') { row.push(cur); cur = ''; }
        else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; rows.push(row); row = []; }
        else cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    const heads = (rows.shift() || []).map(h => h.trim().toLowerCase());
    return rows.filter(r => r.some(v => v.trim())).map(r => Object.fromEntries(heads.map((h, i) => [h, (r[i] || '').trim()])));
}
const rupees = p => !p ? '' : /^[\d,.]+$/.test(p) ? '₹' + p : p;

/* Google Drive share link -> direct picture (other links pass through unchanged) */
function driveImg(u) {
    const m = String(u).match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=view&)?id=)([\w-]+)/);
    return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w800` : u;
}

/* MotoMart (the RWB App's shop): new accessories and RWB merch listed by the RWB team. No seller details are public. */
const mmJobs = {};
/* kind 'merch': only RWB Merch (home page, file 106) instead of the whole shop (~160 KB since the curated accessories, Nov 2026) */
function loadMotomart(kind) {
    if (!CONFIG.APP_SUPABASE_URL) return Promise.reject(new Error('no app'));
    const rpc = kind ? 'public_motomart_kind' : 'public_motomart';
    return mmJobs[kind || ''] ||= fetch(CONFIG.APP_SUPABASE_URL + '/rest/v1/rpc/' + rpc, { method: 'POST', headers: { apikey: CONFIG.APP_SUPABASE_KEY, Authorization: 'Bearer ' + CONFIG.APP_SUPABASE_KEY, 'Content-Type': 'application/json' }, body: kind ? JSON.stringify({ p_kind: kind }) : '{}' })
        .then(r => { if (!r.ok) throw new Error('app'); return r.json(); })
        .then(d => ({ used: d.used_count || 0, items: (d.items || []).map(i => ({ ...i,
            /* the small preview copy (~25 KB, Nov 2026); full: the original, used if a post has no preview yet */
            image: /^https:/i.test(i.photo || '') ? i.photo : i.photo ? `${CONFIG.APP_SUPABASE_URL}/storage/v1/object/public/motomart/${String(i.photo).replace(/\.jpe?g$/i, '')}-t.jpg` : i.image_url || '',
            full: /^https:/i.test(i.photo || '') ? i.photo : i.photo ? `${CONFIG.APP_SUPABASE_URL}/storage/v1/object/public/motomart/${i.photo}` : '' })) }))
        /* the RWB curated store (static file, Nov 29 2026) joins the full list, not the merch-only one */
        .then(d => kind ? d : Promise.all([fetch('/app/data/store.json').then(r => r.ok ? r.json() : { items: [] }).catch(() => ({ items: [] })),
            /* the team's changes to curated items (file 108): edited fields, hidden = removed */
            fetch(CONFIG.APP_SUPABASE_URL + '/rest/v1/store_edits?select=id,data,hidden', { headers: { apikey: CONFIG.APP_SUPABASE_KEY, Authorization: 'Bearer ' + CONFIG.APP_SUPABASE_KEY } }).then(r => r.ok ? r.json() : []).catch(() => [])])
            .then(([s, ed]) => { const E = new Map(ed.map(e => [e.id, e]));
                s.items = (s.items || []).flatMap(x => { const e = E.get('c' + x.i); return !e ? [x] : e.hidden ? [] : [{ ...x, ...Object.fromEntries(Object.entries(e.data || {}).map(([k, v]) => [k, v ?? (k === 'p' ? 0 : '')])) }]; });
                return s; })
            .then(s => ({ ...d, items: [...d.items, ...(s.items || []).map(x => ({ id: 'c' + x.i, kind: 'new', name: x.n, category: x.c, subcat: x.s || null, price: x.p,
                description: x.d || '', link: x.l, image_url: x.m || '', photo: null, status: 'live', soon: false, image: x.m || '', full: '' }))].sort((a, b) => a.price - b.price) })));
}
const inr = n => '₹' + Number(n).toLocaleString('en-IN');

/* Big words on the page roll in letter by letter on opening (.roll-in) */
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) $$('.roll-in').forEach(h => { const t = h.textContent; h.setAttribute('aria-label', t); let k = 0;
    h.innerHTML = t.split(' ').map(w => `<span class="wd" aria-hidden="true">${[...w].map(c => `<i style="--k:${k++}">${esc(c)}</i>`).join('')}</span>`).join(' '); });

/* Members: the live count from the RWB App (rounded down to the nearest 10 with +, e.g. 605 → 600) */
if ($('[data-members]')) fetch(CONFIG.APP_SUPABASE_URL + '/rest/v1/rpc/public_member_count', { method: 'POST', headers: { apikey: CONFIG.APP_SUPABASE_KEY, Authorization: 'Bearer ' + CONFIG.APP_SUPABASE_KEY, 'Content-Type': 'application/json' }, body: '{}' })
    .then(r => r.ok ? r.json() : Promise.reject()).then(n => { n = +n; if (!(n > 0)) return;
        $$('[data-members]').forEach(e => e.textContent = (e.closest('.kmstone') ? Math.floor(n / 10) * 10 : n).toLocaleString('en-IN')); }).catch(() => {});

/* always the newest RWB app build: a fresh ?v= at the moment of the tap, so no cache hands out an older copy */
document.addEventListener("click", function (e) { var a = e.target.closest && e.target.closest("a[href*=\"RWB-App.apk\"]"); if (a) a.href = a.href.split("?")[0] + "?v=" + Date.now(); }, true);

/* Photos: no "Save image / Download image" on long-press or right-click, and no dragging them out (Nov 2026).
   iPhone needs the CSS (-webkit-touch-callout), Android and computers need the contextmenu block.
   Stops casual saving only: screenshots still work. */
document.addEventListener('contextmenu', e => { if (e.target.closest?.('img, picture, canvas, video, .gal, .slide, .wheel')) e.preventDefault(); });
document.addEventListener('dragstart', e => { if (e.target.tagName === 'IMG') e.preventDefault(); });

