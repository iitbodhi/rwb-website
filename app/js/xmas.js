/* RWB Christmas (Dec 25 2026, Bodhi): falling snow that settles on the bottom bar, Santa passing by (sleigh in the sky, then on a
   bike along the snow), a Santa hat on Pookie. Drawn on the phone: no pictures, no network, no Supabase.
   Turns itself off: app/index.html only loads this file until XMAS_END. Safe to delete this file + that line + the sw.js entry later.
   Battery rules kept: nothing moves once html.calm is on (~10 s untouched), while hidden, with a sheet open or on the screens in OFF;
   snow holds still while scrolling; html.lite phones get a few flakes for 8 s per open and one Santa; reduced motion = settled snow only. */
(() => {
    const root = document.documentElement, body = document.body, bar = document.getElementById('tabbar'), sheet = document.getElementById('sheet');
    if (!bar || document.getElementById('xmas')) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const OFF = ['track', 'chat', 'gate', 'admin'];   /* the map (riding), typing and team work stay clean */
    const SANTA_GAP = 22000, PILE_H = 34;
    const lite = () => root.classList.contains('lite');
    const dark = () => { const t = root.dataset.theme; return t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches); };

    const css = document.createElement('style');
    css.textContent = `#xmas{position:fixed;left:0;right:0;top:0;z-index:8;overflow:hidden;pointer-events:none;contain:strict}
#xmas[hidden]{display:none}
#xmas canvas{position:absolute;left:0;width:100%;display:block}
#xmas .xm-santa{position:absolute;left:0;top:0}
#xmas .xm-santa svg{display:block;width:100%;height:auto;overflow:visible}
.xm-hat{position:absolute;left:-11px;top:-17px;width:36px;height:30px;transform:rotate(-20deg);pointer-events:none;filter:drop-shadow(0 2px 2px rgba(60,10,0,.35))}`;
    document.head.append(css);
    const box = document.createElement('div'); box.id = 'xmas'; box.setAttribute('aria-hidden', 'true'); box.hidden = true;
    const snow = document.createElement('canvas'), pile = document.createElement('canvas');
    box.append(snow, pile); body.append(box);
    const sx = snow.getContext('2d'), px = pile.getContext('2d');

    const hat = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    hat.setAttribute('viewBox', '0 0 36 30'); hat.setAttribute('class', 'xm-hat');
    hat.innerHTML = '<path d="M6 23C7 11 14 3 22 4c6 .8 9 6 10 12-3-3-5-4-7-4 2 3 3 7 3 11z" fill="#d8262c"/><path d="M22 4c6 .8 9 6 10 12-3-3-5-4-7-4-1-3-2-6-3-8z" fill="#a9161c"/><rect x="3" y="21" width="28" height="7.5" rx="3.75" fill="#fff"/><circle cx="32" cy="17.5" r="3.6" fill="#fff"/>';
    document.getElementById('pookie-fab')?.append(hat);

    /* ---- the two Santas (own drawings, both face right) ---- */
    const DEER = (x, y) => `<g transform="translate(${x} ${y})"><g stroke="#6b3f22" stroke-width="2.6" stroke-linecap="round" fill="none"><path d="M9 22l-6 8M12 23l-3 10M27 22l7 7M24 23l3 10"/></g><ellipse cx="18" cy="18" rx="13" ry="6.6" fill="#b67a45"/><path d="M26 17l5-12 6 3-4 12z" fill="#b67a45"/><ellipse cx="37" cy="6" rx="6.4" ry="3.9" fill="#b67a45"/><circle cx="43" cy="6.6" r="2" fill="#e02b2b"/><circle cx="37" cy="4.8" r=".9" fill="#1d100a"/><path d="M33 3l-3-8M31.4-1l-4-2M35 2l1-8M35.6-2l4-2.4" stroke="#5a3620" stroke-width="1.6" stroke-linecap="round" fill="none"/><path d="M5 16l-4-3" stroke="#f3e6da" stroke-width="3" stroke-linecap="round"/><path d="M28 12l6 4" stroke="#d8262c" stroke-width="2.4"/></g>`;
    const HEAD = '<circle cx="0" cy="0" r="6.6" fill="#f3c19c"/><path d="M-6 1c0 9 4 12 8 11s7-6 5.500-11c-3 2.500-9 2.500-13.500 0z" fill="#fff"/><path d="M-7-3C-6-12 1-15 6-11c-6-1-14 2-18 9-1-1 1-1 5-1z" fill="#d8262c"/><rect x="-8" y="-5.600" width="15.500" height="4" rx="2" fill="#fff"/><circle cx="-12.500" cy="-1.500" r="2.500" fill="#fff"/><circle cx="3.400" cy="0" r=".9" fill="#2a1710"/>';
    const SLEIGH = `<svg viewBox="0 0 214 74"><path d="M62 42C92 34 128 40 186 33" stroke="#c99a3a" stroke-width="1.300" fill="none"/>${DEER(96, 22)}${DEER(150, 15)}
<path d="M30 22c-8-6-16 0-15 9 0 5 3 8 3 13z" fill="#7d5a35"/><circle cx="21" cy="20" r="6" fill="#2f8a4e"/><rect x="26" y="17" width="10" height="13" rx="1.500" fill="#f0712f"/><path d="M31 17v13" stroke="#fff" stroke-width="2"/>
<path d="M39 44c-3-12 3-20 10-20s12 8 11 20z" fill="#d8262c"/><path d="M50 30l15 7" stroke="#d8262c" stroke-width="5.500" stroke-linecap="round"/><circle cx="66" cy="37.500" r="3" fill="#fff"/><g transform="translate(50 17)">${HEAD}</g>
<path d="M8 32c4 3 6 7 12 8h48c3 0 6-4 6-9 5 3 5 12 1 18-3 5-7 6-12 6H26C14 55 8 44 8 32z" fill="#b3191f"/><path d="M10 38c4 4 7 5 12 5h46c4 0 6-3 7-6" stroke="#f2c14e" stroke-width="2.200" fill="none"/><path d="M27 55l-3 8M60 55l3 8" stroke="#c99a3a" stroke-width="2.400"/><path d="M10 63h62c7 0 11-5 9-11" stroke="#f2c14e" stroke-width="3" stroke-linecap="round" fill="none"/></svg>`;
    const WHEEL = x => `<circle cx="${x}" cy="56" r="12" fill="none" stroke="#1c1a19" stroke-width="5"/><circle cx="${x}" cy="56" r="8.600" fill="none" stroke="#b9bcc0" stroke-width="1.200"/><path d="M${x - 8} 56h16M${x} 48v16M${x - 5.600} 50.400l11.200 11.200M${x + 5.600} 50.400l-11.200 11.200" stroke="#b9bcc0" stroke-width="1"/><circle cx="${x}" cy="56" r="2.600" fill="#6d7074"/>`;
    const BIKE = `<svg viewBox="0 0 116 70">${WHEEL(24)}${WHEEL(90)}
<path d="M24 56l22-8M90 56L79 27" stroke="#8d9196" stroke-width="3.600" stroke-linecap="round"/><rect x="43" y="42" width="24" height="15" rx="4" fill="#3b3d40"/><path d="M46 46h18M46 50h18M46 54h18" stroke="#85898e" stroke-width="1.200"/><path d="M62 55c-6 6-20 5-40 5" stroke="#a9adb2" stroke-width="4" stroke-linecap="round" fill="none"/>
<path d="M9 42c5-7 22-8 29-2" stroke="#8f1c1c" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M77 43c5-5 18-5 24 3" stroke="#8f1c1c" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M24 37h28l3 6H29z" fill="#2a1d17"/><path d="M52 41c0-9 8-12 17-11 5 .5 9 4 9 9l-9 5H55z" fill="#b3261f"/><path d="M55 38c6-4 13-4 20-1" stroke="#f3c9a0" stroke-width="1.500" fill="none"/><path d="M79 28l-6-5" stroke="#3b3d40" stroke-width="2.600" stroke-linecap="round"/><circle cx="84" cy="31" r="5.200" fill="#3b3d40"/><path d="M85.500 26.200a5 5 0 0 1 0 9.600z" fill="#fff1b8"/>
<path d="M30 36C16 38 8 28 13 18c2-4 6-6 8-10l6 1c1 4 8 8 8 17 0 5-2 9-5 10z" fill="#7d5a35"/><path d="M19 12l9 1" stroke="#f2c14e" stroke-width="2.400" stroke-linecap="round"/><rect x="21" y="1" width="8" height="8" rx="1.200" fill="#2f8a4e" transform="rotate(12 25 5)"/>
<path d="M34 38c-3-13 3-21 10-21 8 0 12 8 10 21z" fill="#d8262c"/><path d="M42 37l17 4-3 13" stroke="#b81d23" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M54 56h7" stroke="#1c1a19" stroke-width="6" stroke-linecap="round"/><path d="M35 35h19" stroke="#1c1a19" stroke-width="3"/><path d="M47 23l13 6 11-5" stroke="#d8262c" stroke-width="5.500" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="73" cy="23" r="3" fill="#fff"/><g transform="translate(47 11)">${HEAD}</g></svg>`;

    /* ---- size, settled snow ---- */
    let W = 0, H = 0, hgt = [], top = [], flakes = [], dirty = false, drawn = 0;
    function size() {
        const r = bar.getBoundingClientRect(), w = innerWidth, h = Math.round(r.top);
        if (!r.height || h < 200 || (w === W && h === H)) return;
        const keep = hgt.length && w === W;
        W = w; H = h; box.style.height = H + 'px';
        snow.width = W; snow.height = H; snow.style.height = H + 'px';   /* 1x is enough for soft dots: about 1 MB */
        const d = Math.min(2, devicePixelRatio || 1);
        pile.width = W * d; pile.height = PILE_H * d; pile.style.height = PILE_H + 'px'; pile.style.top = (H - PILE_H) + 'px'; px.setTransform(d, 0, 0, d, 0, 0);
        if (!keep) {
            const a = Math.random() * 6, n = Math.ceil(W / 4) + 1;
            top = Array.from({ length: n }, (_, i) => 17 + 6 * Math.sin(i / 9 + a) + 3 * Math.sin(i / 3.7 + a * 2));
            hgt = top.map(t => t * (still ? .8 : .35));
        }
        flakes = []; drawPile();
    }
    function drawPile() {
        const dk = dark(); px.clearRect(0, 0, W, PILE_H);
        px.beginPath(); px.moveTo(0, PILE_H);
        hgt.forEach((h, i) => px.lineTo(i * 4, PILE_H - h));
        px.lineTo(W, PILE_H); px.closePath();
        const g = px.createLinearGradient(0, PILE_H - 24, 0, PILE_H);
        g.addColorStop(0, '#ffffff'); g.addColorStop(1, dk ? '#b9cbe0' : '#cfdeee');
        px.fillStyle = g; px.fill();
        px.strokeStyle = dk ? 'rgba(255,255,255,.5)' : 'rgba(110,145,185,.6)'; px.lineWidth = 1; px.stroke();
        dirty = false; drawn = performance.now();
    }
    function land(x) {
        const c = Math.round(x / 4);
        for (let i = c - 5; i <= c + 5; i++) if (hgt[i] != null) hgt[i] = Math.min(top[i], hgt[i] + .8 * Math.exp(-((i - c) ** 2) / 8));
        dirty = true;
    }

    /* ---- falling snow ---- */
    const add = y => { const z = Math.random(); flakes.push({ x: Math.random() * W, y: y ?? -6, r: 1.3 + z * 2.2, v: 38 + z * 46, a: Math.random() * 6.3, s: 8 + Math.random() * 14 }); };
    let run = false, fade = 1, last = 0, liteTill = 0, owed = 0, lastSanta = -1e9, nth = 0;
    const allowed = () => !document.hidden && !bar.hidden && !body.classList.contains('blocked') && !OFF.includes(body.dataset.route) && !!body.dataset.route;
    const awake = () => !root.classList.contains('calm') && !sheet?.open;
    const step = now => {
        if (!run) return;
        if (!allowed() || sheet?.open) { run = false; return; }
        const dt = Math.min(.06, (now - last) / 1000); last = now;
        if (!root.classList.contains('scrolling')) {
            const spawn = awake() && (!lite() || now < liteTill), max = lite() ? 16 : 36;
            if (spawn) { owed += dt * max / 9; while (owed >= 1) { owed--; if (flakes.length < max) add(); } }
            fade = spawn ? Math.min(1, fade + dt * 2) : Math.max(0, fade - dt / 2);   /* resting: what's still in the air melts away in 2 s */
            sx.clearRect(0, 0, W, H); sx.globalAlpha = fade; sx.fillStyle = dark() ? 'rgba(240,246,255,.85)' : '#fff'; sx.strokeStyle = 'rgba(96,138,186,.75)'; sx.lineWidth = 1;
            sx.beginPath();
            flakes = flakes.filter(f => {
                f.y += f.v * dt; f.a += dt * 1.3; const x = f.x + Math.sin(f.a) * f.s;
                if (f.y >= H - (hgt[Math.round(x / 4)] || 4)) { land(x); return false; }
                sx.moveTo(x + f.r, f.y); sx.arc(x, f.y, f.r, 0, 6.3); return true;
            });
            sx.fill(); if (!dark()) sx.stroke();   /* white flakes need a thin blue edge on the ivory theme */
            if (!fade) flakes = [];
            if (dirty && now - drawn > 300) drawPile();
            if (spawn && now - lastSanta > SANTA_GAP) { lastSanta = lite() ? 1e12 : now; santa(); }
            if (!spawn && !flakes.length) { run = false; if (dirty) drawPile(); return; }   /* everything has landed: rest */
        }
        setTimeout(() => requestAnimationFrame(step), 24);   /* ~25-30 pictures a second, not 60-120 */
    };

    /* ---- Santa: one element moved by the graphics chip, removed when he's gone ---- */
    function santa() {
        const ride = nth++ % 2 === 1, back = nth % 4 > 1, w = ride ? 92 : Math.min(200, W * .46), h = w * (ride ? 70 / 116 : 74 / 214);
        const el = document.createElement('div'); el.className = 'xm-santa'; el.style.width = w + 'px'; el.innerHTML = ride ? BIKE : SLEIGH;
        if (back) el.firstChild.style.transform = 'scaleX(-1)';
        box.insertBefore(el, pile);   /* the bike's wheels sink a little into the settled snow */
        const y = ride ? H - h - 4 : 90 + Math.random() * H * .2, P = 8;
        const kf = Array.from({ length: P + 1 }, (_, i) => {
            const t = i / P, k = back ? 1 - t : t, x = -w - 10 + k * (W + w + 20);
            const dy = ride ? (i % 2 ? -2 : 0) : -34 * Math.sin(Math.PI * t) + (i % 2 ? 5 : -5);
            return { transform: `translate3d(${x.toFixed(1)}px,${(y + dy).toFixed(1)}px,0) rotate(${ride ? 0 : ((back ? 1 : -1) * 5 * Math.cos(Math.PI * t)).toFixed(1)}deg)`, easing: ride ? 'linear' : 'ease-in-out' };
        });
        if (!ride) kf.forEach(k => { k.easing = 'linear'; });
        const an = el.animate(kf, { duration: ride ? 6500 : 8000, fill: 'both' }); an.onfinish = an.oncancel = () => el.remove();
    }

    /* ---- woken only by changes (screen, sheet, calm, theme, app back in front): no timers of its own ---- */
    let was = false;
    function sync() {
        const ok = allowed(); if (box.hidden === ok) box.hidden = !ok;
        if (!ok) { was = false; box.querySelectorAll('.xm-santa').forEach(e => e.remove()); return; }
        if (!was) { was = true; size(); }
        if (still || run || !W || !awake()) return;
        if (lite() && performance.now() > liteTill) return;
        run = true; last = performance.now(); requestAnimationFrame(step);
    }
    const mo = new MutationObserver(sync);
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
    mo.observe(body, { attributes: true, attributeFilter: ['class', 'data-route'] });
    mo.observe(bar, { attributes: true, attributeFilter: ['hidden'] });
    if (sheet) mo.observe(sheet, { attributes: true, attributeFilter: ['open'] });
    new MutationObserver(() => W && drawPile()).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    addEventListener('resize', () => { if (!box.hidden) size(); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) liteTill = performance.now() + 8000; sync(); });
    /* start once the intro has gone */
    const boot = document.getElementById('boot');
    const go = () => { const n = performance.now(); liteTill = n + 8000; lastSanta = n - SANTA_GAP + 3500; sync(); };
    if (!boot || boot.dataset.out) go();
    else { const bo = new MutationObserver(() => { if (boot.dataset.out) { bo.disconnect(); go(); } }); bo.observe(boot, { attributes: true }); }
})();
