/* RWB Christmas v2 (Dec 25 2026, Bodhi): snow at different depths with wind, a pile on the bottom bar with real weight, and snow you can play with
   (touch the pile and drag = a snowball that grows as it rolls and clears the snow; let go = throw it; it bursts on the edges, the ground or Santa).
   Santa on a bike and a sleigh with galloping reindeer are 16-frame pictures rendered in Blender by tools/xmas (app/img/xmas-*.webp, on GitHub
   Pages: no Supabase). Turns itself off: app/index.html only loads this file until its end date. To remove: this file, the pictures, that line, the sw.js entry.
   Battery rules kept: the snow rests once html.calm is on (~10 s untouched); Santa keeps passing every SANTA_GAP for WAIT after the last touch (riders
   wait for him: gifts), asleep between rides, then rests too. All rests while hidden, with a sheet open and on the screens in OFF; holds still during a
   real scroll. html.lite phones: a few flakes for 8 s per open, Santa on his bike as often as everyone (no track in the pile: redrawing it is the
   costly part). Reduced motion: no falling snow or sleigh, just the bike passing, so nobody is shut out of the gifts. */
(() => {
    const root = document.documentElement, body = document.body, bar = document.getElementById('tabbar'), sheet = document.getElementById('sheet');
    if (!bar || document.getElementById('xmas')) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const OFF = ['track', 'chat', 'gate', 'admin'];   /* the map (riding), typing and team work stay clean */
    const SANTA_GAP = 15000, WAIT = 90000, STEP = 3, PH = 60, G = 1500, rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const lite = () => root.classList.contains('lite');
    const dark = () => { const t = root.dataset.theme; return t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches); };

    const css = document.createElement('style');
    css.textContent = `#xmas{position:fixed;left:0;right:0;top:0;z-index:8;overflow:hidden;pointer-events:none;contain:strict}
#xmas[hidden]{display:none}
#xmas>canvas{position:absolute;left:0;width:100%;display:block}
#xmas .xm-santa{position:absolute;left:0;top:0}
#xmas .xm-santa canvas{display:block;width:100%;height:100%}
#pookie-fab{transition:opacity .3s}
.xm-egg #pookie-fab{opacity:0!important;pointer-events:none}   /* Pookie steps aside for the show */
#xmas .xm-say{position:absolute;left:0;right:0;top:16%;padding:44px 12px 40px;text-align:center;color:#fff;background:radial-gradient(closest-side,rgba(16,8,32,.96),rgba(16,8,32,.86) 58%,rgba(16,8,32,0))}
#xmas .xm-say img{display:block;width:min(84vw,430px);height:auto;margin:0 auto 10px;filter:drop-shadow(0 8px 18px rgba(255,140,30,.5))}
#xmas .xm-say b{display:block;font:800 min(2.1rem,8.2vw)/1 var(--display);text-transform:uppercase;letter-spacing:.02em}
#xmas .xm-say span{display:block;margin-top:9px;font:600 1.02rem/1.3 var(--body);color:#ffe2c4}
#xmas .xm-hit{position:absolute;left:0;right:0;bottom:0;pointer-events:auto;touch-action:none;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
.xm-hat{position:absolute;left:-15px;top:-21px;width:46px;height:auto;transform:rotate(-14deg);pointer-events:none;filter:drop-shadow(0 2px 2px rgba(60,10,0,.35))}`;
    document.head.append(css);
    const box = document.createElement('div'); box.id = 'xmas'; box.setAttribute('aria-hidden', 'true'); box.hidden = true;
    const snow = document.createElement('canvas'), pile = document.createElement('canvas'), hit = document.createElement('div'); hit.className = 'xm-hit';
    box.append(snow, pile, hit); body.append(box);
    const sx = snow.getContext('2d'), px = pile.getContext('2d');
    const hat = new Image(); hat.className = 'xm-hat'; hat.alt = ''; hat.src = 'img/xmas-hat.webp'; document.getElementById('pookie-fab')?.append(hat);

    /* ---- soft flake pictures, drawn once per theme ---- */
    let pics = null, picDark = null;
    function flakePics() {
        const dk = dark(); if (pics && picDark === dk) return; picDark = dk;
        const make = (S, fn) => { const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.translate(S / 2, S / 2); fn(x, S / 2); return c; };
        const glow = (x, X, Y, r, col, a) => { const g = x.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(.45, `rgba(${col},${a * .75})`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.beginPath(); x.arc(X, Y, r, 0, 7); x.fill(); };
        const clump = soft => make(48, (x, R) => {   /* a flake is a little clump of crystals, never a perfect dot */
            const b = Array.from({ length: 6 }, (_, i) => [Math.cos(i * 1.05 + rnd(-.4, .4)) * R * rnd(.12, .34), Math.sin(i * 1.05 + rnd(-.4, .4)) * R * rnd(.12, .34), R * rnd(.3, .5)]);
            if (!dk) b.forEach(p => glow(x, p[0] + 1, p[1] + 2, p[2] * 1.5, '92,128,176', soft ? .2 : .3));   /* a cool shadow, so white shows on the ivory theme */
            b.forEach(p => glow(x, p[0], p[1], p[2] * (soft ? 1.35 : 1.05), '255,255,255', soft ? .5 : .95));
        });
        const crystal = make(64, (x, R) => {
            const arms = () => { for (let i = 0; i < 6; i++) { x.save(); x.rotate(i * Math.PI / 3); x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -R * .82); [[.36, .22], [.58, .17]].forEach(([p, l]) => { x.moveTo(-R * l, -R * (p + l * .8)); x.lineTo(0, -R * p); x.lineTo(R * l, -R * (p + l * .8)); }); x.stroke(); x.restore(); } };
            x.lineCap = 'round'; if (!dk) { x.strokeStyle = 'rgba(92,128,176,.55)'; x.lineWidth = 7; arms(); }
            x.strokeStyle = 'rgba(255,255,255,.95)'; x.lineWidth = 3.4; arms();
        });
        pics = { far: [clump(true), clump(true)], mid: [clump(false), clump(false), clump(false)], near: [clump(true)], crystal };
    }

    /* ---- size, the pile (a row of heights, STEP px apart) ---- */
    let W = 0, H = 0, D = 1, n = 0, hgt = [], cap = [], glint = [], flakes = [], dirty = false, bumpy = false;
    function size() {
        const r = bar.getBoundingClientRect(), w = innerWidth, h = Math.round(r.top);
        if (!r.height || h < 200 || (w === W && h === H)) return;
        const keep = hgt.length && w === W;
        W = w; H = h; D = lite() ? 1 : Math.min(1.5, devicePixelRatio || 1); box.style.height = H + 'px';
        snow.width = W * D; snow.height = H * D; snow.style.height = H + 'px';
        const d = Math.min(2, devicePixelRatio || 1);
        pile.width = W * d; pile.height = PH * d; pile.style.height = PH + 'px'; pile.style.top = (H - PH) + 'px'; px.setTransform(d, 0, 0, d, 0, 0);
        if (!keep) {
            const a = rnd(0, 6); n = Math.ceil(W / STEP) + 1;
            cap = Array.from({ length: n }, (_, i) => 23 + 7 * Math.sin(i / 17 + a) + 4 * Math.sin(i / 6.3 + a * 2));   /* where drifts settle when nobody touches them */
            hgt = cap.map(c => c * (still ? .7 : .45)); glint = Array.from({ length: Math.round(W / 9) }, () => [rnd(0, W), rnd(.1, .8), rnd(.3, 1)]);
        }
        flakes = []; flakePics(); drawPile();
    }
    const at = x => hgt[clamp(Math.round(x / STEP), 0, n - 1)] || 0;
    function drawPile() {
        const dk = dark(); dirty = false; px.clearRect(0, 0, W, PH);
        const s = hgt.map((h, i) => ((hgt[i - 1] ?? h) + 2 * h + (hgt[i + 1] ?? h)) / 4);
        const line = dy => { px.beginPath(); px.moveTo(0, PH - s[0] + dy); for (let i = 1; i < n; i++) { const x = i * STEP, y = PH - s[i] + dy; px.quadraticCurveTo(x - STEP, PH - s[i - 1] + dy, x - STEP / 2, (PH - s[i - 1] + y) / 2 + dy / 2 - dy / 2); } px.lineTo(W, PH - s[n - 1] + dy); };
        line(0); px.lineTo(W, PH); px.lineTo(0, PH); px.closePath();
        px.save(); px.shadowColor = dk ? 'rgba(0,0,0,.45)' : 'rgba(84,112,150,.45)'; px.shadowBlur = 7; px.shadowOffsetY = -1;
        const g = px.createLinearGradient(0, PH - 34, 0, PH); g.addColorStop(0, '#fff'); g.addColorStop(.45, dk ? '#e6eef8' : '#f3f8fe'); g.addColorStop(1, dk ? '#a9bdd6' : '#c3d6ea');
        px.fillStyle = g; px.fill(); px.restore();
        px.save(); px.clip();
        for (let i = 4; i < n - 4; i += 2) { const k = (s[i + 4] - s[i - 4]) / 8; if (Math.abs(k) < .1 || s[i] < 3) continue;   /* slopes turned away from the light are bluer: wide soft dabs, no stripes */
            const x = i * STEP, y = PH - s[i] * .55, r = 13, q = px.createRadialGradient(x, y, 0, x, y, r), c = k < 0 ? '96,132,180' : '255,255,255', o = Math.min(.16, Math.abs(k) * .16); q.addColorStop(0, `rgba(${c},${o})`); q.addColorStop(1, `rgba(${c},0)`); px.fillStyle = q; px.fillRect(x - r, y - r, r * 2, r * 2); }
        px.lineWidth = 3; px.strokeStyle = 'rgba(255,255,255,.9)'; line(1.4); px.stroke();
        glint.forEach(([x, k, a]) => { const h = at(x); if (h > 5) { px.fillStyle = k > .5 ? `rgba(255,255,255,${a})` : `rgba(120,152,194,${a * .5})`; px.fillRect(x, PH - h * k, 1.2, 1.2); } });
        px.restore();
        hit.style.height = Math.round(Math.max(12, Math.min(34, Math.max(...s) + 6))) + 'px';
    }
    const drop = (x, v, spread = 3) => { const c = x / STEP; let t = 0; const a = Math.max(0, Math.floor(c - spread * 2)), b = Math.min(n - 1, Math.ceil(c + spread * 2)); for (let i = a; i <= b; i++) t += Math.exp(-((i - c) ** 2) / spread); for (let i = a; i <= b; i++) hgt[i] = Math.min(PH - 8, hgt[i] + v / STEP * Math.exp(-((i - c) ** 2) / spread) / t); dirty = bumpy = true; };
    function slump() {   /* snow steeper than it can stand slides down, and sharp tops round off; stops by itself */
        bumpy = false; const M = STEP * .55;
        for (let k = 0; k < 4; k++) {
            for (let i = 1; i < n; i++) { const j = k % 2 ? n - i : i, d = hgt[j] - hgt[j - 1], o = Math.abs(d) - M; if (o > .04) { const m = o * .4 * Math.sign(d); hgt[j] -= m; hgt[j - 1] += m; dirty = bumpy = true; } }
            for (let i = 2; i < n - 2; i++) { const c = (hgt[i - 2] + hgt[i + 2]) / 2 - hgt[i]; if (Math.abs(c) > .9) { const m = c * .12; hgt[i] += m; hgt[i - 2] -= m / 2; hgt[i + 2] -= m / 2; dirty = bumpy = true; } }
        }
        for (let i = 0; i < n; i++) if (hgt[i] < 0) hgt[i] = 0;
    }

    /* ---- flakes, powder, splats ---- */
    let run = false, last = 0, fade = 1, owed = 0, liteTill = 0, clock = rnd(0, 99), powder = [], splats = [], ball = null, thrown = [], santas = [], lastSanta = -1e9, nth = 0, scrollAt = -1e9;
    const finger = { x: -999, y: 0, vx: 0, vy: 0, t: 0 };
    function add() {
        const z = Math.random(), L = z < .5 ? 0 : z < .9 ? 1 : 2;   /* far and slow, middle, near and out of focus */
        const c = L === 1 && Math.random() < .3; flakes.push({ L, c, pic: c ? pics.crystal : pics[['far', 'mid', 'near'][L]][Math.random() * [2, 3, 1][L] | 0], x: rnd(-30, W + 30), y: -20, s: c ? rnd(10, 15) : [rnd(3.5, 6), rnd(7, 11), rnd(15, 22)][L], v: [rnd(22, 34), rnd(44, 66), rnd(85, 115)][L], a: rnd(0, 6), f: rnd(.6, 1.5), w: [4, 9, 14][L], r: rnd(0, 6), q: rnd(-.8, .8), o: [.75, 1, .5][L], px: 0, py: 0 });
    }
    const puff = (x, y, k, sp, vx = 0, vy = 0, gold) => { if (powder.length > 160) return; for (let i = 0; i < k; i++) { const a = rnd(0, 6.3), v = sp * Math.sqrt(Math.random()); powder.push({ x, y, vx: vx + Math.cos(a) * v, vy: vy + Math.sin(a) * v, r: rnd(.7, 2.6), t: 0, l: rnd(.4, .9), gold }); } };
    const dot = (x, y, r, a) => { sx.globalAlpha = a; sx.drawImage(pics.mid[0], x - r * 1.7, y - r * 1.7, r * 3.4, r * 3.4); };
    function paintBall(b) {
        const r = b.r; sx.save(); sx.globalAlpha = 1; sx.translate(b.x, b.y);
        sx.shadowColor = dark() ? 'rgba(0,0,0,.5)' : 'rgba(70,100,140,.5)'; sx.shadowBlur = 8 * D; sx.shadowOffsetY = 3 * D;
        const g = sx.createRadialGradient(-r * .35, -r * .4, r * .1, 0, 0, r * 1.05); g.addColorStop(0, '#fff'); g.addColorStop(.55, '#edf4fc'); g.addColorStop(1, '#a9c0dc');
        sx.fillStyle = g; sx.beginPath(); for (let i = 0; i <= 22; i++) { const a = i / 22 * 6.2832, q = r * (1 + .05 * Math.sin((a + b.rot) * 5) + .035 * Math.sin((a + b.rot) * 9 + 1)); sx.lineTo(Math.cos(a) * q, Math.sin(a) * q); } sx.fill();
        sx.shadowColor = 'transparent'; sx.rotate(b.rot);
        for (let i = 0; i < 7; i++) { const a = i * 2.4, q = r * (.2 + .09 * i); sx.fillStyle = i % 2 ? 'rgba(130,160,200,.35)' : 'rgba(255,255,255,.8)'; sx.beginPath(); sx.arc(Math.cos(a) * q, Math.sin(a) * q, r * .12, 0, 7); sx.fill(); }   /* lumps, so you can see it roll */
        sx.restore();
    }
    const splat = (x, y, r) => { splats.push({ x, y, r, t: 0, b: Array.from({ length: 13 }, (_, i) => { const a = i * 2.4, q = i ? r * rnd(.5, 1.5) : 0; return [Math.cos(a) * q, Math.sin(a) * q, i ? r * rnd(.2, .55) : r * .95, rnd(4, 26)]; }) }); puff(x, y, 22, 190); };

    /* ---- playing with the snow ---- */
    const where = e => ({ x: e.clientX, y: e.clientY });
    hit.addEventListener('pointerdown', e => {
        const p = where(e); if (ball) return; e.preventDefault(); try { hit.setPointerCapture(e.pointerId); } catch { /* fine */ }
        ball = { id: e.pointerId, x: p.x, y: p.y, tx: p.x, ty: p.y, r: 4, vol: 60, rot: 0, hist: [[performance.now(), p.x, p.y]] }; scoop(p.x, 14); go();
    });
    function scoop(x, w) {   /* takes the snow under the ball into it; what doesn't fit is pushed aside */
        let got = 0; const c = x / STEP, k = w / STEP; for (let i = Math.max(0, Math.ceil(c - k)); i <= Math.min(n - 1, c + k); i++) { const f = 1 - ((i - c) / k) ** 2, m = hgt[i] * f * .85; hgt[i] -= m; got += m * STEP; }
        if (got > 1) { const room = Math.max(0, 1700 - ball.vol), take = Math.min(room, got); ball.vol += take; if (got > take) { const dir = Math.sign(ball.tx - ball.x) || 1; drop(clamp(x + dir * (w + 6), 0, W), (got - take) * .45); } dirty = bumpy = true; puff(x, H - 5, Math.min(5, got / 25), 60, finger.vx * .15, -50); }
        ball.r = 5 + Math.sqrt(ball.vol) * .5;
    }
    hit.addEventListener('pointermove', e => { if (!ball || e.pointerId !== ball.id) return; const p = where(e), t = performance.now(); ball.tx = p.x; ball.ty = p.y; ball.hist.push([t, p.x, p.y]); while (ball.hist.length > 2 && t - ball.hist[0][0] > 90) ball.hist.shift(); });
    const release = e => {
        if (!ball || e.pointerId !== ball.id) return; const a = ball.hist[0], b = ball.hist[ball.hist.length - 1], dt = Math.max(.016, (performance.now() - a[0]) / 1000);
        ball.vx = clamp((b[1] - a[1]) / dt, -1700, 1700); ball.vy = clamp((b[2] - a[2]) / dt, -1900, 1200); thrown.push(ball); ball = null; go();
    };
    hit.addEventListener('pointerup', release); hit.addEventListener('pointercancel', release);
    addEventListener('pointermove', e => { if (!run) return; const t = performance.now(), d = Math.max(8, t - finger.t) / 1000; finger.vx = clamp((e.clientX - finger.x) / d, -900, 900); finger.vy = clamp((e.clientY - finger.y) / d, -900, 900); finger.x = e.clientX; finger.y = e.clientY; finger.t = t; }, { passive: true });
    addEventListener('scroll', () => { scrollAt = performance.now(); }, { passive: true, capture: true });

    /* ---- the secret: a snowball that hits Santa on his bike can knock him off (he's fine), and he may drop a real gift. The database decides both
       (supabase/128-santa-prizes.sql, through window.RWBSanta in app.js): a hit answers "the next one topples him" about 1 time in 60, more often for
       active riders; only then are the pictures fetched. Every real fall gives a gift (file 129). ---- */
    let egg = null, gifts = [], sure = false, lucky = false; try { sure = localStorage.getItem('rwb-xmas-egg') === '1'; lucky = localStorage.getItem('rwb-xmas-next') === '1'; } catch { /* ignore */ }   /* rwb-xmas-egg = 1: always falls (to test; no gift) */
    const setLucky = v => { lucky = v; try { v ? localStorage.setItem('rwb-xmas-next', '1') : localStorage.removeItem('rwb-xmas-next'); } catch { /* ignore */ } if (v) eggPics(); };
    const tellHit = () => window.RWBSanta?.hit().then(r => { if (r?.next) setLucky(true); }).catch(() => { /* offline: just a hit */ });
    const showWin = w => setTimeout(() => { if (allowed() && !sheet?.open) window.RWBSanta?.show(w); }, 250);   /* anywhere else it waits in the bell */
    const EP = {}, eggPics = () => { ['fall', 'gifts', 'hoho'].forEach(k => { if (!EP[k]) { EP[k] = new Image(); EP[k].src = `img/xmas-${k}.webp`; } }); return ['fall', 'gifts', 'hoho'].every(k => EP[k].complete && EP[k].naturalWidth); };
    function topple(s) {
        const t = s.an.currentTime || 0, k = s.back ? 1 - t / s.ms : t / s.ms, x0 = -s.w - 10 + k * s.span, w = 266, h = 148, dir = s.back ? -1 : 1, bx = x0 + s.w * (s.back ? .52 : .48), at0 = bx - w * (s.back ? .574 : .426), lim = s.back ? 62 - w * .22 : W - 62 - w * .78, to = s.back ? Math.max(at0 - 46, lim) : Math.min(at0 + 46, lim); if ((to - at0) * dir < -14) return false;   /* no room left to fall into */
        s.an.onfinish = null; s.an.cancel(); s.el.remove(); santas = santas.filter(o => o !== s);
        const el = document.createElement('div'), c = document.createElement('canvas'), q = Math.min(1, w * Math.min(3, devicePixelRatio || 1) / 432); c.width = 432 * q; c.height = 241 * q; if (s.back) c.style.transform = 'scaleX(-1)';
        el.className = 'xm-santa'; el.style.cssText = `width:${w}px;height:${h}px;top:${H - 10.8 - 148}px`; el.append(c); box.insertBefore(el, pile);
        el.animate([{ transform: `translate3d(${at0}px,0,0)` }, { transform: `translate3d(${to}px,0,0)` }], { duration: 1250, easing: 'cubic-bezier(.15,.65,.4,1)', fill: 'both' });
        egg = { el, c, x: c.getContext('2d'), t: 0, f: -1, dir, land: to + w * (s.back ? .22 : .78), rain: 0, said: false, w }; root.classList.add('xm-egg');
        if (lucky) { const e = egg; setLucky(false); const ask = n => window.RWBSanta?.open().then(w => { if (!w) return; e.win = w; if (egg !== e) showWin(w); }).catch(() => { if (n) setTimeout(() => ask(n - 1), 3000); else setLucky(true); }); ask(4); }   /* weak signal: asks again (the database gives the same gift), at worst he falls again next time */
        return true;
    }
    function eggFrame(dt) {
        const e = egg; e.t += dt; let f = Math.floor(e.t * 18); if (f > 65) f = 52 + (f - 52) % 14;
        if (f !== e.f) { if (e.f < 24 && f >= 24) { puff(e.land, H - 34, 60, 260, 0, -160); drop(e.land, 420, 14); } if (e.f < 11 && f >= 11) puff(e.land - e.dir * 90, H - 16, 26, 170, e.dir * 60, -90); e.f = f; e.x.clearRect(0, 0, e.c.width, e.c.height); e.x.drawImage(EP.fall, f % 8 * 432, (f >> 3) * 241, 432, 241, 0, 0, e.c.width, e.c.height); }
        if (e.t > 2.5 && !e.said) { e.said = true; e.say = document.createElement('div'); e.say.className = 'xm-say'; e.say.innerHTML = '<img src="img/xmas-hoho.webp" alt=""><b>You toppled Santa!</b><span></span>';
            const who = body.dataset.route === 'home' ? (document.querySelector('#app header.top h1')?.textContent || '').replace(/^Hi,\s*/i, '').trim().slice(0, 20) : ''; e.say.lastChild.textContent = `He's fine. Merry Christmas${who && who !== 'Demo' ? ', ' + who : ''}!`; box.append(e.say);
            e.say.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'both' }); e.say.firstChild.animate([{ transform: 'scale(.2) rotate(-12deg)' }, { transform: 'scale(1.14) rotate(3deg)', offset: .6 }, { transform: 'scale(1) rotate(-3deg)' }], { duration: 750, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'both' });
            [1, 2].forEach(i => e.say.children[i].animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 450, delay: 300 + i * 160, easing: 'ease-out', fill: 'both' })); for (let i = 0; i < 5; i++) puff(W * rnd(.15, .85), H * rnd(.22, .42), 9, 150, 0, -30, true); }
        if (e.t > 2.5 && e.t < 6.2) { e.rain += dt; while (e.rain > .075) { e.rain -= .075; if (gifts.length < (lite() ? 22 : 46)) gifts.push({ x: rnd(14, W - 14), y: -30, vx: rnd(-26, 26), vy: rnd(60, 190), a: rnd(-3, 3), va: rnd(-4, 4), s: rnd(20, 34), k: Math.random() * 4 | 0, n: 0 }); } }
        if (e.win && e.say && !e.told) { e.told = true; e.say.lastChild.textContent = 'He dropped a gift for you!'; }
        const end = e.win ? 6.4 : 9.4; if (e.t > end && !e.bye) { e.bye = true; [e.say, e.el].forEach(o => o.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, fill: 'forwards' })); puff(e.land, H - 40, 50, 200, 0, -80); gifts.forEach(g => puff(g.x, g.y, 3, 110, 0, -50, true)); gifts = []; }
        if (e.t > end + .5) eggEnd();
    }
    const eggEnd = () => { if (egg) { root.classList.remove('xm-egg');   /* only when it's on: touching the class wakes sync() again */ egg.el.remove(); egg.say?.remove(); const w = egg.win; egg = null; if (w) showWin(w); } gifts = []; };
    function giftRain(dt) {   /* presents fall, bounce once or twice and sit in the snow */
        gifts.forEach(g => { if (!g.sit) { g.vy += 900 * dt; g.x += g.vx * dt; g.y += g.vy * dt; g.a += g.va * dt; const fl = H - at(g.x) - g.s * .36; if (g.y > fl && g.vy > 0) { g.y = fl; if (g.n++ < 2 && g.vy > 130) { g.vy *= -.36; g.va *= -.5; puff(g.x, fl + g.s * .4, 3, 60, 0, -40); } else { g.sit = true; g.a *= .15; } } }
            sx.globalAlpha = 1; sx.save(); sx.translate(g.x, g.y); sx.rotate(g.a); sx.drawImage(EP.gifts, g.k * 80, 0, 80, 80, -g.s / 2, -g.s / 2, g.s, g.s); sx.restore(); });
    }

    /* ---- Santa ---- */
    const KIND = {
        sleigh: { src: 'img/xmas-sleigh.webp', w: 464, h: 209, show: () => Math.min(270, W * .66) },
        bike: { src: 'img/xmas-bike.webp', w: 250, h: 228, show: () => 128 }
    };
    const need = k => { const K = KIND[k]; if (!K.img) { K.img = new Image(); K.img.onload = () => { K.ok = true; }; K.img.src = K.src; } return K.ok; };
    function santa() {
        const only = lite() || still, kind = !only && nth % 3 === 2 && need('sleigh') ? 'sleigh' : 'bike', K = KIND[kind]; if (!need(kind)) return false;   /* the bike first: only hits on the bike can win */
        const back = only ? nth % 2 > 0 : nth % 3 === 1 || nth % 6 === 5, w = K.show(), h = w * K.h / K.w, el = document.createElement('div'), c = document.createElement('canvas'), q = Math.min(1, w * Math.min(3, devicePixelRatio || 1) / K.w); nth++;
        c.width = K.w * q; c.height = K.h * q; el.className = 'xm-santa'; el.style.cssText = `width:${w}px;height:${h}px`; el.append(c); if (back) c.style.transform = 'scaleX(-1)';
        box.insertBefore(el, pile);   /* behind the pile: the wheels run through the snow */
        const ride = kind === 'bike', y = ride ? H - h - 5 : 74 + rnd(0, H * .16), P = 24, span = W + w + 20, ms = ride ? span / 73 * 1000 : 9000;
        const kf = Array.from({ length: P + 1 }, (_, i) => { const t = i / P, k = back ? 1 - t : t, dy = ride ? 0 : -46 * Math.sin(Math.PI * t) + 7 * Math.sin(t * 12);
            return { transform: `translate3d(${(-w - 10 + k * span).toFixed(1)}px,${(y + dy).toFixed(1)}px,0) rotate(${ride ? 0 : ((back ? 1 : -1) * 6 * Math.cos(Math.PI * t)).toFixed(1)}deg)`, easing: 'linear' }; });
        const s = { el, x: c.getContext('2d'), c, K, ride, back, w, h, f: -1, an: el.animate(kf, { duration: ms, fill: 'both' }), ms, dust: 0, span };
        if (ride && (sure || lucky)) eggPics();
        s.an.onfinish = () => { el.remove(); santas = santas.filter(o => o !== s); }; santas.push(s); return true;
    }
    function santaFrame(s, dt) {
        const t = s.an.currentTime || 0, f = Math.floor(t / 40) % 16;
        if (f !== s.f) { s.f = f; s.x.clearRect(0, 0, s.c.width, s.c.height); s.x.drawImage(s.K.img, (f % 4) * s.K.w, (f >> 2) * s.K.h, s.K.w, s.K.h, 0, 0, s.c.width, s.c.height); }
        s.dust += dt; if (s.dust < .05) return; s.dust = 0;
        const k = s.back ? 1 - t / s.ms : t / s.ms, x = -s.w - 10 + k * s.span, dir = s.back ? -1 : 1;
        if (s.ride) { const rear = x + s.w * (s.back ? .77 : .23), front = x + s.w * (s.back ? .21 : .79);
            if (rear > 0 && rear < W && at(rear) > 3) { puff(rear - dir * 10, H - at(rear) * .7, 3, 45, -dir * 70, -80); }
            [rear, front].forEach(q => { const i = Math.round(q / STEP); if (hgt[i] > 7 && !lite()) { hgt[i] -= .5; dirty = true; } });   /* he leaves a track */
        } else { const r = s.el.getBoundingClientRect(); puff(s.back ? r.right - 12 : r.left + 12, r.top + r.height * .85, 2, 26, -dir * 30, 6, true); }
    }

    /* ---- one step ---- */
    const allowed = () => !document.hidden && !bar.hidden && !body.classList.contains('blocked') && !OFF.includes(body.dataset.route) && !!body.dataset.route;
    const awake = () => !root.classList.contains('calm') && !sheet?.open;
    let touched = performance.now(), timer = 0; ['pointerdown', 'keydown', 'scroll'].forEach(k => addEventListener(k, () => { touched = performance.now(); if (!run) arm(); }, { passive: true, capture: true }));
    const waiting = () => !sheet?.open && performance.now() - touched < WAIT;   /* someone is here, maybe just watching for Santa */
    const arm = () => { clearTimeout(timer); timer = 0; if (allowed() && waiting()) timer = setTimeout(() => { timer = 0; if (allowed() && waiting()) go(); }, Math.max(700, lastSanta + SANTA_GAP - performance.now() + 30)); };
    const step = now => {
        if (!run) return;
        if (!allowed() || sheet?.open) { run = false; return; }
        const play = ball || egg || thrown.length || powder.length || splats.length, dt = Math.min(.05, (now - last) / 1000); last = now;
        if (play || now - scrollAt > 160) {
            const spawn = !still && awake() && (!lite() || now < liteTill), max = lite() ? 18 : 60;
            clock += dt; const wind = 16 * Math.sin(clock * .23) + 9 * Math.sin(clock * .61 + 2);
            if (spawn) { owed += dt * max / 11; while (owed >= 1) { owed--; if (flakes.length < max) add(); } }
            fade = spawn ? Math.min(1, fade + dt * 2) : Math.max(0, fade - dt / 2);   /* resting: what's still in the air melts away in 2 s */
            sx.setTransform(D, 0, 0, D, 0, 0); sx.globalAlpha = 1; sx.clearRect(0, 0, W, H);
            if (now - finger.t > 120) finger.vx = finger.vy = 0;
            flakes = flakes.filter(f => {
                f.a += dt * f.f; f.r += dt * f.q;
                const dx = f.x - finger.x, dy = f.y - finger.y, d2 = dx * dx + dy * dy;   /* a moving finger stirs the air */
                if (d2 < 6400) { const k = (1 - d2 / 6400) * dt * 5; f.px += finger.vx * k; f.py += finger.vy * k; }
                f.px *= 1 - 2.2 * dt; f.py *= 1 - 2.2 * dt;
                f.x += (wind * (.5 + f.L * .5) + Math.cos(f.a) * f.w * f.f + f.px) * dt; f.y += (f.v + Math.sin(f.a * 1.7) * f.w * .5 + f.py) * dt;
                if (f.x < -40) f.x += W + 80; else if (f.x > W + 40) f.x -= W + 80;
                if (f.y > H - at(f.x) + 2) { const i = clamp(Math.round(f.x / STEP), 0, n - 1); if (hgt[i] < cap[i]) drop(f.x, f.s * [1, 1.5, 1.2][f.L]); return false; }
                sx.globalAlpha = f.o * fade;
                if (f.c) { sx.save(); sx.translate(f.x, f.y); sx.rotate(f.r); sx.scale(1, .55 + .45 * Math.abs(Math.cos(f.a * .8))); sx.drawImage(f.pic, -f.s / 2, -f.s / 2, f.s, f.s); sx.restore(); } else sx.drawImage(f.pic, f.x - f.s / 2, f.y - f.s / 2, f.s, f.s);
                return true;
            });
            if (!fade) flakes = [];
            splats = splats.filter(s => { s.t += dt; if (s.t > 2.6) return false; const a = s.t < 1.2 ? 1 : 1 - (s.t - 1.2) / 1.4; s.b.forEach(b => dot(s.x + b[0], s.y + b[1] + b[3] * Math.max(0, s.t - .5) * .9, b[2], a * .95)); return true; });
            powder = powder.filter(p => { p.t += dt; if (p.t > p.l) return false; p.vy += (p.gold ? 60 : 420) * dt; p.vx *= 1 - 1.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt; const a = 1 - p.t / p.l;
                if (p.gold) { sx.globalAlpha = a; sx.fillStyle = p.r > 1.7 ? '#fff3c4' : '#ffc24a'; sx.beginPath(); sx.arc(p.x, p.y, p.r * .75, 0, 7); sx.fill(); } else dot(p.x, p.y, p.r, a); return true; });
            if (ball) {
                const ox = ball.x; ball.x += (ball.tx - ball.x) * Math.min(1, dt * 24); const low = H - at(ball.x) * .5 - ball.r * .8;
                ball.y += (Math.min(low, ball.ty - (ball.ty < H - 50 ? ball.r : 0)) - ball.y) * Math.min(1, dt * 24); ball.rot += (ball.x - ox) / ball.r;
                if (ball.y > H - 45) { const m = Math.ceil(Math.abs(ball.x - ox) / 8) || 1; for (let i = 1; i <= m; i++) scoop(ox + (ball.x - ox) * i / m, ball.r * .9 + 5); }
                paintBall(ball);
            }
            thrown = thrown.filter(b => {
                b.vy += G * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vx / b.r * dt * .5;
                for (const s of santas) { if (s.hit) continue; const r = s.el.getBoundingClientRect(); if (b.x > r.left + r.width * .12 && b.x < r.right - r.width * .12 && b.y > r.top + r.height * .1 && b.y < r.bottom) {
                    s.hit = true; puff(b.x, b.y, 34, 220); const mid = r.left + r.width / 2; if (s.ride && (sure || (lucky && navigator.onLine)) && !egg && mid > 40 && mid < W - 40 && eggPics() && topple(s)) return false; if (s.ride && !lucky && !sure) tellHit(); if (!still) s.c.animate([0, -9, 7, -4, 0].map(a => ({ transform: `${s.back ? 'scaleX(-1) ' : ''}rotate(${a}deg)` })), { duration: 620, easing: 'ease-out' }); return false; } }
                if (b.x < b.r || b.x > W - b.r || b.y < b.r) { splat(clamp(b.x, 4, W - 4), Math.max(4, b.y), b.r); return false; }
                if (b.y > H - at(b.x) - b.r * .4) { puff(b.x, H - at(b.x) - 4, 18, 150, b.vx * .15, -90); drop(b.x, b.vol * .85, clamp(b.r * .9, 5, 16)); return false; }
                paintBall(b); return true;
            });
            sx.globalAlpha = 1; santas.forEach(s => santaFrame(s, dt)); if (egg) eggFrame(dt); if (gifts.length) giftRain(dt);
            if (bumpy) slump();
            if (dirty) drawPile();
            if (waiting() && now - lastSanta > SANTA_GAP && !santas.length && !egg && santa()) lastSanta = now;
            if (!spawn && !flakes.length && !play && !santas.length && !egg && !bumpy) { run = false; arm(); return; }   /* everything has come to rest */
        }
        if (play) requestAnimationFrame(step); else setTimeout(() => requestAnimationFrame(step), 20);   /* ~30 pictures a second; full speed only while you play */
    };
    const go = () => { if (run || !W || !allowed()) return; run = true; last = performance.now(); requestAnimationFrame(step); };

    /* ---- woken only by changes (screen, sheet, calm, theme, app back in front): no timers of its own ---- */
    let was = false;
    function sync() {
        const ok = allowed(); if (box.hidden === ok) box.hidden = !ok;
        if (!ok) { was = false; clearTimeout(timer); timer = 0; santas.forEach(s => { s.an.onfinish = null; s.an.cancel(); s.el.remove(); }); santas = []; eggEnd(); ball = null; thrown = []; powder = []; splats = []; return; }
        if (!was) { was = true; size(); touched = performance.now(); lastSanta = Math.min(lastSanta, touched - SANTA_GAP + 3000); }   /* back on a screen with snow: he comes in ~3 s */
        need('bike'); if (!lite() && !still) need('sleigh');
        if (still || !awake() || (lite() && performance.now() > liteTill)) { if (!run && !timer) arm(); return; }
        go();
    }
    const mo = new MutationObserver(sync);
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
    mo.observe(body, { attributes: true, attributeFilter: ['class', 'data-route'] });
    mo.observe(bar, { attributes: true, attributeFilter: ['hidden'] });
    if (sheet) mo.observe(sheet, { attributes: true, attributeFilter: ['open'] });
    new MutationObserver(() => { if (W) { flakePics(); flakes = []; drawPile(); } }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    addEventListener('resize', () => { if (!box.hidden) size(); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) liteTill = performance.now() + 8000; sync(); });
    /* start once the intro has gone */
    const boot = document.getElementById('boot');
    const start = () => { const t = performance.now(); liteTill = t + 8000; lastSanta = t - SANTA_GAP + 3500; sync(); };
    if (!boot || boot.dataset.out) start();
    else { const bo = new MutationObserver(() => { if (boot.dataset.out) { bo.disconnect(); start(); } }); bo.observe(boot, { attributes: true }); }
})();
