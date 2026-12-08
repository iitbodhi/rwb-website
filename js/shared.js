/* RWB — shared.js (loaded on every page): header, footer, dialog and helpers */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Header + footer + popup are built here once, so editing the menu changes every page */
(function buildPage() {
    const FB_URL = 'https://www.facebook.com/profile.php?id=61556220173720', WA_CHANNEL_URL = 'https://whatsapp.com/channel/0029VaiK6QHEgGfTItym9t2H';
    const here = document.body.dataset.page, home = here === 'home', base = home ? '' : 'index.html';
    const link = (href, label, key) => `<a href="${href}"${key === here ? ' aria-current="page"' : ''}>${label}</a>`;
    /* slow drifting glow behind every page */
    document.body.insertAdjacentHTML('afterbegin', '<div class="bg" aria-hidden="true"><i></i><i></i><i></i></div>');
    document.body.insertAdjacentHTML('afterbegin', `
<header class="nav" id="nav">
  <a href="${home ? '#home' : 'index.html'}" class="nav-brand"><img src="assets/logo-96.webp" alt="" width="40" height="40"><span>RWB</span></a>
  <nav class="nav-links" id="nav-links" aria-label="Main">
    ${link(base + '#join', 'Social')}${link(base + '#events', 'Events')}${link(base + '#gallery', 'Gallery')}${link('maintenance.html', 'Maintenance', 'maintenance')}${link('accessories.html', 'Accessories', 'accessories')}${link(base + '#market', 'Marketplace')}${link(base + '#warriors', 'Warriors')}${link(base + '#app', 'App')}${link(base + '#about', 'About')}
  </nav>
  <a href="#" class="btn btn-sm join-link" target="_blank" rel="noopener">Join us</a>
  <button class="icon-btn nav-toggle" id="nav-toggle" aria-label="Menu" aria-expanded="false"><span></span><span></span></button>
</header>`);
    document.body.insertAdjacentHTML('beforeend', `
<footer class="ft">
  <div class="ft-in">
    <div class="ft-top">
      <a href="${home ? '#home' : 'index.html'}" class="ft-brand"><img src="assets/logo-96.webp" alt="" width="44" height="44" loading="lazy"><span><b>Ronin Warriors of Bengal</b><small>Explore. Evolve. Inspire.</small></span></a>
      <div class="ft-social">
        <a href="${CONFIG.INSTAGRAM_URL}" target="_blank" rel="noopener" aria-label="Instagram"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".9" fill="currentColor" stroke="none"/></svg></a>
        <a href="${FB_URL}" target="_blank" rel="noopener" aria-label="Facebook"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M14 8.5V7c0-.8.5-1 1-1h2V2.5h-3C11.2 2.5 10 4.4 10 6.8v1.7H7.5V12H10v9.5h4V12h2.7l.4-3.5z"/></svg></a>
        <a href="${WA_CHANNEL_URL}" target="_blank" rel="noopener" aria-label="WhatsApp channel"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 20l1.2-3.6A8.5 8.5 0 1 1 8 19.1z"/><path d="M9.2 8.6c0 3.3 2.9 6.2 6.2 6.2l1-1.6-2-1-1 .8c-1-.5-1.9-1.4-2.4-2.4l.8-1-1-2z" fill="currentColor" stroke="none"/></svg></a>
        <a href="mailto:ronin.warriors.bengal@gmail.com" aria-label="Email"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/></svg></a>
      </div>
    </div>
    <nav class="ft-cols" aria-label="Footer">
      <div><h3>Explore</h3>${link(base + '#about', 'About RWB')}${link(base + '#events', 'Events')}${link(base + '#gallery', 'Gallery')}${link(base + '#warriors', 'Warriors')}</div>
      <div><h3>Ride</h3>${link(base + '#app', 'The RWB App')}${link('maintenance.html', 'Maintenance', 'maintenance')}${link('accessories.html', 'Accessories', 'accessories')}${link(base + '#market', 'Marketplace')}</div>
      <div><h3>Community</h3><a href="${CONFIG.JOIN_FORM_URL}">Join RWB</a><a href="${CONFIG.INSTAGRAM_URL}" target="_blank" rel="noopener">Instagram</a><a href="${FB_URL}" target="_blank" rel="noopener">Facebook</a><a href="${WA_CHANNEL_URL}" target="_blank" rel="noopener">WhatsApp channel</a></div>
      <div><h3>Legal</h3>${link('privacy.html', 'Privacy policy', 'privacy')}${link('terms.html', 'Terms &amp; Conditions', 'terms')}<a href="delete-account.html">Delete your account</a></div>
    </nav>
    <div class="ft-bottom"><span>&copy; ${new Date().getFullYear()} Ronin Warriors of Bengal. All rights reserved.</span><span>A riders&rsquo; community. Not affiliated with TVS Motor Company.</span></div>
  </div>
</footer>
<dialog id="dialog" aria-label="Details"><button class="dialog-close" aria-label="Close">✕</button><div id="dialog-body"></div></dialog>`);
})();

