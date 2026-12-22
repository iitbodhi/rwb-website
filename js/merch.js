/* RWB — merch.js: RWB Merch, listed by admins and coordinators in the RWB App (MotoMart → RWB Merch) */
function renderMarket(rows) {
    const track = $('#market-track');
    rows = rows.filter(r => r.name);
    if (!rows.length) { track.innerHTML = '<p>New merch is on the way. Follow us on Instagram to hear first.</p>'; return; }
    const sold = r => /sold/i.test(r.status || '');
    track.innerHTML = [...rows].sort((a, b) => sold(a) - sold(b)).map(r => {
        const price = r.soon ? 'Coming soon' : r.price === 0 ? 'Free' : typeof r.price === 'number' ? inr(r.price) : rupees(r.price);
        const img = r.image ? `<img src="${esc(driveImg(r.image))}" alt="${esc(r.name)}" loading="lazy" referrerpolicy="no-referrer"${r.full ? ` data-full="${esc(r.full)}" onerror="if(!this.dataset.f){this.dataset.f=1;this.src=this.dataset.full}"` : ''}>` : '<img class="ph" src="assets/logo.webp" alt="">';
        return `<article class="prod${sold(r) ? ' sold' : ''}"><div class="prod-img">${img}</div><h3>${esc(r.name)}</h3><p>${esc(r.description || '')}</p>
            <div class="prod-buy"><b>${esc(price)}</b>${sold(r) ? '<span>Sold out</span>' : r.soon ? '' : `<a class="btn" href="${CONFIG.INSTAGRAM_DM_URL}" target="_blank" rel="noopener">Get now</a>`}</div></article>`;
    }).join('');
}
loadMotomart('merch').then(d => d.items.filter(i => i.kind === 'merch'))
    .then(renderMarket)
    .catch(() => { $('#market-track').innerHTML = '<p>The merch list didn’t load. Check your connection and open this page again.</p>'; });

