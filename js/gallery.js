/* RWB — gallery.js: two strips of ride photos that roll sideways as the page scrolls (rides.html).
   The RWB Gallery script gives the website 30 photos a day; members see them all in the app. Photos don't open when tapped. */
(() => {
    const A = $('#gal-a'), B = $('#gal-b'); if (!A) return;
    const KEY = 'rwb-gal-v2', SIZE = innerWidth < 760 ? 'h400-rw' : 'h560-rw';
    const sized = u => /^https:\/\/lh3\.googleusercontent\.com\/d\/[\w-]+$/.test(u) ? `${u}=${SIZE}` : u;
    const show = list => { const p = list.slice(0, 30), h = Math.ceil(p.length / 2), tag = im => `<img src="${esc(sized(im.url))}" alt="RWB ride photo" loading="lazy" decoding="async" draggable="false">`;
        A.innerHTML = p.slice(0, h).map(tag).join(''); B.innerHTML = p.slice(h).map(tag).join(''); };
    let saved = null; try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* ignore */ }
    if (saved?.length) show(saved);
    fetch(CONFIG.GALLERY_SCRIPT_URL).then(r => r.json()).then(got => {
        const list = (Array.isArray(got) ? got : []).filter(im => im?.url).slice(0, 30); if (!list.length) throw 0;
        try { localStorage.setItem(KEY, JSON.stringify(list.map(({ url }) => ({ url })))); } catch { /* full */ }
        if (!saved?.length || saved.map(x => x.url).join() !== list.map(x => x.url).join()) show(list);
    }).catch(() => { if (!saved?.length) $('#gallery').hidden = true; });
})();
