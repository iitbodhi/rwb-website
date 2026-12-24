/* RWB New Year 2027 (Dec 25 2026, Bodhi): follows js/xmas.js. app/index.html loads it from 28 Dec 2026 until 3 Jan 2027 (midnight, India time), then it's off by itself.
   28-31 Dec: an odometer countdown card on top of Home and a rider with a 2027 flag crossing the bottom (tap him: wheelie + confetti).
   Midnight (1 Jan 00:00 IST): with the app open, a full-screen 10-9-8… and fireworks over Howrah Bridge; anyone who missed it gets
   their own 5-4-3-2-1 and fireworks the first time they're on Home in 2027. It stays until they tap Ride into 2027 (or Back); leaving the app before that = it plays again next time.
   1-3 Jan: the card says Happy New Year 2027 (tap = the show again). The midnight notification comes from the database (supabase/127-new-year.sql), not from here.
   Pictures: tools/xmas/newyear3d.py (Blender) → app/img/ny-*.webp, on GitHub Pages: no Supabase.
   Battery rules kept: nothing runs while hidden; the rider only passes while the app is being used (not html.calm); the drums stop rolling (they just change) when calm,
   scrolling, on html.lite and with reduced motion; the show's fireworks rest after 25 s untouched (any tap wakes them). Preview another moment: localStorage['rwb-ny-test'] = milliseconds to add to the clock. */
