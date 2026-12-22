/* RWB — Ronin Accessories page.
   Listed by admins and coordinators in the RWB App (MotoMart → Accessories). */
const list = $('#acc-list'), countEl = $('#acc-count');
let items = [];
const view = { category: 'all', sort: 'price-asc', q: '', n: 24 };
const safeLink = u => /^https?:\/\//i.test(u) ? u : '';

/* numbers used for sorting (blank price or score always goes to the end) */
function priceNum(p) {
    const m = String(p || '').match(/\d[\d,]*(?:\.\d+)?/);
    return m ? parseFloat(m[0].replace(/,/g, '')) : null;
}
function sortItems(arr) {
    const sign = view.sort === 'price-asc' ? 1 : -1;
    return [...arr].sort((a, b) => {
        const x = priceNum(a.price), y = priceNum(b.price);
        if (x === null && y === null) return 0;
        if (x === null) return 1;
        if (y === null) return -1;
        return (x - y) * sign;
    });
}

/* ---------- website preview image ----------
   1) the picture saved with the listing wins
   2) otherwise the product link is read by a free link-preview service (microlink.io) to find its picture */
const previewJobs = new Map();
function getPreview(url) {
    const key = 'rwb-pv:' + url;
    try {
        const c = JSON.parse(localStorage.getItem(key));
        if (c && Date.now() - c.t < (c.img ? 7 * 864e5 : 36e5)) return Promise.resolve(c.img);
    } catch { /* storage unavailable: just fetch */ }
    if (!previewJobs.has(url)) previewJobs.set(url, (async () => {
        let img = '';
        try {
            const j = await (await fetch('https://api.microlink.io/?url=' + encodeURIComponent(url))).json();
            const u = j?.data?.image?.url || '';
            if (/^https:\/\//i.test(u)) img = u;
        } catch { /* no preview available */ }
        try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), img })); } catch { /* ignore */ }
        return img;
    })());
    return previewJobs.get(url);
}
function setThumb(box, src) {
    const im = new Image();
    im.alt = ''; im.referrerPolicy = 'no-referrer'; im.decoding = 'async';
    im.onload = () => { box.replaceChildren(im); box.classList.add('has-img'); };
    im.onerror = () => { if (box.dataset.full && !im.dataset.f) { im.dataset.f = 1; im.src = box.dataset.full; } else box.classList.add('no-img'); };
    im.src = src;
}
const thumbObs = new IntersectionObserver(entries => entries.forEach(async e => {
    if (!e.isIntersecting) return;
    thumbObs.unobserve(e.target);
    const box = e.target, src = await getPreview(box.dataset.link);
    src ? setThumb(box, src) : box.classList.add('no-img');
}), { rootMargin: '200px' });

/* ---------- drawing: 24 at a time, more as you scroll ---------- */
const card = i => { const link = safeLink(i.link), price = typeof i.price === 'number' ? inr(i.price) : rupees(i.price), own = i.image ? driveImg(i.image) : '';
    const box = own ? `<div class="acc-img" data-src="${esc(own)}"${i.full ? ` data-full="${esc(i.full)}"` : ''}></div>` : link ? `<div class="acc-img" data-link="${esc(link)}"></div>` : '<div class="acc-img no-img"></div>';
    const inner = `${box}<h3>${esc(i.name)}</h3><p>${esc(i.category || '')}</p>${price ? `<b>${esc(price)}</b>` : ''}`;
    return link ? `<a class="acc" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : `<div class="acc">${inner}</div>`; };
let shown = [];
function more24() {
    const from = list.children.length, part = shown.slice(from, from + 24); if (!part.length) return;
    list.insertAdjacentHTML('beforeend', part.map(card).join(''));
    [...list.children].slice(from).forEach(c => { const b = c.querySelector('.acc-img'); if (b.dataset.src) setThumb(b, b.dataset.src); else if (b.dataset.link) thumbObs.observe(b); });
}
function draw() {
    const words = view.q.toLowerCase().split(/\s+/).filter(Boolean);
    shown = sortItems(items.filter(i => (view.category === 'all' || i.category === view.category) && words.every(w => `${i.name} ${i.category} ${i.subcat || ''}`.toLowerCase().includes(w.length > 3 ? w.replace(/s$/, '') : w))));
    countEl.textContent = `${shown.length} ${shown.length === 1 ? 'product' : 'products'}`; list.innerHTML = '';
    if (!shown.length) list.innerHTML = '<p>Nothing matches that. Try a shorter word, or set Type to Everything.</p>'; else more24();
}
new IntersectionObserver(e => { if (e[0].isIntersecting && shown.length) more24(); }, { rootMargin: '900px' }).observe($('#acc-more'));
$('#acc-cat').addEventListener('change', e => { view.category = e.target.value; draw(); });
$('#acc-sort').addEventListener('change', e => { view.sort = e.target.value; draw(); });
let qT; $('#acc-q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => { view.q = e.target.value; draw(); }, 140); });

loadMotomart().then(d => {
    items = d.items.filter(i => i.kind === 'new');
    $('#acc-cat').insertAdjacentHTML('beforeend', [...new Set(items.map(i => i.category).filter(Boolean))].sort().map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join(''));
    const used = $('#acc-used'); if (d.used) { used.innerHTML = `Members are also selling ${d.used} pre-owned ${d.used === 1 ? 'item' : 'items'} right now in <a href="app/#motomart/used">MotoMart in the RWB App</a>.`; used.hidden = false; }
    draw();
}).catch(() => { list.innerHTML = '<p>The list didn’t load. Check your connection and open this page again.</p>'; });
