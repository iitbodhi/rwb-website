/* RWB — crew.js: the team on one big wheel, turned by the scroll. The team list is WARRIORS in data.js. */
(() => {
    const sec = $('#wheel'), hub = $('#hub'), text = $('#wheel-text'), n = WARRIORS.length, STEP = 14;
    sec.style.setProperty('--n', n);
    hub.innerHTML = WARRIORS.map((w, i) => `<img src="${w.photo}" alt="${esc(w.name)}" width="560" height="700" ${i < 3 ? '' : 'loading="lazy"'} decoding="async" draggable="false">`).join('');
    const pics = [...hub.children]; let on = -1, raf = 0, cur = 0;
    const span = () => sec.offsetHeight - innerHeight, goal = () => Math.max(0, Math.min(n - 1, -sec.getBoundingClientRect().top / span() * (n - 1)));
    const go = i => scrollTo({ top: sec.offsetTop + i / (n - 1) * span() + 1, behavior: 'smooth' });
    function draw() {
        const g = goal(), near = Math.round(g), want = near + (g - near) * .8;   /* each rider rests a little at the top of the wheel */
        cur += (want - cur) * .2; if (Math.abs(want - cur) < .002) cur = want;
        pics.forEach((p, i) => { const d = i - cur; p.style.visibility = Math.abs(d) > 2.6 ? 'hidden' : 'visible'; p.style.transform = `rotate(${(d * STEP).toFixed(2)}deg)`; p.classList.toggle('on', i === near); p.style.zIndex = 20 - Math.round(Math.abs(d) * 2); });
        if (near !== on) { const w = WARRIORS[near], up = near > on; on = near;
            text.innerHTML = `<div class="${up ? 'up' : 'down'}"><h2>${esc(w.nickname || w.name)}</h2><p class="who"><b>${esc(w.name)}</b>, ${esc(w.roleLabel)}</p><p>${esc(w.desc)}</p><p class="ridesit">${esc(w.bike).replace(/\s+·\s+/g, '<br>').replace(/ — (?=\d)/g, ', ').replace(/ — /g, ', named ')}</p></div>`;
            $$('#wheel-jump button').forEach(b => b.setAttribute('aria-pressed', b.dataset.to === w.role)); }
        raf = cur !== want ? requestAnimationFrame(draw) : 0;
    }
    const wake = () => { if (!raf) raf = requestAnimationFrame(draw); };
    addEventListener('scroll', wake, { passive: true }); addEventListener('resize', wake); wake();
    $('#wheel-jump').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(WARRIORS.findIndex(w => w.role === b.dataset.to)); });
    hub.addEventListener('click', e => { const i = pics.indexOf(e.target); if (i >= 0) go(i); });
    text.tabIndex = 0; text.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); go(Math.max(0, Math.min(n - 1, on + d))); } });
})();