(() => {
    const T0 = Date.UTC(2026, 11, 31, 18, 30), END = Date.UTC(2027, 0, 3, 18, 30), SEEN = 'rwb-ny-2027';
    let shift = 0; try { shift = Number(localStorage.getItem('rwb-ny-test')) || 0; } catch { /* ignore */ }
    const now = () => Date.now() + shift;
    const root = document.documentElement, body = document.body, app = document.getElementById('app'), bar = document.getElementById('tabbar'), sheet = document.getElementById('sheet');
    if (!app || !bar || document.getElementById('ny-fx')) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches, lite = () => root.classList.contains('lite');
    const OFF = ['track', 'chat', 'gate', 'admin'], GAP = 24000;
    const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), pick = a => a[Math.random() * a.length | 0];
    const allowed = () => !document.hidden && !bar.hidden && !body.classList.contains('blocked') && !!body.dataset.route && !OFF.includes(body.dataset.route);
    const busy = () => !!document.querySelector('dialog[open]') || root.classList.contains('gd-locked');
    const calm = () => root.classList.contains('calm');

    const css = document.createElement('style');
    css.textContent = `
.ny-card{position:relative;display:block;width:100%;box-sizing:border-box;margin:12px 0 14px;padding:14px 14px 13px;border:0;border-radius:22px;overflow:hidden;isolation:isolate;text-align:left;color:#fff;font:inherit;
  background:linear-gradient(180deg,#0b0b22,#24123a 58%,#4a2230);box-shadow:inset 0 1px 0 rgba(255,255,255,.14),inset 0 0 0 1px rgba(255,190,110,.2),0 16px 30px -18px rgba(60,20,60,.8);-webkit-tap-highlight-color:transparent}
.ny-card::before{content:"";position:absolute;inset:0;z-index:-2;background:url(img/ny-night.webp) 50% 71%/118% auto no-repeat}
.ny-card::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(11,11,34,.1),rgba(11,11,34,.1) 38%,rgba(11,9,26,.72) 74%)}
.ny-top{display:flex;align-items:center;justify-content:space-between;height:52px}
.ny-top b{font:800 1.5rem/.95 var(--display);text-transform:uppercase;letter-spacing:.02em;text-shadow:0 2px 10px rgba(0,0,0,.6)}
.ny-top img{height:56px;width:auto;margin-right:-6px;filter:drop-shadow(0 4px 12px rgba(255,150,40,.45))}
.ny-drums{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:40px}
.ny-u{text-align:center}
.ny-w{display:flex;justify-content:center;gap:3px;padding:5px;border-radius:13px;background:linear-gradient(180deg,#0b0a09,#171412 55%,#0b0a09);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1),inset 0 6px 12px -6px rgba(0,0,0,.9),0 8px 18px -10px rgba(0,0,0,.9)}
.ny-d{position:relative;flex:1;max-width:34px;height:42px;overflow:hidden;border-radius:7px;font:800 2.15rem/42px var(--display);font-variant-numeric:tabular-nums;text-align:center;color:#fff;background:linear-gradient(180deg,#14110f,#38302a 50%,#14110f)}
.ny-u:last-child .ny-d{background:linear-gradient(180deg,#5a240c,#e8662e 50%,#5a240c)}
.ny-d::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.62),transparent 32%,rgba(255,255,255,.07) 50%,transparent 68%,rgba(0,0,0,.62))}
.ny-d i{display:block;height:42px;font-style:normal}
.ny-u small{display:block;margin-top:5px;font:600 .66rem/1 var(--body);letter-spacing:.08em;text-transform:uppercase;color:#ffe2c4;text-shadow:0 1px 4px #000}
.ny-card.on{height:196px;cursor:pointer;text-align:center}
.ny-card.on:active{transform:scale(.985)}
.ny-card.on canvas{position:absolute;inset:0;width:100%;height:100%;z-index:-1}
.ny-card.on img{display:block;height:98px;width:auto;margin:-2px auto 0;filter:drop-shadow(0 6px 16px rgba(255,150,40,.5))}
.ny-card.on b{position:absolute;left:0;right:0;bottom:16px;font:800 1.7rem/1 var(--display);letter-spacing:.05em;text-transform:uppercase;text-shadow:0 2px 12px #000}
#ny-fx{position:fixed;left:0;right:0;top:0;z-index:8;overflow:hidden;pointer-events:none;contain:strict}
#ny-fx[hidden]{display:none}
#ny-fx>canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
#ny-fx .ny-r{position:absolute;left:0;top:0}
#ny-fx .ny-r canvas{display:block;width:100%;height:100%;transform-origin:43% 93%}
#ny-fx .ny-r button{position:absolute;left:34%;right:2%;top:28%;bottom:0;padding:0;border:0;background:none;pointer-events:auto;-webkit-tap-highlight-color:transparent}
.ny-hat{position:absolute;left:-13px;top:-27px;width:34px;height:auto;transform:rotate(-20deg);pointer-events:none;filter:drop-shadow(0 2px 2px rgba(30,10,60,.35))}
dialog.ny-show{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;border-radius:0;overflow:hidden;color:#fff;touch-action:manipulation;user-select:none;-webkit-user-select:none;
  background:linear-gradient(180deg,#04051a,#120c30 40%,#341a3c 62%,#33241f 85%);animation:nyIn .5s ease both;box-shadow:none;transform:none}
dialog.ny-show::backdrop{background:#04051a}
dialog.ny-show.out{opacity:0;transition:opacity .45s ease}
@keyframes nyIn{from{opacity:0}to{opacity:1}}
.ny-show>canvas{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none}
.ny-show .ny-scene{position:absolute;left:0;bottom:0;width:100%;object-fit:cover;object-position:50% 100%;pointer-events:none}
.ny-show .ny-glow{mix-blend-mode:screen}
.ny-num{position:absolute;left:50%;top:30%;width:170px;height:210px;margin:-105px 0 0 -85px;overflow:hidden;border-radius:30px;font:800 190px/210px var(--display);text-align:center;font-variant-numeric:tabular-nums;letter-spacing:-.03em;
  background:linear-gradient(180deg,#3d1606,#ee6a2c 50%,#3d1606);box-shadow:0 0 0 7px #14110f,0 0 0 9px rgba(255,255,255,.16),0 0 90px rgba(255,120,40,.55)}
.ny-num::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.6),transparent 30%,rgba(255,255,255,.12) 50%,transparent 70%,rgba(0,0,0,.6))}
.ny-num i{display:block;height:210px;font-style:normal}
.ny-say{position:absolute;left:0;right:0;top:max(9%,calc(28px + env(safe-area-inset-top)));text-align:center;opacity:0;pointer-events:none}
.ny-say .g{position:relative;display:block;width:min(92vw,470px);margin:0 auto}
.ny-say .g img{display:block;width:100%;filter:drop-shadow(0 12px 30px rgba(255,140,30,.45))}
.ny-say .g i{position:absolute;inset:0;-webkit-mask:url(img/ny-gold.webp) center/100% 100% no-repeat;mask:url(img/ny-gold.webp) center/100% 100% no-repeat;overflow:hidden}
.ny-say .g i::after{content:"";position:absolute;top:-10%;bottom:-10%;left:0;width:34%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.95),transparent);transform:translateX(-140%) skewX(-16deg);animation:nySweep 3.6s ease-in-out 1s 6 both}
@keyframes nySweep{0%{transform:translateX(-140%) skewX(-16deg)}45%,100%{transform:translateX(420%) skewX(-16deg)}}
.ny-say h2{margin:2px 0 0;font:800 clamp(2.5rem,12.4vw,4rem)/.95 var(--display);text-transform:uppercase;letter-spacing:.01em;color:#fff;text-shadow:0 3px 22px rgba(0,0,0,.75),0 0 40px rgba(255,150,70,.45)}
.ny-say p{margin:9px 0 0;font:600 1rem/1.3 var(--body);letter-spacing:.16em;text-transform:uppercase;color:#ffd9b0;text-shadow:0 2px 10px #000}
.ny-go{position:absolute;left:50%;bottom:calc(22px + max(env(safe-area-inset-bottom),var(--safe-area-inset-bottom,0px)));transform:translateX(-50%);padding:14px 30px;border:0;border-radius:99px;white-space:nowrap;color:#fff;font:700 1.02rem/1 var(--body);background:linear-gradient(180deg,#ffa766,#f0712f 52%,#cf5119);box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 12px 30px -8px rgba(0,0,0,.8);opacity:0;pointer-events:none;transition:opacity .5s}
.ny-show.said .ny-go{opacity:1;pointer-events:auto}
@media (max-height:640px){.ny-say .g{width:min(60vw,300px)}.ny-say h2{font-size:2.2rem}}
@media (prefers-reduced-motion:reduce){dialog.ny-show,.ny-say .g i::after{animation:none}}`;
    document.head.append(css);
    const IMG = {}; ['gold', 'night'].forEach(k => { IMG[k] = new Image(); IMG[k].src = `img/ny-${k}.webp`; });
    const hat = new Image(); hat.className = 'ny-hat'; hat.alt = ''; hat.src = 'img/ny-hat.webp'; document.getElementById('pookie-fab')?.append(hat);

    /* =================== fireworks (used by the show and, small, by the card) =================== */
    const HUES = [[14, 34], [42, 48], [190, 210], [285, 320], [345, 5], [130, 150], [48, 205], [300, 40]];
    function sky(cv, small) {
        const x = cv.getContext('2d'); let W = 0, H = 0, D = 1, P = [], R = [], F = [], t = 0;
        const S = {
            W: () => W, H: () => H, live: () => P.length + R.length, flashes: () => F,
            size(w, h) { W = w; H = h; D = Math.min(small ? 1.5 : 1.75, devicePixelRatio || 1); cv.width = W * D; cv.height = H * D; x.setTransform(D, 0, 0, D, 0, 0); x.lineCap = 'round'; },
            launch(tx, ty, kind, k = 1) { const from = small ? H * .8 : H * .66, sx = clamp(tx + rnd(-50, 50) * (small ? .3 : 1), 10, W - 10), T = small ? .7 : rnd(.85, 1.15); R.push({ x: sx, y: from, sx, sy: from, tx, ty, t: 0, T, kind, k, h: pick(HUES) }); },
            burst(X, Y, kind = pick(['peony', 'peony', 'willow', 'ring', 'double', 'crackle', 'palm']), k = 1, h = pick(HUES)) {
                const base = (small ? 34 : Math.min(W, 560) * .3) * k, cnt = Math.round((small ? 34 : lite() ? 60 : 120) * (kind === 'palm' ? .35 : kind === 'ring' ? .6 : 1)); if (P.length > (small ? 260 : lite() ? 520 : 1500)) return;
                const tilt = rnd(-.6, .6), sq = rnd(.3, .7);
                for (let i = 0; i < cnt; i++) {
                    let a = rnd(0, 6.283), r;
                    if (kind === 'ring') { a = i / cnt * 6.283; r = 1; } else { const z = rnd(-1, 1); r = Math.sqrt(1 - z * z) * rnd(.86, 1.06); }   /* a ball seen from the front, not a flat disc */
                    let vx = Math.cos(a) * r, vy = Math.sin(a) * r * (kind === 'ring' ? sq : 1); if (kind === 'ring') { const q = vx; vx = q * Math.cos(tilt) - vy * Math.sin(tilt); vy = q * Math.sin(tilt) + vy * Math.cos(tilt); }
                    const inner = kind === 'double' && i % 3 === 0, gold = kind === 'willow' || kind === 'palm', q = inner ? .5 : 1;
                    P.push({ x: X, y: Y, px: X, py: Y, vx: vx * base * 2.6 * q, vy: vy * base * 2.6 * q, t: 0, l: (gold ? rnd(2, 2.9) : rnd(1.15, 1.8)) * (small ? .75 : 1), h: gold ? rnd(36, 46) : inner ? h[1] : h[0] + rnd(-7, 7), s: gold ? 85 : 98, w: (small ? 1 : gold ? 1.5 : 2) * (kind === 'palm' ? 1.7 : 1), g: (gold ? 62 : 46) * (small ? .5 : 1), d: gold ? 1.9 : 2.5, c: kind === 'crackle' });
                }
                F.push({ x: X, y: Y, t: 0, h: kind === 'willow' ? 40 : h[0], r: base * 2.4 });
            },
            step(dt) {
                t += dt; x.globalCompositeOperation = 'destination-out'; x.fillStyle = `rgba(0,0,0,${1 - Math.pow(small ? .02 : .035, dt)})`; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'lighter';
                F = F.filter(f => { f.t += dt; if (f.t > .42) return false; const k = (1 - f.t / .42) ** 2, g = x.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r); g.addColorStop(0, `hsla(${f.h},100%,82%,${.2 * k})`); g.addColorStop(.25, `hsla(${f.h},100%,60%,${.06 * k})`); g.addColorStop(1, 'transparent'); x.fillStyle = g; x.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2); return true; });
                R = R.filter(r => {
                    r.t += dt; const q = Math.min(1, r.t / r.T), e = 1 - (1 - q) ** 2.2, X = r.sx + (r.tx - r.sx) * e + Math.sin(r.t * 22) * .9, Y = r.sy + (r.ty - r.sy) * e;
                    x.strokeStyle = `rgba(255,214,150,${.95 - q * .4})`; x.lineWidth = small ? 1.1 : 2.1; x.beginPath(); x.moveTo(r.x, r.y); x.lineTo(X, Y); x.stroke();
                    if (!small && Math.random() < .8) P.push({ x: X, y: Y, px: X, py: Y, vx: rnd(-12, 12), vy: rnd(10, 45), t: 0, l: rnd(.25, .6), h: 36, s: 100, w: 1, g: 50, d: 1 });
                    r.x = X; r.y = Y; if (q < 1) return true; S.burst(X, Y, r.kind, r.k, r.h); return false;
                });
                P = P.filter(p => {
                    p.t += dt; if (p.t > p.l) return false; const k = p.t / p.l, f = Math.exp(-p.d * dt); p.vx *= f; p.vy = p.vy * f + p.g * dt; p.px = p.x; p.py = p.y; p.x += p.vx * dt; p.y += p.vy * dt;
                    let a = k < .55 ? 1 : 1 - (k - .55) / .45; if (p.c && k > .45) a *= Math.random() < .45 ? 1.6 : .05; else if (k > .6) a *= .65 + .35 * Math.sin(t * 38 + p.vx);
                    const L = p.t < .12 ? 94 : p.c && k > .45 ? 92 : 64 - 10 * k; x.strokeStyle = `hsla(${p.h},${p.s}%,${L}%,${clamp(a, 0, 1)})`; x.lineWidth = p.w * (1 - .45 * k); x.beginPath(); x.moveTo(p.px, p.py); x.lineTo(p.x + .01, p.y + .01); x.stroke(); return true;
                });
                x.globalCompositeOperation = 'source-over';
            }
        };
        return S;
    }

    /* =================== the card on Home =================== */
    let card = null, mini = null, miniRun = false, miniNext = 0, tick = 0;
    const UN = [['d', 'Days', 864e5, 99], ['h', 'Hours', 36e5, 24], ['m', 'Min', 6e4, 60], ['s', 'Sec', 1e3, 60]];
    function makeCard() {
        const on = now() >= T0;
        if (card && card.classList.contains('on') === on) return card;
        card?.remove(); mini = null;
        if (on) {
            card = document.createElement('button'); card.type = 'button'; card.className = 'ny-card on'; card.setAttribute('aria-label', 'Happy New Year 2027. Play the fireworks');
            card.innerHTML = '<canvas aria-hidden="true"></canvas><img src="img/ny-gold.webp" alt=""><b>Happy New Year!</b>'; card.addEventListener('click', e => { e.stopPropagation(); show(false); });
            mini = sky(card.querySelector('canvas'), true);
        } else {
            card = document.createElement('section'); card.className = 'ny-card'; card.setAttribute('aria-label', 'New Year countdown');
            card.innerHTML = `<div class="ny-top"><b>Countdown<br>to</b><img src="img/ny-gold.webp" alt="2027"></div><div class="ny-drums" aria-hidden="true">${UN.map(([k, n]) => `<div class="ny-u"><div class="ny-w"><span class="ny-d" data-k="${k}0"><i>0</i></span><span class="ny-d" data-k="${k}1"><i>0</i></span></div><small>${n}</small></div>`).join('')}</div>`;
        }
        return card;
    }
    const roll = (el, v, quiet, ms = 420) => {   /* one drum: the old number goes down as the new one comes in from above */
        if (el.dataset.v === v) return; const old = el.dataset.v; el.dataset.v = v;
        if (quiet || old == null) { el.innerHTML = `<i>${v}</i>`; return; }
        el.innerHTML = `<i>${v}</i><i>${old}</i>`; const h = el.clientHeight;
        [...el.children].forEach(c => c.animate([{ transform: `translateY(${-h}px)` }, { transform: 'translateY(0)' }], { duration: ms, easing: 'cubic-bezier(.3,1.25,.5,1)', fill: 'backwards' }));
    };
    function drums() {
        const left = Math.max(0, Math.ceil((T0 - now()) / 1000) * 1000), q = still || calm() || lite() || root.classList.contains('scrolling') || document.hidden;
        UN.forEach(([k, , ms, mod]) => { const v = String(Math.floor(left / ms) % (k === 'd' ? 100 : mod)).padStart(2, '0'); [0, 1].forEach(i => roll(card.querySelector(`[data-k=${k}${i}]`), v[i], q)); });
    }
    function place() {   /* the app redraws Home as a whole; put the card back in the same frame */
        if (body.dataset.route !== 'home' || bar.hidden || now() >= END) { card?.remove(); return; }
        const head = app.querySelector('header.top'); if (!head) return;
        const c = makeCard(); const fresh = c.previousElementSibling !== head; if (fresh) head.after(c);
        if (c.classList.contains('on')) { const r = c.getBoundingClientRect(); if (r.width && mini.W() !== Math.round(r.width)) mini.size(Math.round(r.width), Math.round(r.height)); miniGo(); } else { drums(); if (fresh) clock(); }   /* Home is on screen: start the once-a-second clock */
    }
    function miniGo() {   /* little fireworks inside the card, only while it's on screen and the app is being used */
        if (miniRun || still || !mini) return; miniRun = true; let last = performance.now();
        const f = t => {
            const vis = card?.isConnected && mini && allowed() && !busy() && card.getBoundingClientRect().bottom > 60, spawn = vis && !calm();
            if (!vis || (!spawn && !mini.live())) { miniRun = false; return; }
            const dt = Math.min(.05, (t - last) / 1000); last = t;
            if (!root.classList.contains('scrolling')) { if (spawn && t > miniNext) { miniNext = t + rnd(650, 1500) * (lite() ? 2 : 1); mini.launch(rnd(.08, .92) * mini.W(), rnd(.12, .42) * mini.H(), undefined, rnd(.7, 1.15)); } mini.step(dt); }
            setTimeout(() => requestAnimationFrame(f), 18);
        };
        requestAnimationFrame(f);
    }

    /* =================== the rider with the 2027 flag, and confetti =================== */
    const fx = document.createElement('div'); fx.id = 'ny-fx'; fx.setAttribute('aria-hidden', 'true'); fx.hidden = true; const fc = document.createElement('canvas'); fx.append(fc); body.append(fx); const cx = fc.getContext('2d');
    let W = 0, H = 0, bits = [], sparks = [], rider = null, run = false, last = 0, lastRide = -1e9, sheetImg = null, rained = false;
    const CW = 414, CH = 328, INK = ['#f0712f', '#ffc24a', '#e23b2e', '#ffffff', '#3b82f6', '#22a663', '#8b5cf6'];
    function size() { const r = bar.getBoundingClientRect(), h = Math.round(r.top); if (!r.height || h < 200 || (W === innerWidth && H === h)) return; W = innerWidth; H = h; const d = Math.min(1.5, devicePixelRatio || 1); fx.style.height = H + 'px'; fc.width = W * d; fc.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0); }
    function confetti(x, y, k, up = 420, wide = 260) { for (let i = 0; i < k && bits.length < 160; i++) bits.push({ x, y, vx: rnd(-wide, wide), vy: rnd(-up, -up * .35), a: rnd(0, 6), b: rnd(0, 6), va: rnd(-7, 7), vb: rnd(5, 13), w: rnd(5, 9), h: rnd(8, 13), c: pick(INK), t: 0, s: Math.random() < .25 }); }
    function ride() {
        if (!sheetImg) { sheetImg = new Image(); sheetImg.src = 'img/ny-rider.webp'; } if (!sheetImg.complete || !sheetImg.naturalWidth) return false;
        const w = 176, h = w * CH / CW, el = document.createElement('div'), c = document.createElement('canvas'), b = document.createElement('button'), q = Math.min(1, w * Math.min(3, devicePixelRatio || 1) / CW), span = W + w + 20, ms = span / 78 * 1000;
        c.width = CW * q; c.height = CH * q; b.type = 'button'; b.tabIndex = -1; el.className = 'ny-r'; el.style.cssText = `width:${w}px;height:${h}px`; el.append(c, b); fx.append(el);
        const y = H - h + 1, an = el.animate([{ transform: `translate3d(${-w - 10}px,${y}px,0)` }, { transform: `translate3d(${W + 10}px,${y}px,0)` }], { duration: ms, fill: 'both' });
        const r = { el, c, x: c.getContext('2d'), an, ms, span, w, h, f: -1, d: 0 }; rider = r; an.onfinish = () => { el.remove(); if (rider === r) rider = null; };
        b.addEventListener('pointerdown', e => { e.preventDefault(); if (r.up) return; r.up = true; confetti(e.clientX, e.clientY - 20, lite() ? 24 : 55); go(); c.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-34deg)', offset: .3, easing: 'ease-in-out' }, { transform: 'rotate(-28deg)', offset: .62 }, { transform: 'rotate(2deg)', offset: .92 }, { transform: 'rotate(0)' }], { duration: 1500, easing: 'ease-out' }).onfinish = () => { r.up = false; }; });
        return true;
    }
    const awake = () => allowed() && !calm() && !busy();
    const go = () => { if (run || still || !W || !allowed()) return; run = true; last = performance.now(); requestAnimationFrame(step); };
    function step(t) {
        if (!run) return; if (!allowed()) { run = false; return; }
        const dt = Math.min(.05, (t - last) / 1000); last = t; cx.clearRect(0, 0, W, H);
        if (awake() && !rider && t - lastRide > GAP && ride()) lastRide = lite() ? 1e12 : t;
        if (rider) {
            const p = rider.an.currentTime || 0, f = Math.floor(p / 40) % 16; if (f !== rider.f) { rider.f = f; rider.x.clearRect(0, 0, rider.c.width, rider.c.height); rider.x.drawImage(sheetImg, f % 4 * CW, (f >> 2) * CH, CW, CH, 0, 0, rider.c.width, rider.c.height); }
            rider.d += dt; if (rider.d > .04) { rider.d = 0; const X = -rider.w - 10 + p / rider.ms * rider.span + rider.w * .37; for (let i = 0; i < 2; i++) sparks.push({ x: X, y: H - 22, vx: rnd(-90, -30), vy: rnd(-46, 8), t: 0, l: rnd(.35, .9), r: rnd(.8, 2) }); }
        }
        sparks = sparks.filter(s => { s.t += dt; if (s.t > s.l) return false; s.vy += 60 * dt; s.x += s.vx * dt; s.y = Math.min(H - 1, s.y + s.vy * dt); cx.globalAlpha = 1 - s.t / s.l; cx.fillStyle = s.r > 1.5 ? '#ffd66b' : '#ff9a3c'; cx.beginPath(); cx.arc(s.x, s.y, s.r, 0, 7); cx.fill(); return true; });
        bits = bits.filter(b => {   /* paper, turning over as it falls */
            b.t += dt; b.vx *= 1 - 1.5 * dt; b.vy += (b.vy < 95 ? 520 : -160) * dt; b.a += b.va * dt; b.b += b.vb * dt; b.x += (b.vx + Math.sin(b.b * .5) * 26) * dt; b.y += b.vy * dt; if (b.y > H + 14 || b.t > 9) return false;
            const k = Math.cos(b.b); cx.save(); cx.globalAlpha = b.t > 8 ? 9 - b.t : 1; cx.translate(b.x, b.y); cx.rotate(b.a); cx.scale(1, Math.abs(k) * .95 + .05); cx.fillStyle = b.c; if (b.s) { cx.beginPath(); cx.arc(0, 0, b.w * .55, 0, 7); cx.fill(); } else cx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); cx.fillStyle = k > 0 ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.2)'; if (!b.s) cx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); cx.restore(); return true; });
        cx.globalAlpha = 1;
        if (!rider && !bits.length && !sparks.length) { run = false; const wait = GAP - (t - lastRide); clearTimeout(step.w); if (wait < 6e4) step.w = setTimeout(() => { if (awake()) go(); }, Math.max(400, wait)); return; }   /* nothing on screen: no drawing until the next pass */
        if (bits.length) requestAnimationFrame(step); else setTimeout(() => requestAnimationFrame(step), 18);
    }

    /* =================== the midnight show =================== */
    let S = null;
    const seen = () => { try { return localStorage.getItem(SEEN) === '1'; } catch { return false; } };
    function show(count) {   /* true = the real last 10 seconds, 'late' = missed it: a short one of their own, false = straight to the fireworks (the card) */
        if (S) return; const goal = count === 'late' ? now() + 5400 : T0, done = () => { if (S?.boom || !S) try { localStorage.setItem(SEEN, '1'); } catch { /* ignore */ } }; const dlg = document.createElement('dialog'); dlg.className = 'cfm ny-show'; dlg.setAttribute('aria-label', 'Happy New Year 2027');   /* .cfm: the phone's Back button closes it, like the app's own cards */
        const who = body.dataset.route === 'home' ? (app.querySelector('header.top h1')?.textContent || '').replace(/^Hi,\s*/i, '').trim().slice(0, 20) : '';
        dlg.innerHTML = `<canvas class="ny-stars"></canvas><canvas class="ny-sky"></canvas><img class="ny-scene" src="img/ny-night.webp" alt=""><canvas class="ny-glow"></canvas>${count ? '<div class="ny-num" aria-live="assertive"></div>' : ''}<div class="ny-say"><span class="g"><img src="img/ny-gold.webp" alt="2027"><i></i></span><h2>Happy<br>New Year!</h2><p></p></div><button type="button" class="ny-go">Ride into 2027</button>`;
        dlg.querySelector('.ny-say p').textContent = who && who !== 'Demo' ? `Ride safe, ${who}` : 'Ride safe, Warriors'; body.append(dlg); dlg.showModal();
        const $ = q => dlg.querySelector(q), F = sky($('.ny-sky')), img = $('.ny-scene'), g = $('.ny-glow'), gx = g.getContext('2d'); let w, h, sh, wy, wh;
        const fit = () => { w = innerWidth; h = dlg.clientHeight; F.size(w, h); sh = Math.min(w * 840 / 900, h * .5); img.style.height = sh + 'px'; const full = w * 840 / 900, top = h - full; wy = top + full * .636; wh = full * .187; g.width = Math.ceil(w / 4); g.height = Math.ceil(h / 4);
            const s = $('.ny-stars'), x = s.getContext('2d'); s.width = w; s.height = h; for (let i = 0; i < w * h / 2600; i++) { x.globalAlpha = rnd(.2, .95); x.fillStyle = '#fff'; x.beginPath(); x.arc(rnd(0, w), rnd(0, h * .62), rnd(.3, 1.15), 0, 7); x.fill(); } };
        fit(); addEventListener('resize', fit);
        S = { dlg, t: 0, next: 0, boom: false, alive: performance.now(), n: null };
        const end = () => { if (!S || S.dlg !== dlg) return; done(); S = null; removeEventListener('resize', fit); dlg.classList.add('out'); setTimeout(() => { if (dlg.open) dlg.close(); dlg.remove(); place(); sync(); }, still ? 0 : 430); };
        dlg.addEventListener('close', () => { if (S?.dlg === dlg) { S.boom = true; done(); S = null; removeEventListener('resize', fit); dlg.remove(); place(); sync(); } }); S.end = end;
        $('.ny-go').addEventListener('click', e => { e.stopPropagation(); end(); });
        dlg.addEventListener('pointerdown', e => { if (S) { S.alive = performance.now(); if (S.rest) { S.rest = false; last = S.alive; requestAnimationFrame(f); } } if (e.target.closest('button') || !S?.boom || still) return; F.launch(e.clientX, Math.min(e.clientY, h * .6), undefined, rnd(.9, 1.3)); });   /* tap the sky: a firework goes there */
        const say = () => { dlg.classList.add('said'); const b = $('.ny-say'); b.style.opacity = 1; if (still) return;
            $('.ny-say .g').animate([{ transform: 'scale(.2) translateY(180px) rotate(-6deg)', opacity: 0, filter: 'brightness(4)' }, { transform: 'scale(1.09)', opacity: 1, filter: 'brightness(1.5)', offset: .62 }, { transform: 'scale(1)', opacity: 1, filter: 'brightness(1)' }], { duration: 1150, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
            [['h2', 520], ['p', 900]].forEach(([q, d]) => $('.ny-say ' + q).animate([{ transform: 'translateY(26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 700, delay: d, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' })); };
        const boom = () => { S.boom = true; S.t = 0; S.next = .35; const n = $('.ny-num'); if (n) n.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(1.9)', opacity: 0 }], { duration: 380, easing: 'ease-in', fill: 'forwards' }); say(); if (!still) [[.5, .26, 1.5, 'willow'], [.2, .36, 1.05, 'peony'], [.8, .34, 1.05, 'double']].forEach(([a, b, k, kind]) => F.burst(w * a, h * b, kind, k)); };
        if (!count) boom();
        let last = performance.now();
        const f = t => {
            if (!S || S.dlg !== dlg) return; const dt = Math.min(.04, (t - last) / 1000); last = t;
            if (!document.hidden) {
                if (!S.boom) { const left = Math.ceil((goal - now()) / 1000); if (left <= 0) boom(); else if (left !== S.n) { S.n = left; const n = $('.ny-num'); roll(n, String(left), still, 460); if (!still) n.animate([{ boxShadow: '0 0 0 7px #14110f,0 0 0 9px rgba(255,255,255,.5),0 0 150px rgba(255,150,60,1)' }, { boxShadow: '0 0 0 7px #14110f,0 0 0 9px rgba(255,255,255,.16),0 0 90px rgba(255,120,40,.55)' }], { duration: 900 }); } } else {
                    S.t += dt; if (!still && t - S.alive < 25000 && S.t > S.next) {   /* a big opening, waves, then a slow evening */
                        const busyT = S.t < 9, k = lite() ? 1.8 : 1; S.next = S.t + (busyT ? rnd(.16, .5) : rnd(.8, 1.9)) * k; const n = busyT && Math.random() < .3 ? 3 : 1;
                        for (let i = 0; i < n; i++) F.launch(w * rnd(.08, .92), h * rnd(.07, .47), undefined, rnd(.65, 1.25)); }
                    if (t - S.alive > 29500 && !F.live()) { S.rest = true; return; }   /* left alone: the picture and the button stay, nothing is drawn */
                }
                if (!still) {
                    F.step(dt); gx.globalCompositeOperation = 'source-over'; gx.clearRect(0, 0, g.width, g.height); const q = 1 / 4;   /* the river mirrors the sky; the riders catch the flashes */
                    gx.save(); gx.globalAlpha = .55; gx.translate(0, (wy + wh) * q); gx.scale(1, -1); gx.drawImage($('.ny-sky'), 0, 0, $('.ny-sky').width, $('.ny-sky').height * .55, 0, 0, g.width, wh * q); gx.restore();
                    F.flashes().forEach(b => { const a = (1 - b.t / .42) ** 2 * .2, gr = gx.createRadialGradient(b.x * q, wy * q, 0, b.x * q, wy * q, w * .7 * q); gr.addColorStop(0, `hsla(${b.h},100%,62%,${a})`); gr.addColorStop(1, 'transparent'); gx.fillStyle = gr; gx.fillRect(0, 0, g.width, g.height); });
                }
            }
            requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
    }

    /* =================== what's due now: woken by screen changes, and once a second only while the countdown is on screen =================== */
    function sync() {
        const t = now(), ok = allowed(); if (t >= END) { card?.remove(); fx.hidden = true; return; }
        fx.hidden = !ok; if (!ok) { if (rider) { rider.an.onfinish = null; rider.an.cancel(); rider.el.remove(); rider = null; } bits = []; sparks = []; }
        if (ok) { size(); if (awake()) { if (t >= T0 && !rained && !still) { rained = true; for (let i = 0; i < (lite() ? 24 : 60); i++) { confetti(rnd(0, W), -20, 1, 10, 40); bits[bits.length - 1].y -= rnd(0, 420); } } go(); } }
        clock();
    }
    function clock() {
        clearTimeout(tick); if (document.hidden) return; const t = now(), left = T0 - t;
        if (!S && allowed() && !busy() && started) { if (left <= 0 && t < END && !seen() && body.dataset.route === 'home') show('late'); else if (left > 0 && left <= 10400) show(true); }
        if (card?.isConnected) { if (left <= 0 !== card.classList.contains('on')) place(); else if (left > 0) drums(); }
        const need = left > 0 && (card?.isConnected || left < 12000); if (need) tick = setTimeout(clock, (left % 1000 || 1000) + 5); else if (left > 0) tick = setTimeout(clock, Math.min(left - 10400, 36e5)); else if (!seen()) tick = setTimeout(clock, 2000);
    }
    let started = false;
    new MutationObserver(() => { place(); }).observe(app, { childList: true });
    const mo = new MutationObserver(() => { place(); sync(); });
    mo.observe(body, { attributes: true, attributeFilter: ['class', 'data-route'] }); mo.observe(bar, { attributes: true, attributeFilter: ['hidden'] });
    let wasCalm = calm(); new MutationObserver(() => { if (calm() !== wasCalm) { wasCalm = calm(); if (!wasCalm) { sync(); if (card?.classList.contains('on')) miniGo(); } } }).observe(root, { attributes: true, attributeFilter: ['class'] });
    if (sheet) new MutationObserver(sync).observe(sheet, { attributes: true, attributeFilter: ['open'] });
    addEventListener('resize', () => { if (!fx.hidden) size(); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { place(); sync(); } });
    place();
    const boot = document.getElementById('boot'), start = () => { started = true; lastRide = performance.now() - GAP + 4500; place(); sync(); };   /* once the intro has gone */
    if (!boot || boot.classList.contains('out')) start();
    else { const bo = new MutationObserver(() => { if (boot.classList.contains('out')) { bo.disconnect(); setTimeout(start, 500); } }); bo.observe(boot, { attributes: true, attributeFilter: ['class'] }); }
})();
