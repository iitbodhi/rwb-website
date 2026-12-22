/* RWB website 3D. One canvas (#stage). Built with: npx esbuild tools/site3d/stage.js --bundle --minify --format=esm --outfile=js/stage.js
   Home (body[data-page=home]): the scroll drives a list of KEYS (camera over the contour map, helmet pose, dots, route).
   Other pages: <canvas id="stage" data-object="terrain|helmet|phone|disc|badge|open"> in the page head; it turns with the scroll and with a finger.
   Draws only while something moves; a few seconds after the last touch or scroll it stands still (battery). */
import * as T from 'three';
import { studio, loadHelmet, loadMark } from './helmet.js';

const canvas = document.getElementById('stage'); if (canvas) start().catch(e => { console.error(e); document.documentElement.classList.add('no-3d'); });

async function start() {
    const home = document.body.dataset.page === 'home', kind = canvas.dataset.object || 'home', calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lite = (navigator.deviceMemory && navigator.deviceMemory <= 4) || navigator.hardwareConcurrency <= 4;
    const R = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    R.toneMapping = T.NeutralToneMapping; R.autoClear = false; let cap = lite ? 1.5 : 2;
    document.documentElement.classList.add('has-3d');
    const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, f) => a + (b - a) * f, ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
    const ORANGE = new T.Color(0xff5200);

    /* ---------- the land: one height map used by the lines, the dots and the route ---------- */
    const SIZE = 30, G = 200, hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * f * (f * (f * 6 - 15) + 10), v = g * g * g * (g * (g * 6 - 15) + 10); return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v); };
    const fbm = (x, y, o) => { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * vn(x, y); x = x * 2.03 + 11.3; y = y * 2.03 + 7.7; a *= .5; } return s; };
    const TOP = [1.4, -8.2];
    const H = (x, z) => { const d = Math.hypot(x - TOP[0], (z - TOP[1]) * .85), wx = x + 1.6 * (fbm(x * .3 + 5, z * .3, 2) - .4), wz = z + 1.6 * (fbm(x * .3, z * .3 + 9, 2) - .4);
        const ridge = 1 - Math.abs(2 * fbm(wx * .26 + 3, wz * .26 + 8, 4) - 1), far = ss(5, -9, z);
        return .30 + 1.05 * fbm(wx * .34, wz * .34 + 20, 5) + (1.0 + 2.0 * far) * Math.pow(ridge, 3.2) * mix(.35, 1, far) + 3.6 * Math.exp(-d * d / 7) + 1.0 * Math.exp(-(x * x + z * z) / 3.4) + 1.5 * Math.exp(-((x + 7) ** 2 + (z + 7) ** 2) / 9) + 1.2 * Math.exp(-((x - 8) ** 2 + (z + 5) ** 2) / 8); };
    const hs = new Float32Array((G + 1) * (G + 1)); for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) hs[j * (G + 1) + i] = H((i / G - .5) * SIZE, (j / G - .5) * SIZE);
    const height = (x, z) => { const u = clamp((x / SIZE + .5) * G, 0, G - .001), v = clamp((z / SIZE + .5) * G, 0, G - .001), i = u | 0, j = v | 0, f = u - i, g = v - j, w = G + 1; return mix(mix(hs[j * w + i], hs[j * w + i + 1], f), mix(hs[(j + 1) * w + i], hs[(j + 1) * w + i + 1], f), g); };

    const world = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, .1, 80);
    const U = { uAmp: { value: 0 }, uFill: { value: 0 }, uInk: { value: 1 }, uPx: { value: 1 }, uFar: { value: 26 }, uCut: { value: 0 } };
    let dots, route, curve, N = 605;
    const needLand = true;
    if (needLand) {
        const g = new T.PlaneGeometry(SIZE, SIZE, G, G); g.rotateX(-Math.PI / 2); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g.setAttribute('h', new T.BufferAttribute(hs, 1)); const sl = new Float32Array(hs.length * 2), at = (i, j) => hs[clamp(j, 0, G) * (G + 1) + clamp(i, 0, G)], st = SIZE / G * 4; for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { const k = (j * (G + 1) + i) * 2; sl[k] = (at(i + 2, j) - at(i - 2, j)) / st; sl[k + 1] = (at(i, j + 2) - at(i, j - 2)) / st; } g.setAttribute('s', new T.BufferAttribute(sl, 2));
        const m = new T.ShaderMaterial({ transparent: true, uniforms: U, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
            vertexShader: 'attribute float h;attribute vec2 s;uniform float uAmp;varying float vH;varying vec2 vS;varying vec3 vW;void main(){vH=h;vS=s;vec3 p=vec3(position.x,h*uAmp,position.z);vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
            fragmentShader: `varying float vH;varying vec2 vS;varying vec3 vW;uniform float uAmp,uFill,uInk,uPx,uFar,uCut;
float ln(float f,float w){float d=abs(fract(f-.5)-.5)/max(fwidth(f),1e-5);return 1.-smoothstep(w-.6,w+.6,d);}
void main(){float f=vH*9.;float dn=fwidth(f);float mi=ln(f,.55*uPx)*(1.-smoothstep(.35,.8,dn));float ma=ln(f/5.,.95*uPx)*(1.-smoothstep(1.6,3.6,dn));
 float d=distance(cameraPosition,vW),r=max(abs(vW.x),abs(vW.z));float fade=(1.-smoothstep(uFar*.55,uFar,d))*(1.-smoothstep(${(SIZE * .40).toFixed(1)},${(SIZE * .495).toFixed(1)},r));
 vec3 n=normalize(vec3(-vS.x*uAmp,1.,-vS.y*uAmp));float sh=uAmp*(.5-.5*dot(n,normalize(vec3(-.55,.62,.5))));
 vec3 c=vec3(1.-sh*.20*fade);float a=max(mi*.34,ma*.86)*fade*uInk;c=mix(c,mix(vec3(.62),vec3(.03),ma),clamp(a*1.3,0.,1.)*step(.001,a));
 float b=a*mix(.75,1.,ma)*(1.-uFill),t=uFill+b;gl_FragColor=vec4((c*uFill+vec3(.03)*b)/max(t,1e-4),t);}` });
        world.add(new T.Mesh(g, m));
        /* the climb: Mandarmani to Gurudongmar */
        const P = [[-4.6, 9.6], [-2.6, 7.4], [-3.4, 5.2], [-.6, 3.6], [2.4, 3.3], [3.2, 1.0], [.6, -.6], [-2.4, -1.4], [-3.0, -3.6], [-.4, -4.4], [2.8, -4.2], [3.6, -6.0], [2.4, -7.2], [1.4, -8.2]];
        curve = new T.CatmullRomCurve3(P.map(([x, z]) => new T.Vector3(x, 0, z)), false, 'centripetal');
        const M = 420, K = 6, pos = [], nor = [], along = [], idx = [], pts = curve.getSpacedPoints(M);
        for (let i = 0; i <= M; i++) { const p = pts[i], q = pts[Math.min(M, i + 1)], o = pts[Math.max(0, i - 1)], dx = q.x - o.x, dz = q.z - o.z, l = Math.hypot(dx, dz); let y = 0; for (const e of [-.12, 0, .12]) y = Math.max(y, height(p.x + dz / l * e, p.z - dx / l * e));
            for (let k = 0; k < K; k++) { const t = k / K * 6.2832; pos.push(p.x, y, p.z); nor.push(dz / l * Math.cos(t), Math.sin(t), -dx / l * Math.cos(t)); along.push(i / M); if (i < M) { const a = i * K + k, b = i * K + (k + 1) % K; idx.push(a, a + K, b, b, a + K, b + K); } } }
        const rg = new T.BufferGeometry(); rg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); rg.setAttribute('n', new T.Float32BufferAttribute(nor, 3)); rg.setAttribute('u', new T.Float32BufferAttribute(along, 1)); rg.setIndex(idx);
        route = new T.Mesh(rg, new T.ShaderMaterial({ transparent: true, uniforms: { ...U, uTo: { value: 0 }, uR: { value: .034 } }, vertexShader: 'attribute vec3 n;attribute float u;uniform float uAmp,uR;varying float vU;void main(){vU=u;gl_Position=projectionMatrix*viewMatrix*vec4(vec3(position.x,position.y*uAmp+.03,position.z)+n*uR,1.);}', fragmentShader: 'varying float vU;uniform float uTo;void main(){if(vU>uTo)discard;gl_FragColor=vec4(1.,.32,0.,1.);}' })); route.frustumCulled = false; const gm = route.material.clone(); gm.depthTest = false; gm.uniforms = route.material.uniforms; gm.fragmentShader = gm.fragmentShader.replace('0.,1.);}', '0.,.2);}'); const ghost = new T.Mesh(rg, gm); ghost.frustumCulled = false; route.add(ghost); world.add(route);
        /* 605 riders */
        const live = +document.querySelector('[data-riders]')?.dataset.riders; if (live > 0) N = live;
        const dg = new T.BufferGeometry(), dp = new Float32Array(N * 3); dg.setAttribute('position', new T.BufferAttribute(dp, 3));
        dots = new T.Points(dg, new T.ShaderMaterial({ transparent: true, uniforms: { uS: { value: 8 }, uA: { value: 1 } }, vertexShader: 'uniform float uS;void main(){vec4 m=viewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=uS*clamp(9./-m.z,.55,2.2);}', fragmentShader: 'uniform float uA;void main(){float r=length(gl_PointCoord-.5);float a=1.-smoothstep(.42,.5,r);if(a*uA<.02)discard;gl_FragColor=vec4(1.,.32,0.,a*uA);}' })); dots.frustumCulled = false; world.add(dots);
        const S = Array.from({ length: N }, (_, i) => { const a = hash(i, 1.7) * 6.283, r = Math.sqrt(hash(i, 4.2)) * 8.5; return { x: Math.cos(a) * r * .62, z: Math.sin(a) * r * .95 - .4, u: (i + .5) / N, j: (hash(i, 9.1) - .5) * .16, d: hash(i, 6.6) }; }), tmp = new T.Vector3();
        dots.userData.set = (gather, head) => { for (let i = 0; i < N; i++) { const s = S[i], k = ss(s.d * .55, s.d * .55 + .45, gather); let x = s.x, z = s.z; if (k > 0) { curve.getPointAt(clamp(head * (.02 + .98 * s.u)), tmp); x = mix(x, tmp.x + s.j, k); z = mix(z, tmp.z + s.j * .6, k); } dp[i * 3] = x; dp[i * 3 + 1] = height(x, z) * U.uAmp.value + .05; dp[i * 3 + 2] = z; } dg.attributes.position.needsUpdate = true; };
    }

    /* ---------- the object in front ---------- */
    const front = new T.Scene(), fcam = new T.PerspectiveCamera(24, 1, .1, 60); front.environment = studio(R); fcam.position.set(0, 0, 9);
    const obj = new T.Group(); front.add(obj); let helmet = null, spin = 1;
    const tex = u => new Promise((r, j) => new T.TextureLoader().load(u, t => { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; r(t); }, undefined, j));
    if (kind === 'home' || kind === 'helmet' || kind === 'open') { helmet = await loadHelmet('assets/3d/helmet.bin', await loadMark('assets/3d/mark.png')); obj.add(helmet); }
    if (kind === 'phone') {
        const w = 1.62, h = 3.5, r = .27, sh = new T.Shape(); const rr = (s, w, h, r) => { s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0); s.lineTo(w / 2, h / 2 - r); s.absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2); s.lineTo(-w / 2 + r, h / 2); s.absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI); s.lineTo(-w / 2, -h / 2 + r); s.absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5); return s; };
        rr(sh, w, h, r); const body = new T.Mesh(new T.ExtrudeGeometry(sh, { depth: .11, bevelEnabled: true, bevelSize: .035, bevelThickness: .035, bevelSegments: 6, curveSegments: 20 }), new T.MeshPhysicalMaterial({ color: 0x1a1a1c, metalness: .95, roughness: .24, clearcoat: .5 })); body.position.z = -.055; obj.add(body);
        const scr = new T.ShapeGeometry(rr(new T.Shape(), w - .05, h - .05, r - .02), 20), p = scr.attributes.position, uv = scr.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (w - .05) + .5, p.getY(i) / (h - .05) + .5);
        const s = new T.Mesh(scr, new T.MeshBasicMaterial({ map: await tex('assets/demo/track-3.webp'), toneMapped: false })); s.position.z = .0915; obj.add(s);
        const gl = new T.Mesh(scr, new T.MeshPhysicalMaterial({ color: 0, roughness: .04, metalness: 0, transparent: true, opacity: .13, clearcoat: 1, envMapIntensity: 1.2 })); gl.position.z = .094; obj.add(gl);
        const cm = new T.Mesh(new T.ExtrudeGeometry(rr(new T.Shape(), .62, .72, .16), { depth: .05, bevelEnabled: true, bevelSize: .015, bevelThickness: .015 }), body.material); cm.rotation.y = Math.PI; cm.position.set(.42, 1.25, -.09); obj.add(cm); for (const [x, y] of [[.27, 1.42], [.57, 1.42], [.27, 1.08]]) { const l = new T.Mesh(new T.CylinderGeometry(.115, .115, .05, 36), new T.MeshPhysicalMaterial({ color: 0x050507, roughness: .05, clearcoat: 1 })); l.rotation.x = Math.PI / 2; l.position.set(x, y, -.17); obj.add(l); }
        obj.scale.setScalar(.92);
    }
    if (kind === 'disc') {                                         /* front brake: petal disc, floating pins, orange caliper */
        const steel = new T.MeshPhysicalMaterial({ color: 0xc9ccd0, metalness: 1, roughness: .27, side: T.DoubleSide }), blk = new T.MeshPhysicalMaterial({ color: 0x0d0d0f, metalness: .6, roughness: .35, clearcoat: .6 }), or = new T.MeshPhysicalMaterial({ color: 0xff4c00, metalness: .25, roughness: .3, clearcoat: 1, clearcoatRoughness: .05 });
        const s = new T.Shape(), n = 240; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, r = 1.32 + .035 * Math.tanh(3 * Math.cos(a * 10)); i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
        const hole = (sh, x, y, r) => { const p = new T.Path(); p.absarc(x, y, r, 0, Math.PI * 2, true); sh.holes.push(p); }; hole(s, 0, 0, .92);
        for (let i = 0; i < 30; i++) for (let k = 0; k < 3; k++) { const a = i / 30 * Math.PI * 2 + k * .068, r = 1.005 + k * .1; hole(s, Math.cos(a) * r, Math.sin(a) * r, .027); }
        obj.add(new T.Mesh(new T.ExtrudeGeometry(s, { depth: .05, bevelEnabled: true, bevelSize: .008, bevelThickness: .008, bevelSegments: 2, curveSegments: 16 }), steel));
        const c = new T.Shape(); for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, r = .80 + .085 * ss(.55, .95, Math.cos(a * 10)); i ? c.lineTo(Math.cos(a) * r, Math.sin(a) * r) : c.moveTo(Math.cos(a) * r, Math.sin(a) * r); } hole(c, 0, 0, .36);
        for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + .3, p = new T.Path(), a0 = a - .42, a1 = a + .42; p.absarc(0, 0, .70, a0, a1, false); p.absarc(0, 0, .53, a1, a0, true); c.holes.push(p); const b = new T.Mesh(new T.CylinderGeometry(.045, .045, .06, 6), steel); b.rotation.x = Math.PI / 2; b.position.set(Math.cos(a + .628) * .45, Math.sin(a + .628) * .45, .11); obj.add(b); }
        const cr = new T.Mesh(new T.ExtrudeGeometry(c, { depth: .07, bevelEnabled: true, bevelSize: .012, bevelThickness: .012, curveSegments: 16 }), blk); cr.position.z = -.005; obj.add(cr);
        for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, p = new T.Mesh(new T.CylinderGeometry(.052, .052, .1, 20), or); p.rotation.x = Math.PI / 2; p.position.set(Math.cos(a) * .90, Math.sin(a) * .90, .03); obj.add(p); }
        const k = new T.Shape(); k.absarc(0, 0, 1.45, -.36, .36, false); k.absarc(0, 0, .94, .30, -.30, true); const cal = new T.Group(), mk = z => { const m = new T.Mesh(new T.ExtrudeGeometry(k, { depth: .17, bevelEnabled: true, bevelSize: .045, bevelThickness: .045, bevelSegments: 6, curveSegments: 20 }), or); m.position.z = z; cal.add(m); }; mk(.13); mk(-.25); for (const a of [-.2, .2]) { const p = new T.Mesh(new T.CylinderGeometry(.13, .13, .06, 32), blk); p.rotation.x = Math.PI / 2; p.position.set(Math.cos(a) * 1.18, Math.sin(a) * 1.18, .36); cal.add(p); } const br = new T.Mesh(new T.BoxGeometry(.12, .5, .5), or); br.position.set(1.47, 0, .03); cal.add(br); cal.rotation.z = .62; front.add(cal); obj.userData.cal = cal; spin = 0;
    }
    if (kind === 'badge') {
        const e = await tex('assets/logo.webp'), edge = new T.MeshPhysicalMaterial({ color: 0x101012, metalness: .8, roughness: .3, clearcoat: 1 }), pts = [[0, -.1], [1.5, -.1], [1.585, -.07], [1.62, 0], [1.585, .07], [1.5, .1], [1.47, .075], [0, .075]].map(p => new T.Vector2(...p));
        const coin = new T.Mesh(new T.LatheGeometry(pts, 128), edge); coin.rotation.x = Math.PI / 2; obj.add(coin); for (const s of [1, -1]) { const f = new T.Mesh(new T.CircleGeometry(1.475, 96), new T.MeshPhysicalMaterial({ map: e, roughness: .38, clearcoat: 1, clearcoatRoughness: .06, envMapIntensity: .75 })); f.position.z = s * .0765; f.rotation.y = s < 0 ? Math.PI : 0; obj.add(f); }
        for (const s of [1, -1]) { const r = new T.Mesh(new T.TorusGeometry(1.53, .022, 12, 128), new T.MeshPhysicalMaterial({ color: 0xff5200, roughness: .3, metalness: .3, clearcoat: 1 })); r.position.z = s * .088; obj.add(r); }
    }

    /* ---------- home: the film. t = section number ---------- */
    const wide = () => clamp((W / HH - .75) / .8);
    /* cam: [x,y,z, lookx,looky,lookz], amp, fill, ink, scatter/gather, route, dots, helmet: x,y,scale, turn y, tilt x, roll z, open */
    const KEYS = [
        { c: [0, 13, .01, 0, 0, 0], amp: 0, fill: 0, ink: 1, g: 0, r: 0, d: 0, h: [0, -.10, 1, -.52, .06, 0, 0], H: [2.06, -.12, 1.12, -.62, .04, 0, 0] },
        { c: [0, 8.6, 10.5, 0, .4, -1.6], amp: .8, fill: 1, ink: 1, g: 0, r: 0, d: 1, h: [1.35, 2.75, .34, -1.5, .1, .05, 0], H: [2.9, .5, .7, -1.2, .06, 0, 0] },
        { c: [-.6, 8.2, 13.2, .5, 3.9, -5.4], amp: 1, fill: 1, ink: .92, g: 1, r: .62, d: 1, h: [2.6, 3.2, .3, -2.6, 0, 0, 0], H: [5.4, 1.4, .6, -2.4, 0, 0, 0] },
        { c: [3.6, 7.6, .4, 1.5, 5.0, -8.4], amp: 1, fill: 1, ink: .92, g: 1, r: 1, d: 1, h: [2.8, 3.4, .3, -3.4, 0, 0, 0], H: [5.8, 1.6, .6, -3.4, 0, 0, 0] },
        { c: [0, 15, -3, 0, 0, -3.01], amp: 0, fill: 0, ink: .42, g: 1, r: 0, d: 0, h: [.24, -.18, .56, -5.35, .13, 0, 1], H: [.5, -.2, .55, -5.35, .12, 0, 1] },
        { c: [0, 10, 0, 0, 0, -.01], amp: 0, fill: 0, ink: 1, g: 0, r: 0, d: 0, h: [0, -.12, 1.06, -6.02, .02, 0, 0], H: [2.06, -.05, 1.2, -6.82, .02, 0, 0] }
    ];
    const labels = [...document.querySelectorAll('.pin')].map(el => ({ el, u: +el.dataset.u })), calls = [...document.querySelectorAll('.call')], secs = [...document.querySelectorAll('.act')];
    const V = new T.Vector3(), look = new T.Vector3(), pull = { shell: [0, .95, -.18], hard: [0, 1.42, -.1], visor: [0, -.02, .82], trim: [0, -.62, .05], liner: [0, -1.12, -.25] }, anchor = { shell: [.6, .35, -.55], visor: [.62, .02, .55], liner: [.6, -.1, -.3], hard: [.23, .92, .2] };
    let W = 0, HH = 0, key = '';
    const size = () => { const r = canvas.getBoundingClientRect(), k = r.width + 'x' + r.height + cap; if (k === key || !r.width) return; key = k; W = r.width; HH = r.height; R.setPixelRatio(Math.min(devicePixelRatio || 1, cap)); R.setSize(W, HH, false); U.uPx.value = Math.max(1, R.getPixelRatio() * .72); cam.aspect = fcam.aspect = W / HH; };

    function film(t, time) {
        const i = clamp(Math.floor(t), 0, KEYS.length - 2), f = ss(0, 1, t - i), A = KEYS[i], B = KEYS[i + 1], m = k => mix(A[k], B[k], f), w = wide(), hv = j => mix(mix(A.h[j], B.h[j], f), mix(A.H[j], B.H[j], f), w), c = A.c.map((x, j) => mix(x, B.c[j], f));
        cam.fov = mix(46, 34, w); cam.up.set(0, 1, 0); cam.position.set(c[0], c[1], c[2]); look.set(c[3], c[4], c[5]);
        const flat = Math.abs(c[0] - c[3]) + Math.abs(c[2] - c[5]) < .5; if (flat) cam.up.set(0, 0, -1); cam.lookAt(look); cam.updateProjectionMatrix();
        U.uAmp.value = m('amp'); U.uFill.value = ss(.05, .35, U.uAmp.value); U.uInk.value = m('ink'); U.uFar.value = mix(24, 30, w);
        const go = m('r'); route.material.uniforms.uTo.value = go; route.visible = go > .003; dots.material.uniforms.uA.value = m('d'); dots.visible = dots.material.uniforms.uA.value > .02; dots.material.uniforms.uS.value = R.getPixelRatio() * mix(6.4, 7.6, w); if (dots.visible) dots.userData.set(m('g'), Math.max(.04, go));
        fcam.fov = 24; const vh = 2 * 9 * Math.tan(12 * Math.PI / 180), fit = Math.min(1, W / HH / .50) * mix(.99, 1.18, w); fcam.updateProjectionMatrix();
        const open = hv(6), s = hv(2) * fit * .92, ud = vh / 3.83;
        helmet.scale.setScalar(s); helmet.position.set((hv(0)) * Math.min(1, mix(W / HH / .5, 1, w)), hv(1) * ud, 0); helmet.rotation.set(hv(4) + ptr.y * .10 + drag.x, hv(3) + ptr.x * .20 + drag.y + Math.sin(time * .0007) * .03 * awake, hv(5));
        for (const k in pull) helmet.userData.part[k].position.set(...pull[k].map(x => x * open));
        obj.visible = helmet.position.x - s < vh / 2 * W / HH && helmet.position.y - s < vh / 2;
        /* place names on the climb */
        for (const l of labels) { curve.getPointAt(l.u, V); const y = height(V.x, V.z); V.y = y * U.uAmp.value + .1; V.project(cam); const on = go > l.u - .01 && U.uAmp.value > .6 && V.z < 1 && Math.abs(V.x) < 1.05 && Math.abs(V.y) < .92; l.el.classList.toggle('on', on && t > 1.45 && t < 3.4); if (on) l.el.style.transform = `translate(${((V.x * .5 + .5) * W).toFixed(1)}px,${((.5 - V.y * .5) * HH).toFixed(1)}px)`; }
        /* callouts on the opened helmet */
        if (open > .02) for (const el of calls) { const k = el.dataset.part; V.set(...anchor[k]); helmet.userData.part[k].localToWorld(V); V.project(fcam); const x = (V.x * .5 + .5) * W, y = (.5 - V.y * .5) * HH, r = el.dataset.side === 'r', bx = r ? W - el.offsetWidth - mix(18, W * .10, w) : mix(18, W * .10, w); el.style.transform = `translate(${bx.toFixed(1)}px,${(y - el.offsetHeight / 2).toFixed(1)}px)`; const ln = el._l ||= document.getElementById('l-' + k); if (ln) { ln.setAttribute('x1', r ? bx - 8 : bx + el.offsetWidth + 8); ln.setAttribute('x2', x); ln.setAttribute('y1', y); ln.setAttribute('y2', y); const d = ln.nextElementSibling; d.setAttribute('cx', x); d.setAttribute('cy', y); } }
        document.documentElement.classList.toggle('opened', open > .86);
    }
    function head(p, time) {                                      /* p: 0 at the top of the page, 1 when the head has scrolled away */
        const w = wide(), terrain = kind === 'terrain'; cam.fov = mix(46, 34, w);
        if (terrain) { U.uAmp.value = mix(.55, 1.05, ss(0, .6, intro)); U.uFill.value = 1; const a = -.35 + p * 1.1 + drag.y * .5 + ptr.x * .08, r = mix(10.5, 11, w); cam.position.set(Math.sin(a) * r * .75 + 0, 5.4 - p * 1.5 + ptr.y * .3, -4 + Math.cos(a) * r); cam.lookAt(mix(.4, -2.6, w), 1.5, -4); if (route) { route.visible = true; const to = ss(0, 1, intro) * .55 + p * .9; route.material.uniforms.uTo.value = to; dots.visible = true; dots.material.uniforms.uA.value = 1; dots.material.uniforms.uS.value = R.getPixelRatio() * 5; dots.userData.set(1, clamp(to)); } }
        else { U.uAmp.value = 0; U.uFill.value = 0; U.uInk.value = .75; cam.up.set(0, 0, -1); cam.position.set(p * 2, 12 - p * 3, .01); cam.lookAt(p * 2, 0, 0); route.visible = dots.visible = false; }
        cam.updateProjectionMatrix(); fcam.updateProjectionMatrix();
        const k = Math.min(1, W / HH / .55), y0 = { phone: -.45, disc: -.28, badge: -.25, helmet: -.3, open: -.35 }[kind] ?? 0, en = 1 - ss(0, 1, intro); obj.position.set(mix(0, 1.55, w), y0 * (1 - w) + p * 1.3, 0); obj.scale.setScalar(k * mix(.94, 1.0, w) * ({ phone: .84, disc: .96, badge: .78, helmet: 1.12, open: .72 }[kind] || 1) * (1 - en * .12));
        const base = { phone: -.5, disc: -.55, badge: -.45, helmet: 1.15, open: -.6 }[kind] || 0; obj.rotation.set(({ disc: .18, phone: .1, open: .12 }[kind] || .04) + ptr.y * .1 + drag.x, base - en * 1.6 + p * ({ badge: 5.2, phone: 1.6, helmet: -2.4, disc: -.15, open: 1.2 }[kind] || 1) + ptr.x * .22 + drag.y, 0);
        if (kind === 'disc') { const cal = obj.userData.cal; cal.position.copy(obj.position); cal.scale.copy(obj.scale); cal.rotation.set(obj.rotation.x, obj.rotation.y, .62); obj.rotateZ(-p * 5 - en * 3 - drag.y * 2); }
        if (kind === 'open') for (const q in pull) helmet.userData.part[q].position.set(...pull[q].map(x => x * (.35 + .75 * ss(0, .5, p)) * ss(.1, 1, intro)));
    }

    /* ---------- run ---------- */
    const ptr = { x: 0, y: 0, tx: 0, ty: 0 }, drag = { x: 0, y: 0, v: 0, on: false }; let cur = 0, raf = 0, last = 0, stamp = performance.now(), awake = 1, slow = 14, seen = true, intro = calm ? 1 : 0;
    const goal = () => { if (!home) return clamp(scrollY / (canvas.offsetHeight || innerHeight)); const y = scrollY + innerHeight * .5; let t = 0; for (let i = 0; i < secs.length; i++) { const a = secs[i], mid = a.offsetTop + a.offsetHeight / 2, nx = secs[i + 1], nm = nx ? nx.offsetTop + nx.offsetHeight / 2 : mid + 1; if (y <= mid && !i) return 0; if (y >= mid) t = i + (nx ? clamp((y - mid) / (nm - mid)) : 0); } return Math.min(t, KEYS.length - 1); };
    const rest = t => { if (!home) return t; const i = Math.floor(t), f = t - i; return i + ss(.16, .84, f); };      /* hold on each act while its words are being read */
    function draw(time) { size(); if (!W) return; R.clear(); home ? film(cur, time) : head(cur, time); R.render(world, cam); R.clearDepth(); if (obj.visible || obj.userData.cal) R.render(front, fcam); }
    function frame(now) {
        const dt = clamp(now - last || 16, 1, 60); last = now; const g = rest(goal()), k = calm ? 1 : 1 - Math.exp(-dt / 130); cur += (g - cur) * k; if (Math.abs(g - cur) < 2e-4) cur = g; ptr.x += (ptr.tx - ptr.x) * k * .7; ptr.y += (ptr.ty - ptr.y) * k * .7; if (!drag.on) { drag.y += drag.v * dt; drag.v *= Math.exp(-dt / 320); if (home) { drag.y *= Math.exp(-dt / 900); } drag.x *= Math.exp(-dt / 600); }
        if (intro < 1) intro = Math.min(1, intro + dt / 1500); const idle = now - stamp; awake = calm ? 0 : 1 - ss(2500, 5000, idle);
        draw(now); slow = mix(slow, dt, .06); if (slow > 34 && cap > 1 && intro === 1) { cap = Math.max(1, cap - .25); slow = 16; }
        raf = seen && !document.hidden && (idle < 5200 || cur !== g || intro < 1) ? requestAnimationFrame(frame) : 0;
    }
    const wake = () => { stamp = performance.now(); if (!raf && seen) { last = stamp; raf = requestAnimationFrame(frame); } };
    addEventListener('scroll', wake, { passive: true }); addEventListener('resize', wake); document.addEventListener('visibilitychange', wake);
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { ptr.tx = e.clientX / innerWidth * 2 - 1; ptr.ty = e.clientY / innerHeight * 2 - 1; wake(); } }, { passive: true });
    /* turn it with a finger: sideways only, so the page still scrolls */
    const pad = document.getElementById('grab') || canvas; let px = 0, pt = 0; pad.style.touchAction = 'pan-y';
    pad.addEventListener('pointerdown', e => { if (e.target.closest('a,button')) return; drag.on = true; px = e.clientX; pt = performance.now(); drag.v = 0; }); addEventListener('pointermove', e => { if (!drag.on) return; const d = e.clientX - px, n = performance.now(); drag.y += d * .009; drag.v = mix(drag.v, d * .009 / Math.max(8, n - pt), .5); px = e.clientX; pt = n; wake(); }, { passive: true }); for (const k of ['pointerup', 'pointercancel']) addEventListener(k, () => { if (drag.on) { drag.on = false; wake(); } });
    new IntersectionObserver(e => { seen = e[0].isIntersecting; if (seen) wake(); }).observe(canvas);
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); document.documentElement.classList.remove('has-3d'); document.documentElement.classList.add('no-3d'); });
    wake(); canvas.classList.add('in'); document.documentElement.classList.add('ready');
    window.__stage = { jump: t => { cur = t; intro = 1; slow = 10; draw(performance.now()); }, info: R.info };
}