$$('.join-link').forEach(a => a.href = CONFIG.JOIN_FORM_URL);
$$('.ig-link').forEach(a => a.href = CONFIG.INSTAGRAM_URL);

/* Mobile menu */
const navToggle = $('#nav-toggle'), navLinks = $('#nav-links');
const setNav = open => { navLinks.classList.toggle('open', open); navToggle.setAttribute('aria-expanded', open); };
navToggle.addEventListener('click', () => setNav(!navLinks.classList.contains('open')));
navLinks.addEventListener('click', e => { if (e.target.tagName === 'A') setNav(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') setNav(false); });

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

/* ===== Motion: scroll reveals, split headings, nav and scroll progress ===== */
(function motion() {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.documentElement.classList.add('js');
    const prog = document.createElement('div'); prog.className = 'scroll-prog'; document.body.append(prog);
    const nav = document.getElementById('nav');
    let ticking = false;
    const onScroll = () => { ticking = false; const h = document.documentElement.scrollHeight - innerHeight;
        prog.style.transform = `scaleX(${h > 0 ? Math.min(1, scrollY / h) : 0})`; nav?.classList.toggle('scrolled', scrollY > 10); };
    addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true }); onScroll();
    /* split a heading into words that rise in */
    const split = el => { if (el.dataset.done) return; el.dataset.done = 1; let k = 0;
        const walk = node => [...node.childNodes].forEach(n => {
            if (n.nodeType === 3) { const frag = document.createDocumentFragment();
                n.textContent.split(/(\s+)/).forEach(w => { if (!w) return; if (/^\s+$/.test(w)) { frag.append(w); return; }
                    const o = document.createElement('span'); o.className = 'w'; const i = document.createElement('span'); i.textContent = w; i.style.setProperty('--d', (k++ * .07) + 's'); o.append(i); frag.append(o); });
                n.replaceWith(frag); }
            else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n); });
        walk(el); };
    const hero = document.querySelector('.hero h1'); if (hero && !reduce) { split(hero); hero.querySelectorAll('.w > span').forEach((x, i) => x.style.setProperty('--d', (.15 + i * .1) + 's')); }
    document.querySelectorAll('[data-split]').forEach(el => { split(el); el.classList.add('split'); });
    const auto = '.section h2, .section .lead, .section > .wrap > p, .section .rail, .section .tabs, .stats, .page-head > *, .teaser, .join .btn, .social';
    document.querySelectorAll(auto).forEach(el => { if (!el.closest('[data-reveal]') && !el.hasAttribute('data-split')) el.setAttribute('data-reveal', el.getAttribute('data-reveal') || ''); });
    /* siblings come in one after another */
    document.querySelectorAll('[data-reveal]').forEach(el => { const sib = [...el.parentElement.children].filter(x => x.hasAttribute('data-reveal')); const i = sib.indexOf(el); if (i > 0 && !el.style.getPropertyValue('--d')) el.style.setProperty('--d', Math.min(i * .08, .6) + 's'); });
    const targets = document.querySelectorAll('[data-reveal], [data-split], .section h2');
    if (reduce || !('IntersectionObserver' in window)) { targets.forEach(el => el.classList.add('in')); return; }
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: .08 });
    targets.forEach(el => io.observe(el));
    /* never leave anything hidden (e.g. a printed page or a very tall element) */
    setTimeout(() => document.querySelectorAll('[data-reveal]:not(.in)').forEach(el => { const r = el.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) el.classList.add('in'); }), 2500);
})();

/* always the newest RWB app build: a fresh ?v= at the moment of the tap, so no cache hands out an older copy */
document.addEventListener("click", function (e) { var a = e.target.closest && e.target.closest("a[href*=\"RWB-App.apk\"]"); if (a) a.href = a.href.split("?")[0] + "?v=" + Date.now(); }, true);

/* Photos: no "Save image / Download image" on long-press or right-click, and no dragging them out (Nov 2026).
   iPhone needs the CSS (-webkit-touch-callout), Android and computers need the contextmenu block.
   Stops casual saving only: screenshots still work. */
document.addEventListener('contextmenu', e => { if (e.target.closest?.('img, picture, canvas, video, .g-item, .w-card, .lb, .profile')) e.preventDefault(); });
document.addEventListener('dragstart', e => { if (e.target.tagName === 'IMG') e.preventDefault(); });

/* Speed: low-power phones get a lighter look (html.lite), and decorations pause while the page scrolls (html.scrolling) */
(function speed() {
    const h = document.documentElement;
    if ((navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)) h.classList.add('lite');
    let t = 0;
    addEventListener('scroll', () => { if (!t) h.classList.add('scrolling'); clearTimeout(t); t = setTimeout(() => { t = 0; h.classList.remove('scrolling'); }, 200); }, { passive: true });
})();
