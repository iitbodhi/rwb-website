/* RWB home page: the ride. A small WebGL2 world drawn only while the page scrolls (nothing runs when it stands still).
   One road, six places RWB has really ridden to. Everything is placed by (u, v): u = metres right of the road's middle, v = metres along it.
   The land, trees and riders are bent onto the road in the shaders, so JS only sends numbers. No library.
   Stops, texts and heights live in index.html (.stop); colours of each place are in LOOK below. */
(() => {
    const ride = document.getElementById('ride'); if (!ride) return;
    const canvas = ride.querySelector('canvas'), stops = [...ride.querySelectorAll('.stop')], N = stops.length;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power' });
    if (!gl) { document.documentElement.classList.add('no-ride'); return; }
    document.documentElement.classList.add('has-ride');

    const D = 300, V0 = 30, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, f) => a + (b - a) * f;
    const ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
    const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

    /* ---- the look of each place: Mandarmani, Dankuni, Panagarh, Netarhat, Lachen, Gurudongmar ---- */
    const LOOK = {
        top:   ['#6cc3da', '#45b4e4', '#ffc845', '#33437f', '#071a2b', '#6fbcec'],
        hor:   ['#ffdcae', '#d5f1f2', '#ffeab0', '#ff8f5e', '#174552', '#ffe2c2'],
        sun:   ['#f0531c', '#fff3bf', '#fff6d8', '#ffd98a', '#e8f3ff', '#f0531c'],
        ray:   ['#ffc48a', '#fff4d6', '#fff0c4', '#ff9a63', '#5f8fb0', '#ffd0a0'],
        amb:   ['#8fa6b8', '#8fb0c4', '#a88f74', '#6a5a86', '#1d3a4c', '#8fa4c0'],
        g1:    ['#e6c68c', '#74bf4c', '#c04a2c', '#5b8a4a', '#2f5f4c', '#b59c7c'],
        g2:    ['#c9a266', '#4b9a3f', '#9a3722', '#3d6b44', '#1f4a40', '#f3f7fb'],
        water: ['#2f98a8', '#7cc6d6', '#7cc6d6', '#3a6f80', '#12384a', '#129fb8'],
        road:  ['#474a50', '#474a50', '#a8432a', '#43454d', '#2f353c', '#5c5a5a']
    };
    const NUM = {
        fog: [230, 210, 150, 260, 105, 420], night: [0, 0, 0, .12, 1, 0], sunEl: [.035, .62, .7, .03, .15, .115], sunAz: [.09, .3, -.3, .1, .19, .055], sunR: [.115, .05, .05, .1, .03, .085]
    };
    const COL = Object.fromEntries(Object.entries(LOOK).map(([k, v]) => [k, v.map(hex)]));
    const LAND = { uA: [.5, .55, 2.6, 8, 12, 5], uL: [.05, .0, .05, .30, .55, .22], uR: [-.09, .0, .04, -.26, -.4, -.12], uW: [-.75, -.16, -9, -60, -60, -3.2], uM: [1, 1, 0, 1, .8, .35] };

    const COMMON = `#version 300 es
precision highp float; precision highp int;
uniform float uA[6],uL[6],uR[6],uW[6],uM[6]; uniform vec3 uG1[6],uG2[6],uWat[6],uRoad[6];
uniform mat4 uVP; uniform vec3 uCam,uTop,uHor,uSun,uRay,uAmb,uSunDir; uniform float uFog,uNight,uHaze,uHazeX,uDark,uBike,uBikeU; uniform vec2 uRes;
float ss(float a,float b,float x){return smoothstep(a,b,x);}
float cxf(float v){float a=ss(70.,420.,v)*(1.-ss(1330.,1560.,v));return a*(17.*sin(v*.0105)+7.*sin(v*.021+1.3));}
float cyf(float v){return 26.*ss(720.,1400.,v)+2.2*sin(v*.017)*ss(180.,420.,v)*(1.-ss(1300.,1500.,v));}
void bio(float v,out int i,out int j,out float f){float b=clamp((v-130.)/300.,0.,5.);i=int(min(floor(b),4.));j=i+1;f=ss(.32,.68,b-float(i));}
#define AR(a) mix(a[i],a[j],f)
float noi(float u,float v){return sin(u*.071+v*.031)*cos(v*.053-u*.023)+.5*sin(u*.17-v*.11)+.22*sin(u*.41+v*.33);}
float land(float u,float v,out float wl){int i,j;float f;bio(v,i,j,f);wl=AR(uW);float au=abs(u),m=ss(4.2,17.,au);
 float s=u<0.?AR(uL):AR(uR);return m*(AR(uA)*(noi(u,v)*.55+.15)+s*min(max(au-4.2,0.),110.));}
`;
    const SHADE = `
uniform vec4 uWord[4];
float mistX(){vec2 s=gl_FragCoord.xy/uRes;return uHazeX*(1.-ss(.26,.5,s.x))*ss(.34,.52,s.y)*.88;}
vec3 fogIt(vec3 c,float d,float k){float f=1.-exp(-pow(d/uFog,1.7)*k);c=mix(c,uHor,f);float y=gl_FragCoord.y/uRes.y;return mix(c,mix(uHor,uTop,max(ss(.5,1.,y),uDark)),max(uHaze*ss(.56,.72,y)*.93,mistX()));}
vec3 lit(vec3 c,vec3 n,float u,float v){float d=max(dot(n,uSunDir),0.);vec3 l=uAmb+uRay*(d*.85+.12);float dv=v-uBike;
 float h=ss(.5,5.,dv)*exp(-max(dv,0.)/30.)*exp(-pow((u-uBikeU)/(1.1+max(dv,0.)*.17),2.))*uNight;return c*(l+vec3(1.,.93,.75)*h*2.1);}
`;
    /* ---- shaders ---- */
    const prog = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); }
        gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a.replace('[0]', '')] = gl.getUniformLocation(p, a); } return { p, u }; };

    const pLand = prog(COMMON + `layout(location=0) in vec2 a; uniform float uOff; out vec3 w; out vec2 q; out float hh; out float wl;
void main(){float u=a.x,v=a.y+uOff;float h=land(u,v,wl);hh=h;q=vec2(u,v);w=vec3(cxf(v)+u,cyf(v)+max(h,wl),-v);gl_Position=uVP*vec4(w,1.);}`,
        COMMON + SHADE + `in vec3 w; in vec2 q; in float hh; in float wl; out vec4 o; uniform sampler2D uTex;
void main(){int i,j;float f;bio(q.y,i,j,f);float u=q.x,v=q.y,au=abs(u);vec3 n=normalize(cross(dFdx(w),dFdy(w)));if(n.y<0.)n=-n;float d=distance(w,uCam);
 float g=sin(u*.9+v*.37)*sin(v*.71-u*.33);vec3 c=mix(AR(uG1),AR(uG2),ss(-.2,.75,noi(u*1.7,v*1.7)*.6+g*.18));
 float far=clamp(1.-d/90.,0.,1.);c*=1.+g*.05*far;
 bool wet=hh<wl;if(wet){vec3 wc=AR(uWat);float s=sin(v*1.1+sin(u*.5)*1.4)*.5+.5;wc=mix(wc,uHor,.22+.3*s*ss(0.,1.,far+.35)*.6);n=vec3(0.,1.,0.);vec3 r=reflect(normalize(w-uCam),n);wc+=uSun*pow(max(dot(r,uSunDir),0.),60.)*.8;
   float foam=1.-ss(0.,.22,wl-hh);wc=mix(wc,vec3(1.),foam*.75*(1.-uNight*.7));o=vec4(fogIt(wc*mix(1.,.55,uNight),d,1.),1.);return;}
 float m=AR(uM),aa=fwidth(u)*.8+.004;vec3 rd=AR(uRoad);rd*=1.+.03*sin(u*5.3+sin(v*1.7)*2.)*sin(v*.9+u*2.)*far-.05*(1.-ss(.0,.55,abs(au-1.6)));
 float edge=3.4+.16*sin(v*.8)+.1*sin(v*2.3+u);float r=1.-ss(edge-aa,edge+aa,au);
 float ln=(1.-ss(.07,.07+aa,abs(au-3.05)))+(1.-ss(.07,.07+aa,au))*step(fract(v/9.),.45);
 vec3 pt=vec3(.96,.96,.93);for(int k=0;k<4;k++){vec4 W=uWord[k];float y=(v-W.x)/W.y;if(y>0.&&y<1.&&au<2.7){float t=texture(uTex,vec2((u-W.w)/(5.4-W.w*1.5)+.5,(W.z+1.-y)/4.)).r;ln=mix(ln*step(.3,au),0.,step(au,2.7));ln=max(ln,t);}}
 ln*=.92;rd=mix(rd,pt,clamp(ln,0.,1.)*mix(m,1.,step(au,2.7)*step(.99,m)));
 c=mix(c,rd,r);if(au<4.)n=vec3(0.,1.,0.);
 float sh=exp(-pow((u-uBikeU-.12)/.42,2.)-pow((v-uBike)/1.05,2.));c*=1.-.62*sh*(1.-uNight*.6);
 o=vec4(fogIt(lit(c,n,u,v),d,1.),1.);}`);

    const PROPV = COMMON + `layout(location=0) in vec3 a; layout(location=1) in vec4 c; layout(location=2) in vec4 I; out vec3 w; out vec4 vc; out vec2 q;
void main(){float wl;float h=land(I.x,I.y,wl);float k=I.z;float fl=0.;if(c.a>8.){h=wl+.05;}else if(h<wl+.12)k=0.;if(c.a>6.&&c.a<8.)h=0.;float s=sin(I.w),t=cos(I.w);vec3 p=vec3(a.x*t+a.z*s,a.y,-a.x*s+a.z*t)*k;
 w=vec3(cxf(I.y)+I.x+p.x,cyf(I.y)+h+p.y,-I.y+p.z);q=vec2(I.x+p.x,I.y-p.z);vc=c;vc.rgb*=.92+.16*fract(I.y*7.31+I.x*3.7);gl_Position=uVP*vec4(w,1.);}`;
    const pProp = prog(PROPV, COMMON + SHADE + `in vec3 w; in vec4 vc; in vec2 q; out vec4 o;
void main(){vec3 n=normalize(cross(dFdx(w),dFdy(w)));if(dot(n,uCam-w)<0.)n=-n;float d=distance(w,uCam);o=vec4(fogIt(lit(vc.rgb,normalize(n+vec3(0.,.25,0.)),q.x,q.y),d,1.),1.);}`);
    const pBoard = prog(COMMON + `layout(location=0) in vec3 a; layout(location=1) in vec2 t; out vec3 w; out vec2 uv; out vec2 q; void main(){float v=a.z;w=vec3(cxf(v)+a.x,cyf(v)+a.y,-v);uv=t;q=vec2(a.x,v);gl_Position=uVP*vec4(w,1.);}`,
        COMMON + SHADE + `in vec3 w; in vec2 uv; in vec2 q; out vec4 o; uniform sampler2D uTex; void main(){float d=distance(w,uCam);vec3 c=texture(uTex,uv).rgb;c*=mix(1.,.8,uNight);float f=1.-exp(-pow(d/uFog,1.7));o=vec4(mix(c,uHor,f),1.);}`);

    const pBike = prog(COMMON + `layout(location=0) in vec3 a; layout(location=1) in vec4 c; layout(location=2) in vec4 I; layout(location=3) in vec3 T; out vec3 w; out vec4 vc; out vec2 q;
void main(){vec3 p=a;float r=I.y/.33;if(c.a>4.5&&c.a<6.5){float z0=c.a<5.5?.7:-.74;float y=p.y-.33,z=p.z-z0,s=sin(-r),t=cos(-r);p.y=.33+y*t-z*s;p.z=z0+y*s+z*t;}
 float s=sin(I.z),t=cos(I.z);p=vec3(p.x*t-p.y*s,p.x*s+p.y*t,p.z);float dx=(cxf(I.y+1.)-cxf(I.y-1.))*.5,dy=(cyf(I.y+1.)-cyf(I.y-1.))*.5;
 w=vec3(cxf(I.y)+I.x+p.x-p.z*dx,cyf(I.y)+p.y-p.z*dy,-I.y+p.z);q=vec2(I.x+p.x,I.y-p.z);vc=c;if(c.a>.5&&c.a<1.5)vc.rgb=T;if(c.a>1.5&&c.a<2.5)vc.rgb=I.w>.5?T:c.rgb;gl_Position=uVP*vec4(w,1.);}`,
        COMMON + SHADE + `in vec3 w; in vec4 vc; in vec2 q; out vec4 o;
void main(){vec3 n=normalize(cross(dFdx(w),dFdy(w)));if(dot(n,uCam-w)<0.)n=-n;float d=distance(w,uCam);vec3 V=normalize(uCam-w);
 if(vc.a>2.5&&vc.a<4.5){o=vec4(fogIt(vc.rgb*1.15,d,.45),1.);return;}
 float rim=pow(1.-max(dot(n,V),0.),3.);vec3 c=lit(vc.rgb,normalize(n+vec3(0.,.15,0.)),0.,uBike-20.);c+=uHor*rim*.28+uRay*pow(max(dot(reflect(-V,n),uSunDir),0.),18.)*.35;c+=vec3(1.,.5,.3)*uNight*.05;o=vec4(fogIt(c,d,.8),1.);}`);
    const pGlow = prog(COMMON + `layout(location=2) in vec4 I; void main(){vec3 w=vec3(cxf(I.y)+I.x,cyf(I.y)+.82,-I.y+.95);gl_Position=uVP*vec4(w,1.);gl_PointSize=clamp(uRes.y*.42/gl_Position.w,2.,140.);}`,
        COMMON + `out vec4 o; void main(){float r=length(gl_PointCoord-.5)*2.;float a=pow(max(1.-r,0.),2.6);o=vec4(vec3(1.,.2,.08)*a*.75*(uNight+uFog*0.),0.);}`);
    const pPeak = prog(COMMON + `layout(location=0) in vec3 a; out vec3 w; out float h; void main(){w=a;h=a.y;gl_Position=uVP*vec4(w,1.);}`,
        COMMON + SHADE + `in vec3 w; in float h; out vec4 o; uniform float uPk; void main(){vec3 n=normalize(cross(dFdx(w),dFdy(w)));if(n.y<0.)n=-n;
 float sn=ss(.0,.14,n.y-.42+ (h-70.)*.0035+.08*sin(w.x*.09+h*.13));vec3 c=mix(vec3(.36,.38,.45),vec3(.97,.98,1.),sn);float d=max(dot(n,normalize(uSunDir+vec3(-.7,.35,.55))),0.);c*=uAmb*.95+uRay*(d*.75+.1);
 float y=gl_FragCoord.y/uRes.y;c=mix(c,uHor,uPk+(1.-uPk)*.55*exp(-max(h-24.,0.)/30.));o=vec4(mix(c,mix(uHor,uTop,max(ss(.5,1.,y),uDark)),max(uHaze*ss(.6,.78,y)*.7,mistX())),1.);}`);
    const pSky = prog(COMMON + `layout(location=0) in vec2 a; out vec2 s; void main(){s=a;gl_Position=vec4(a,.9999,1.);}`,
        COMMON + `in vec2 s; out vec4 o; uniform mat4 uInv; uniform float uSunR;
void main(){float y=gl_FragCoord.y/uRes.y;vec3 c=mix(uHor,uTop,ss(.5,1.,y));vec4 k=uInv*vec4(s,1.,1.);vec3 r=normalize(k.xyz/k.w-uCam);float a=acos(clamp(dot(r,uSunDir),-1.,1.));
 float R=uSunR,px=fwidth(a)*1.2;float disc=1.-ss(R-px,R+px,a);float yy=(r.y-uSunDir.y)/R;float big=ss(.07,.09,R);float n=fract((yy+1.)*3.6+.12);float gap=ss(.0,.06,n)*(1.-ss(.80-.10*(1.-yy)*.8,.86-.10*(1.-yy)*.8,n));disc*=mix(1.,gap,big*(1.-ss(.55,.7,yy)));
 c+=uSun*exp(-a*a/(R*R*7.))*.22*(1.-uNight*.4);c=mix(c,uSun,disc);
 if(uNight>.05){vec2 g=r.xy*70.;vec2 id=floor(g);float h=fract(sin(dot(id,vec2(127.1,311.7)))*43758.5);vec2 p=fract(g)-.5;float st=ss(.93,.99,h)*ss(.16,.02,length(p+vec2(h-.95,.95-h)*4.));c+=st*uNight*ss(.02,.2,r.y)*.9;}
 c=mix(c,uTop,uDark*uHazeX*(1.-ss(.26,.55,gl_FragCoord.x/uRes.x))*.88);
 o=vec4(c,1.);}`);

    /* ---- shapes: lists of coloured triangles ---- */
    const shape = () => { const o = []; const tri = (a, b, c, k, f) => { for (const p of [a, b, c]) o.push(p[0], p[1], p[2], k[0], k[1], k[2], f); };
        const S = { o, quad: (a, b, c, d, k, f = 0) => { tri(a, b, c, k, f); tri(a, c, d, k, f); return S; }, tri: (a, b, c, k, f = 0) => { tri(a, b, c, k, f); return S; },
            box(cx, cy, cz, sx, sy, sz, k, f = 0, ry = 0, rx = 0) { const P = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) { let X = x * sx / 2, Y = y * sy / 2, Z = z * sz / 2; let y2 = Y * Math.cos(rx) - Z * Math.sin(rx), z2 = Y * Math.sin(rx) + Z * Math.cos(rx); const x2 = X * Math.cos(ry) + z2 * Math.sin(ry); z2 = -X * Math.sin(ry) + z2 * Math.cos(ry); P.push([cx + x2, cy + y2, cz + z2]); }
                for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) S.quad(P[a], P[b], P[c], P[d], k, f); return S; },
            /* tube from A to B, radius r1→r2, squashed by e on its second axis */
            tube(A, B, r1, r2, n, k, f = 0, e = 1, cap = true) { const d = B.map((x, i) => x - A[i]), l = Math.hypot(...d), w = d.map(x => x / l), up = Math.abs(w[1]) > .8 ? [1, 0, 0] : [0, 1, 0];
                let a = [w[1] * up[2] - w[2] * up[1], w[2] * up[0] - w[0] * up[2], w[0] * up[1] - w[1] * up[0]]; const la = Math.hypot(...a); a = a.map(x => x / la); const b = [w[1] * a[2] - w[2] * a[1], w[2] * a[0] - w[0] * a[2], w[0] * a[1] - w[1] * a[0]];
                const pt = (C, r, i) => { const t = i / n * 6.28318 + .3; return C.map((x, j) => x + (a[j] * Math.cos(t) + b[j] * Math.sin(t) * e) * r); };
                for (let i = 0; i < n; i++) { if (r2 > .001) S.quad(pt(A, r1, i), pt(A, r1, i + 1), pt(B, r2, i + 1), pt(B, r2, i), k, f); else tri(pt(A, r1, i), pt(A, r1, i + 1), B, k, f); if (cap) { tri(A, pt(A, r1, i), pt(A, r1, i + 1), k, f); if (r2 > .001) tri(B, pt(B, r2, i), pt(B, r2, i + 1), k, f); } } return S; },
            ball(c, r, n, m, k, f = 0, sq = [1, 1, 1], jit = 0, kf) { const pt = (i, j) => { const t = i % n / n * 6.28318, p = j / m * 3.14159, q = 1 + jit * Math.sin((i % n) * 12.9 + j * 7.7) * (j > 0 && j < m); return [c[0] + Math.sin(p) * Math.cos(t) * r * sq[0] * q, c[1] + Math.cos(p) * r * sq[1] * q, c[2] + Math.sin(p) * Math.sin(t) * r * sq[2] * q]; };
                for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const K = kf ? kf((i + .5) / n, (j + .5) / m) : [k, f]; S.quad(pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1), K[0], K[1]); } return S; },
            /* a wheel standing on the road: axle along x */
            wheel(z, R, wd, n, f, rim) { const p = (x, r, i) => { const t = i / n * 6.28318; return [x, R + Math.cos(t) * r, z + Math.sin(t) * r]; }, T = [.09, .09, .1], T2 = [.17, .17, .18];
                for (let i = 0; i < n; i++) { const k = i % 2 ? T : T2, j = i + 1, h = wd / 2; for (const [x1, r1, x2, r2, kk] of [[-h, R * .74, -h, R * .9, T], [-h, R * .9, -h * .5, R, k], [-h * .5, R, 0, R * 1.015, i % 2 ? T2 : T], [0, R * 1.015, h * .5, R, k], [h * .5, R, h, R * .9, i % 2 ? T2 : T], [h, R * .9, h, R * .74, T]]) S.quad(p(x1, r1, i), p(x1, r1, j), p(x2, r2, j), p(x2, r2, i), kk, f);
                    for (const s of [-1, 1]) { if (i % 2 === 0) S.tri(p(s * h * .3, .03, i), p(s * h * .5, R * .75, i), p(s * h * .5, R * .75, i + 1), rim, f); } } return S; } };
        return S; };
    const c = hex;

    function bikeShape(q) {      /* q: 1 = the rider in front of you, 0 = the pack */
        const S = shape(), n = q ? 12 : 6, blk = c('#17181c'), dk = c('#2a2c31'), met = c('#8d9299'), gold = c('#d3a13b'), jac = c('#1f2228'), org = c('#f0531c'), wh = c('#f4f5f2'), jean = c('#2c3440');
        S.wheel(.7, .33, .19, q ? 28 : 12, 5, gold); S.wheel(-.74, .33, .15, q ? 28 : 12, 6, gold);
        S.box(.0, .62, .62, .1, .1, .75, dk, 0, 0, -.12).box(0, .74, .82, .17, .05, .42, blk, 0, 0, -.18);              /* tail */
        S.box(0, .80, .98, .2, .065, .05, c('#ff2a14'), 3).box(0, .62, 1.0, .2, .13, .015, wh);                          /* light, plate */
        S.box(-.17, .75, .92, .07, .05, .05, c('#ff9a1f')).box(.17, .75, .92, .07, .05, .05, c('#ff9a1f'));
        S.box(0, .86, .38, .28, .1, .78, blk, 0, 0, .05);                                                              /* seat */
        S.ball([0, .92, -.22], .25, n, q ? 8 : 5, wh, 1, [.72, .68, 1.35]);                                            /* tank */
        S.box(0, .5, 0, .3, .36, .5, dk).box(0, .52, -.05, .42, .14, .3, met);                                          /* engine */
        S.tube([.19, .27, -.25], [.2, .3, .3], .035, .04, n, met).tube([.2, .3, .3], [.25, .46, .92], .055, .065, n, blk).tube([.25, .46, .92], [.252, .465, .95], .05, .05, n, met);
        S.box(-.1, .36, .35, .05, .07, .75, met).box(.1, .36, .35, .05, .07, .75, met);
        for (const x of [-.11, .11]) S.tube([x, .33, -.74], [x, 1.02, -.46], .026, .034, 6, gold);
        S.tube([-.41, 1.08, -.34], [.41, 1.08, -.34], .017, .017, 5, blk); S.tube([0, .93, -.6], [0, .93, -.72], .12, .13, n, blk).tube([0, .93, -.72], [0, .93, -.725], .11, .11, n, c('#fff4cf'), 4);
        for (const x of [-1, 1]) { S.tube([x * .36, 1.08, -.35], [x * .47, 1.3, -.38], .01, .01, 4, blk); S.tube([x * .5, 1.36, -.40], [x * .5, 1.36, -.365], .078, .078, n, blk).tube([x * .5, 1.36, -.365], [x * .5, 1.36, -.362], .066, .066, n, c('#bfe3f2')); }
        if (q) { for (const x of [-1, 1]) S.box(x * .27, .62, .58, .16, .32, .46, c('#3a3d3f')).box(x * .27, .7, .815, .16, .035, .01, org); S.tube([-.24, 1.0, .74], [.24, 1.0, .74], .125, .125, 10, c('#e2b714')).tube([-.12, 1.0, .74], [-.09, 1.0, .74], .13, .13, 10, blk).tube([.09, 1.0, .74], [.12, 1.0, .74], .13, .13, 10, blk); }
        /* rider */
        S.tube([0, .9, .26], [0, 1.18, .19], .185, .175, n, jac, 0, .72).tube([0, 1.18, .19], [0, 1.44, .06], .175, .225, n, jac, 0, .62).tube([0, 1.44, .06], [0, 1.54, .02], .225, .08, n, jac, 0, .62);
        for (const x of [-1, 1]) { S.tube([x * .2, 1.42, .06], [x * .37, 1.17, -.05], .078, .06, n > 8 ? 9 : 5, jac).tube([x * .37, 1.17, -.05], [x * .37, 1.09, -.33], .058, .045, n > 8 ? 9 : 5, jac).box(x * .37, 1.09, -.35, .1, .08, .1, blk);
            S.tube([x * .1, .92, .24], [x * .23, .76, -.2], .105, .08, n > 8 ? 9 : 5, jean).tube([x * .23, .76, -.2], [x * .23, .36, .06], .075, .058, n > 8 ? 9 : 5, jean).box(x * .23, .31, .02, .11, .11, .29, blk);
            S.tube([x * .235, 1.36, .02], [x * .285, 1.29, -.01], .084, .08, n > 8 ? 9 : 5, org); }
        S.ball([0, 1.68, -.02], .152, q ? 16 : 7, q ? 11 : 5, wh, 2, [.95, 1.04, 1.1], 0, q ? (i, j) => { const a = Math.abs(i - .25); return j > .36 && j < .62 && i > .58 && i < .92 ? [blk, 0] : a < .035 || j > .8 ? [org, 0] : [wh, 2]; } : (i, j) => j > .4 && j < .6 && i > .55 && i < .95 ? [blk, 0] : [wh, 2]);
        if (q) { const bk = (y, z, r, K, m = 18, cut = -2) => { const P = i => { const t = i / m * 6.28318; return [Math.cos(t) * r, y + Math.max(Math.sin(t), cut) * r * .97, z - Math.max(Math.sin(t), cut) * r * .42]; }; for (let i = 0; i < m; i++) S.tri([0, y, z], P(i), P(i + 1), K); };   /* patch on the back: ring, hills, sun */
            bk(1.3, .262, .108, wh); bk(1.3, .266, .09, blk); bk(1.32, .262, .05, org); S.tri([-.082, 1.27, .285], [-.035, 1.33, .262], [.012, 1.27, .285], wh).tri([-.02, 1.27, .287], [.036, 1.345, .258], [.084, 1.27, .287], c('#b9bec4')); }
        return S.o;
    }
    const tree = {
        palm() { const S = shape(), t = c('#8d6a45'), g = c('#3f8f3a'), g2 = c('#56a843'); let p = [0, 0, 0]; for (let i = 0; i < 5; i++) { const q = [.05 * (i + 1) ** 1.6, 1.5 * (i + 1), 0]; S.tube(p, q, .2 - i * .022, .18 - i * .022, 5, i % 2 ? t : c('#7a5938'), 0, 1, false); p = q; }
            for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283, C = Math.cos(a), Z = Math.sin(a), m = [p[0] + C * 1.4, p[1] + .55, Z * 1.4], e = [p[0] + C * 2.9, p[1] - .7 - (i % 3) * .25, Z * 2.9], w = .34; S.quad([p[0], p[1], 0], [m[0] - Z * w, m[1] - .1, m[2] + C * w], e, m, i % 2 ? g : g2).quad([p[0], p[1], 0], m, e, [m[0] + Z * w, m[1] - .1, m[2] - C * w], i % 2 ? g2 : g); }
            S.ball([p[0] - .1, p[1] - .2, .15], .2, 5, 3, c('#c98a2b')); return S.o; },
        round: (a, b, tk) => { const S = shape(); S.tube([0, 0, 0], [.1, 2.6, 0], .2, .13, 5, tk, 0, 1, false).ball([0, 3.9, 0], 1.75, 7, 5, a, 0, [1, .95, 1], .16).ball([1, 3.1, .5], 1.1, 6, 4, b, 0, [1, .85, 1], .16).ball([-.9, 3.3, -.5], 1.15, 6, 4, b, 0, [1, .8, 1], .16); return S.o; },
        sal() { const S = shape(), g = c('#4f8a3a'), h = c('#3c7234'), t = c('#5d4436'); S.tube([0, 0, 0], [0, 6, 0], .17, .1, 5, t, 0, 1, false).ball([0, 6.8, 0], 1.35, 7, 5, g, 0, [1, 1.35, 1], .15).ball([.5, 5.2, .3], .95, 6, 4, h, 0, [1, .9, 1], .15); return S.o; },
        pine() { const S = shape(), t = c('#4a3a30'); S.tube([0, 0, 0], [0, 1.4, 0], .16, .13, 5, t, 0, 1, false); [[1.0, 1.75, 2.4], [2.5, 1.4, 2.2], [3.9, 1.0, 2.0], [5.2, .62, 1.8]].forEach(([y, r, h], i) => S.tube([0, y, 0], [0, y + h, 0], r, 0, 7, c(['#23573f', '#2b6647', '#337550', '#3d8459'][i]))); return S.o; },
        tuft() { const S = shape(); for (let i = 0; i < 5; i++) { const a = i * 1.256, C = Math.cos(a) * .3, Z = Math.sin(a) * .3; S.tri([C * .4 - .07, 0, Z * .4], [C * .4 + .07, 0, Z * .4 + .05], [C * 1.7, .75 + i * .06, Z * 1.7], c(i % 2 ? '#a6d64c' : '#86c440')); } return S.o; },
        hut() { const S = shape(); S.box(0, 1.1, 0, 4.4, 2.2, 3.2, c('#d98a4e')).box(0, .35, 0, 4.5, .7, 3.3, c('#7a3d2a')).box(.6, .95, 1.62, .9, 1.7, .05, c('#235a6b')); const r = c('#c9a24f'), r2 = c('#b08a3c'); S.quad([-2.8, 2, 2.2], [2.8, 2, 2.2], [1.9, 3.7, 0], [-1.9, 3.7, 0], r).quad([2.8, 2, -2.2], [-2.8, 2, -2.2], [-1.9, 3.7, 0], [1.9, 3.7, 0], r2).tri([-2.8, 2, -2.2], [-2.8, 2, 2.2], [-1.9, 3.7, 0], r2).tri([2.8, 2, 2.2], [2.8, 2, -2.2], [1.9, 3.7, 0], r); return S.o; },
        boat() { const S = shape(), a = c('#d63c26'), b = c('#1f5fa8'), w = c('#f2efe6'); const P = [[-4.2, 1.5, 0], [-2, .7, 1.1], [2, .7, 1.1], [4.4, 1.7, 0], [2, .7, -1.1], [-2, .7, -1.1]], B = [[-3, 0, 0], [-1.6, -.2, .5], [1.6, -.2, .5], [3, 0, 0], [1.6, -.2, -.5], [-1.6, -.2, -.5]]; for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; S.quad(P[i], P[j], B[j], B[i], i % 2 ? a : b, 9); } S.quad(P[0], P[1], P[2], P[3], w, 9).quad(P[0], P[3], P[4], P[5], w, 9).tube([.3, .6, 0], [.3, 4.4, 0], .07, .05, 5, c('#6b4a30'), 9).tri([.35, 4.2, 0], [.35, 1.3, 0], [2.9, 1.5, .4], c('#ffc21a'), 9); return S.o; },
        stone() { const S = shape(), w = c('#f5f6f3'), y = c('#ffc21a'); S.box(0, .45, 0, .62, .9, .24, w).box(0, 1.0, 0, .62, .2, .24, y).tube([0, 1.1, -.12], [0, 1.1, .12], .31, .31, 14, y).box(0, .62, .125, .4, .07, .01, c('#1c1d20')).box(0, .42, .125, .26, .16, .01, c('#1c1d20')); return S.o; },
        pole() { const S = shape(); S.tube([0, 0, 0], [0, 7.4, 0], .12, .09, 5, c('#a9aaa6')).box(0, 6.9, 0, 1.7, .1, .1, c('#6b6c69')).box(-.7, 7.05, 0, .08, .2, .08, c('#e9ece8')).box(.7, 7.05, 0, .08, .2, .08, c('#e9ece8')); return S.o; },
        rock() { const S = shape(); S.ball([0, .3, 0], .9, 6, 4, c('#8b8178'), 0, [1.2, .7, 1], .3); return S.o; },
        cairn() { const S = shape(); [[.55, .3], [.95, .24], [1.28, .19], [1.55, .14], [1.76, .1]].forEach(([y, r], i) => S.ball([(i % 2) * .06 - .03, y - .3, 0], r * 1.25, 6, 3, c(['#8d8378', '#a79c8f', '#7d746b', '#b3a99c', '#938a80'][i]), 0, [1.25, .62, 1], .12)); return S.o; },
        gate() { const S = shape(), g = c('#8b9296'); for (const x of [-5, 5]) S.tube([x, 0, 0], [x, 8.1, 0], .15, .13, 7, g, 7); S.box(0, 5.45, -.12, 10, .16, .16, g, 7).box(0, 7.85, -.12, 10, .16, .16, g, 7); return S.o; },
        flags() { const S = shape(), K = ['#2467c9', '#f7f8f5', '#d8321f', '#1f9a4d', '#ffc21a'].map(c); for (const x of [-4.6, 4.6]) S.tube([x, -1, 0], [x, 6.4, 0], .07, .05, 5, c('#7a5938'), 7); for (const [y0, z0] of [[6.2, 0], [5.6, .9]]) { let p; for (let i = 0; i <= 22; i++) { const t = i / 22, x = mix(-4.6, 4.6, t), y = y0 - 1.55 * (1 - (2 * t - 1) ** 2); if (p) S.quad([p[0] + .04, p[1], z0], [x - .04, y, z0], [x - .07, y - .42 - .05 * Math.sin(i * 2), z0 + .16], [p[0] + .01, p[1] - .42 - .05 * Math.cos(i), z0 + .16], K[i % 5], 7); p = [x, y]; } } return S.o; }
    };

    /* ---- buffers ---- */
    const FL = gl.FLOAT, buf = (d, u = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, u); return b; };
    const attr = (l, n, st, of, dv = 0) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, FL, false, st, of); gl.vertexAttribDivisor(l, dv); };
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const at = i => V0 + i * D;                                    /* where the rider stands at stop i */
    const scat = (n, a, b, u0, u1, side, s0, s1) => Array.from({ length: n }, () => { const s = side || (rnd() < .5 ? -1 : 1); return [s * mix(u0, u1, rnd() ** 1.6), mix(a, b, rnd()), mix(s0, s1, rnd()), rnd() * 6.28]; });
    const row = (a, b, st, u) => { const r = []; for (let v = a; v < b; v += st) r.push([u, v, 1, 0]); return r; };
    const green = tree.round(c('#5aa83f'), c('#458f38'), c('#6b4a35')), palash = tree.round(c('#f0531c'), c('#ff7a2b'), c('#5b4234')), autumn = tree.round(c('#d9903a'), c('#7c9a3f'), c('#5b4234'));
    const PROPS = [
        [tree.palm(), [...scat(34, 40, 330, 7.5, 60, -1, .75, 1.25), ...scat(46, 300, 560, 11, 90, 0, .7, 1.2)]],
        [tree.boat(), [[34, 92, 1.1, .5], [52, 128, 1.3, 2.4], [27, 158, 1, .2], [70, 190, 1.4, 1.1], [40, 215, 1.1, 2.8]]],
        [green, [...scat(40, 330, 570, 14, 110, 0, .8, 1.5), ...scat(26, 900, 1130, 12, 80, 0, .8, 1.4)]],
        [tree.tuft(), scat(620, 270, 560, 5.2, 34, 0, .7, 1.25)],
        [tree.hut(), [[-30, 392, 1, .5], [18, 408, 1, -1.2], [-20, 446, 1, .2], [15, 492, 1, -.6], [-26, 408, .9, 1]]],
        [tree.pole(), row(200, 620, 42, 6.2)],
        [tree.sal(), scat(250, 545, 860, 6.2, 80, 0, .8, 1.5)],
        [palash, scat(80, 560, 880, 6.6, 60, 0, .7, 1.25)],
        [autumn, scat(46, 870, 1130, 8, 70, 0, .7, 1.2)],
        [tree.pine(), [...scat(70, 930, 1140, 9, 90, 0, .8, 1.5), ...scat(420, 1120, 1450, 6.4, 90, 0, .9, 1.9), ...scat(22, 1450, 1520, 14, 80, -1, .5, .9)]],
        [tree.rock(), [...scat(60, 1430, 1800, 5.5, 70, 0, .4, 1.8), ...scat(30, 640, 1100, 5.5, 30, 0, .3, .8)]],
        [tree.cairn(), scat(26, 1500, 1700, 5, 14, -1, .7, 1.3)],
        [tree.stone(), [58, 176, 300, 420, 520, 660, 760, 860, 985, 1090, 1200, 1290, 1400, 1490, 1552].map(v => [-4.35, v, 1, .12])],
        [tree.gate(), [1, 2, 3, 4, 5].map(i => [0, at(i) - 128, 1, 0])],
        [tree.flags(), [[0, 1548, 1, 0], [0, 1566, 1, 0], [0, 1586, 1, 0]]]
    ].map(([g, I]) => { I.sort((a, b) => a[1] - b[1]); const vao = gl.createVertexArray(); gl.bindVertexArray(vao); buf(new Float32Array(g)); attr(0, 3, 28, 0); attr(1, 4, 28, 12); const ib = buf(new Float32Array(I.flat())); return { vao, ib, n: g.length / 7, vs: I.map(i => i[1]) }; });

    /* the land: a strip of the world that moves along in whole steps, so it never swims */
    const STEP = 4, ROWS = 100, US = [0, 2.7, 3.7, 5, 7, 10, 14, 19, 25, 33, 43, 56, 73, 95, 125, 165, 220, 300], cols = [...US.slice(1).reverse().map(x => -x), ...US];
    const lv = [], li = []; for (let r = 0; r < ROWS; r++) for (const u of cols) lv.push(u, r * STEP); for (let r = 0; r < ROWS - 1; r++) for (let k = 0; k < cols.length - 1; k++) { const a = r * cols.length + k, b = a + cols.length; li.push(a, a + 1, b, b, a + 1, b + 1); }
    const landVao = gl.createVertexArray(); gl.bindVertexArray(landVao); buf(new Float32Array(lv)); attr(0, 2, 8, 0); { const b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(li), gl.STATIC_DRAW); }
    const skyVao = gl.createVertexArray(); gl.bindVertexArray(skyVao); buf(new Float32Array([-1, -1, 3, -1, -1, 3])); attr(0, 2, 8, 0);

    /* the peaks around Gurudongmar */
    const pk = []; { const base = 14, Zc = -(at(5)); [[-330, 560, 128, 210], [-190, 640, 150, 190], [-78, 610, 118, 150], [66, 640, 140, 165], [178, 580, 112, 150], [300, 620, 158, 215], [-460, 480, 105, 200], [430, 520, 120, 200], [-20, 760, 96, 190], [-255, 470, 74, 120], [130, 480, 62, 110], [-130, 480, 58, 105], [245, 470, 70, 110]].forEach(([x, z, h, r], m) => {
        const n = 11, R = 6, p = (i, j) => { i %= n; const t = i / n * 6.283, k = j / R, jit = 1 + .34 * Math.sin(i * 5.1 + m * 3.3) * (1 - k * .5) + .14 * Math.sin(j * 4.7 + i * 2.9 + m); const rr = r * (1 - k) ** 1.12 * jit; return [x + Math.cos(t) * rr + k * 9 * Math.sin(m * 2), base + h * (k + .05 * Math.sin(i * 3.7 + j * 2.1 + m) * (k < 1)), Zc - z + Math.sin(t) * rr]; };
        for (let i = 0; i < n; i++) for (let j = 0; j < R; j++) { const a = p(i, j), b = p(i + 1, j), cc = p(i + 1, j + 1), d = p(i, j + 1); pk.push(...a, ...b, ...cc, ...a, ...cc, ...d); } }); }
    const peakVao = gl.createVertexArray(); gl.bindVertexArray(peakVao); buf(new Float32Array(pk)); attr(0, 3, 12, 0);

    /* riders: 604 others. Ronin colours. */
    const PAINT = ['#f0531c', '#1d1e22', '#8f979e', '#2459a8', '#a51d24', '#d9dcd8', '#f0531c', '#3a3f45'].map(hex), PACK = 96;
    const bikes = [1, 0].map(q => { const g = bikeShape(q), vao = gl.createVertexArray(); gl.bindVertexArray(vao); buf(new Float32Array(g)); attr(0, 3, 28, 0); attr(1, 4, 28, 12); const ib = buf(new Float32Array((q ? 1 : PACK) * 7), gl.DYNAMIC_DRAW); attr(2, 4, 28, 0, 1); attr(3, 3, 28, 16, 1); return { vao, ib, n: g.length / 7 }; });
    const glowVao = gl.createVertexArray(); gl.bindVertexArray(glowVao); gl.bindBuffer(gl.ARRAY_BUFFER, bikes[1].ib); attr(2, 4, 28, 0);
    const packData = new Float32Array(PACK * 7), packSeed = Array.from({ length: PACK }, () => rnd());

    /* the writing: words painted on the road, and the green boards over it */
    const tex = cv => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const e = gl.getExtension('EXT_texture_filter_anisotropic'); if (e) gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); return t; };
    const FONT = 'Anek, "Arial Narrow", sans-serif', WORDS = [['RWB', 40, 15], ['EXPLORE', 250, 24], ['EVOLVE', 850, 22], ['INSPIRE', 1385, 24]];
    let wordTex, boardTex;
    function writing() {
        const w = document.createElement('canvas'); w.width = 1024; w.height = 1024; let x = w.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 1024, 1024); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
        WORDS.forEach(([t], i) => { x.save(); x.font = `800 300px ${FONT}`; const m = x.measureText(t); const H = m.actualBoundingBoxAscent; x.translate(512, i * 256 + 244); x.scale(990 / m.width, 230 / H); x.fillText(t, 0, 0); x.restore(); });
        wordTex = tex(w);
        const b = document.createElement('canvas'); b.width = 1024; b.height = 1280; x = b.getContext('2d');
        stops.slice(1).forEach((s, i) => { const y = i * 256; x.fillStyle = '#0a6b3c'; x.fillRect(0, y, 1024, 256); x.strokeStyle = '#fff'; x.lineWidth = 7; x.beginPath(); x.roundRect(14, y + 14, 996, 228, 26); x.stroke(); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.textAlign = 'left';
            const fit = (t, f, px, X, Y, W) => { x.font = `${f} ${px}px "Anek BN", ${FONT}`; const m = x.measureText(t).width; if (m > W) x.font = `${f} ${px * W / m | 0}px "Anek BN", ${FONT}`; x.fillText(t, X, Y); };
            fit(s.dataset.bn, 700, 88, 56, y + 84, 560); fit(s.dataset.place, 700, 92, 56, y + 182, 510); x.textAlign = 'right'; fit(s.dataset.ftText, 700, 80, 836, y + 186, 215);
            x.lineWidth = 20; x.lineCap = 'round'; x.lineJoin = 'round'; x.beginPath(); x.moveTo(920, y + 196); x.lineTo(920, y + 66); x.moveTo(876, y + 110); x.lineTo(920, y + 64); x.lineTo(964, y + 110); x.stroke(); });
        boardTex = tex(b);
    }
    const bd = []; [1, 2, 3, 4, 5].forEach((s, i) => { const v = at(s) - 128 - .05, x0 = -4.7, x1 = 4.7, y0 = 5.45, y1 = 7.8, t0 = i / 5, t1 = (i + 1) / 5; bd.push(x0, y0, v, 0, t1, x1, y0, v, 1, t1, x1, y1, v, 1, t0, x0, y0, v, 0, t1, x1, y1, v, 1, t0, x0, y1, v, 0, t0); });
    const boardVao = gl.createVertexArray(); gl.bindVertexArray(boardVao); buf(new Float32Array(bd)); attr(0, 3, 20, 0); attr(1, 2, 20, 12);
    gl.bindVertexArray(null);

    /* ---- camera ---- */
    const cx = v => ss(70, 420, v) * (1 - ss(1330, 1560, v)) * (17 * Math.sin(v * .0105) + 7 * Math.sin(v * .021 + 1.3));
    const cy = v => 26 * ss(720, 1400, v) + 2.2 * Math.sin(v * .017) * ss(180, 420, v) * (1 - ss(1300, 1500, v));
    const mul = (a, b) => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; };
    const inv = m => { const [a, b, c2, d, e, f, g, h, i, j, k, l, mm, n, o, p] = m, A = a * f - b * e, B = a * g - c2 * e, C = a * h - d * e, DD = b * g - c2 * f, E = b * h - d * f, F = c2 * h - d * g, G = i * n - j * mm, H = i * o - k * mm, I = i * p - l * mm, J = j * o - k * n, K = j * p - l * n, L = k * p - l * o, z = 1 / (A * L - B * K + C * J + DD * I - E * H + F * G);
        return new Float32Array([(f * L - g * K + h * J) * z, (c2 * K - b * L - d * J) * z, (n * F - o * E + p * DD) * z, (k * E - j * F - l * DD) * z, (g * I - e * L - h * H) * z, (a * L - c2 * I + d * H) * z, (o * C - mm * F - p * B) * z, (i * F - k * C + l * B) * z, (e * K - f * I + h * G) * z, (b * I - a * K - d * G) * z, (mm * E - n * C + p * A) * z, (j * C - i * E - l * A) * z, (f * H - e * J - g * G) * z, (a * J - b * H + c2 * G) * z, (n * B - mm * DD - o * A) * z, (i * DD - j * B + k * A) * z]); };
    const look = (e, t, roll) => { let z = e.map((x, i) => x - t[i]); let l = Math.hypot(...z); z = z.map(x => x / l); const up = [Math.sin(roll), Math.cos(roll), 0]; let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]]; l = Math.hypot(...x); x = x.map(v => v / l); const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
        const d = a => -(a[0] * e[0] + a[1] * e[1] + a[2] * e[2]); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]); };

    let W = 0, H = 0, q = 1, sizeKey = '';
    const lite = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
    let scale = lite ? 1.25 : 1.75;
    const resize = () => { const r = canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, scale), w = Math.round(r.width * d), h = Math.round(r.height * d), k = w + 'x' + h; if (k === sizeKey || !w) return; sizeKey = k; W = canvas.width = w; H = canvas.height = h; q = w / h; };

    const flat = {}; for (const [k, v] of Object.entries({ uG1: COL.g1, uG2: COL.g2, uWat: COL.water, uRoad: COL.road })) flat[k] = new Float32Array(v.flat());
    for (const o of [pLand, pProp, pBoard, pBike, pGlow, pPeak, pSky]) { gl.useProgram(o.p); for (const k in LAND) if (o.u[k]) gl.uniform1fv(o.u[k], LAND[k]); for (const k in flat) if (o.u[k]) gl.uniform3fv(o.u[k], flat[k]); if (o.u.uWord) gl.uniform4fv(o.u.uWord, WORDS.flatMap(([, v, l], i) => [v, l, i, i ? 0 : 1.05])); if (o.u.uTex) gl.uniform1i(o.u.uTex, 0); }
    gl.enable(gl.DEPTH_TEST);

    function draw(t, hazy) {           /* t: 0..5, which stop we are at */
        resize(); if (!W || !wordTex) return;
        const i = Math.min(N - 2, Math.floor(clamp(t, 0, N - 1))), f = ss(.3, .72, t - i), C = k => COL[k][i].map((x, j) => mix(x, COL[k][i + 1][j], f)), M = k => mix(NUM[k][i], NUM[k][i + 1], f);
        const vb = V0 + t * D, wide = clamp((q - .8) / .8), ub = -.9, dist = mix(5.0, 5.6, wide);
        const vc = vb - dist, vt = vb + 17, sway = (cx(vb + 9) - 2 * cx(vb) + cx(vb - 9)) / 81;
        const eye = [cx(vc) + ub * .8 + .28, cy(vc) + 2.12, -vc], tgt = [cx(vt) + ub * .2, cy(vt) + 1.0, -vt];
        const fov = mix(1.03, .8, wide), g = 1 / Math.tan(fov / 2), near = .3, farr = 1700;
        /* wide screens: words on the left, rider on the right third */
        const P = new Float32Array([g / q, 0, 0, 0, 0, g, 0, 0, -mix(0, .36, wide), mix(.13, .16, wide), (farr + near) / (near - farr), -1, 0, 0, 2 * farr * near / (near - farr), 0]);
        const VP = mul(P, look(eye, tgt, sway * 2.2)), night = M('night'), el = M('sunEl'), az = M('sunAz'), sd = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
        gl.viewport(0, 0, W, H); gl.clear(gl.DEPTH_BUFFER_BIT);
        const top = C('top'), hor = C('hor'), sun = C('sun'), ray = C('ray'), amb = C('amb'), fog = M('fog');
        const use = o => { gl.useProgram(o.p); const u = o.u; gl.uniformMatrix4fv(u.uVP, false, VP); u.uCam && gl.uniform3fv(u.uCam, eye); u.uTop && gl.uniform3fv(u.uTop, top); u.uHor && gl.uniform3fv(u.uHor, hor); u.uSun && gl.uniform3fv(u.uSun, sun); u.uRay && gl.uniform3fv(u.uRay, ray); u.uAmb && gl.uniform3fv(u.uAmb, amb); u.uSunDir && gl.uniform3fv(u.uSunDir, sd); u.uFog && gl.uniform1f(u.uFog, fog); u.uNight && gl.uniform1f(u.uNight, night); u.uHaze && gl.uniform1f(u.uHaze, hazy * (1 - wide)); u.uHazeX && gl.uniform1f(u.uHazeX, hazy * wide); u.uDark && gl.uniform1f(u.uDark, wide * ss(2.5, 2.8, t) * (1 - ss(4.3, 4.6, t))); u.uBike && gl.uniform1f(u.uBike, vb); u.uBikeU && gl.uniform1f(u.uBikeU, ub); u.uRes && gl.uniform2f(u.uRes, W, H); return u; };
        /* riders */
        const lean = clamp(-sway * 26, -.3, .3), S = 445 * ss(.5, 1.55, t) - 26 * ss(2.4, 3.1, t);
        gl.bindBuffer(gl.ARRAY_BUFFER, bikes[0].ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array([ub, vb, lean, 0, ...PAINT[0]]));
        let n = 0; for (let k = 0; k < PACK; k++) { const r = packSeed[k], d = -12 - k * 4.1 + (r - .5) * 2.4 + S; if (d < -9 || d > fog * 1.9 || d > 330) continue; const mg = ss(6, 26, d), v = vb + d, s2 = (cx(v + 9) - 2 * cx(v) + cx(v - 9)) / 81;
            packData.set([mix(k % 2 ? 1.0 : 2.35, k % 2 ? -.45 : -2.1, mg) + (r - .5) * .3, v, clamp(-s2 * 26, -.3, .3), r > .5 ? 1 : 0, ...PAINT[(r * 97 | 0) % PAINT.length]], n++ * 7); }
        gl.bindBuffer(gl.ARRAY_BUFFER, bikes[1].ib); if (n) gl.bufferSubData(gl.ARRAY_BUFFER, 0, packData, 0, n * 7);
        gl.activeTexture(gl.TEXTURE0);
        for (const [o, b, m] of [[pBike, bikes[0], 1], [pBike, bikes[1], n]]) if (m) { use(o); gl.bindVertexArray(b.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, b.n, m); }
        /* land, then trees that are in view */
        let u = use(pLand); const off = Math.floor((vc - 6) / STEP) * STEP; gl.uniform1f(u.uOff, off); gl.bindTexture(gl.TEXTURE_2D, wordTex); gl.bindVertexArray(landVao); gl.drawElements(gl.TRIANGLES, li.length, gl.UNSIGNED_SHORT, 0);
        use(pProp); const vEnd = vb + Math.min(fog * 2.1, ROWS * STEP - 20);
        for (const o of PROPS) { let a = 0, b = o.vs.length; while (a < b && o.vs[a] < vc - 7) a++; while (b > a && o.vs[b - 1] > vEnd) b--; if (b <= a) continue; gl.bindVertexArray(o.vao); gl.bindBuffer(gl.ARRAY_BUFFER, o.ib); attr(2, 4, 16, a * 16, 1); gl.drawArraysInstanced(gl.TRIANGLES, 0, o.n, b - a); }
        if (t > .25) { u = use(pBoard); gl.bindTexture(gl.TEXTURE_2D, boardTex); gl.bindVertexArray(boardVao); gl.enable(gl.CULL_FACE); gl.drawArrays(gl.TRIANGLES, 0, 30); gl.disable(gl.CULL_FACE); }
        if (t > 2.6) { u = use(pPeak); gl.uniform1f(u.uPk, mix(1, .06, ss(2.7, 4.9, t))); gl.bindVertexArray(peakVao); gl.drawArrays(gl.TRIANGLES, 0, pk.length / 3); }
        u = use(pSky); gl.uniformMatrix4fv(u.uInv, false, inv(VP)); gl.uniform1f(u.uSunR, M('sunR')); gl.depthFunc(gl.LEQUAL); gl.bindVertexArray(skyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthFunc(gl.LESS);
        if (night > .1 && n) { use(pGlow); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.bindVertexArray(glowVao); gl.drawArrays(gl.POINTS, 0, n); gl.depthMask(true); gl.disable(gl.BLEND); }
        gl.bindVertexArray(null);
    }

    /* ---- the words: they roll in and out like the drum of an odometer, turned by the scroll ---- */
    const HOLD = .24, km = ride.querySelector('.stone'), kmN = km.querySelector('.dig'), kmP = km.querySelector('.pl'), FT = stops.map(s => +s.dataset.ft);
    let place = -1, digits = '';
    const drums = Array.from({ length: 5 }, () => { const d = document.createElement('span'); d.className = 'drum'; d.innerHTML = '<i>' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].join('<br>') + '</i>'; kmN.append(d); return d; });
    function words(t) {
        let near = 1;
        stops.forEach((s, i) => { const d = t - i, a = Math.max(0, Math.abs(d) - HOLD) * Math.sign(d); near = Math.min(near, Math.abs(d)); const on = Math.abs(a) < .2; if (s.classList.contains('on') !== on) { s.classList.toggle('on', on); } if (!on) return;
            const ang = a * 430; s.style.transform = calm ? '' : `translateZ(-34vh) rotateX(${ang.toFixed(2)}deg) translateZ(34vh)`; s.style.opacity = clamp(1.15 - Math.abs(a) * 6.4).toFixed(3); s.style.pointerEvents = Math.abs(a) < .06 ? 'auto' : 'none'; });
        const p = Math.round(clamp(t, 0, N - 1)); if (p !== place) { place = p; kmP.innerHTML = `<b lang="bn">${stops[p].dataset.bn}</b>${stops[p].dataset.place}`; ride.dataset.ink = stops[p].dataset.ink; document.documentElement.dataset.ink = scrollY < ride.offsetHeight ? stops[p].dataset.ink : ''; }
        const i = Math.min(N - 2, Math.floor(clamp(t, 0, N - 1))), f = ss(.1, .9, t - i), ft = mix(FT[i], FT[i + 1], f); let carry = 0;
        for (let k = 4; k >= 0; k--) { const pw = 10 ** (4 - k), raw = ft / pw, dg = k === 4 ? raw % 10 : Math.floor(raw) % 10 + (carry > 9 ? carry - 9 : 0); carry = dg; drums[k].firstChild.style.transform = `translateY(${(-dg / 11 * 100).toFixed(2)}%)`; drums[k].style.opacity = raw >= 1 || k === 4 ? 1 : .22; }
        return 1 - ss(HOLD, HOLD + .16, near);
    }

    /* ---- run only when something moves ---- */
    let cur = 0, intro = calm ? 0 : 1, raf = 0, last = 0, slow = 0, inView = true;
    const goal = () => { const r = ride.getBoundingClientRect(), span = r.height - innerHeight; let t = clamp(-r.top / span) * (N - 1); return calm ? Math.round(t) : t; };
    function frame(now) {
        const dt = Math.min(64, now - last || 16); last = now; const g = goal();
        cur += (g - cur) * (calm ? 1 : 1 - Math.exp(-dt / 95)); if (Math.abs(g - cur) < .0004) cur = g;
        if (intro > 0) intro = Math.max(0, intro - dt / 1900);
        const e = intro ** 3, hz = words(cur); draw(cur - e * .16, hz);
        slow = mix(slow, dt, .08); if (slow > 30 && scale > .8 && intro === 0) { scale *= .82; slow = 18; sizeKey = ''; }
        raf = inView && !document.hidden && (cur !== g || intro > 0) ? requestAnimationFrame(frame) : 0;
    }
    const wake = () => { if (!raf && inView) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    addEventListener('scroll', wake, { passive: true }); addEventListener('resize', () => { sizeKey = ''; wake(); }); document.addEventListener('visibilitychange', wake);
    new IntersectionObserver(es => { inView = es[0].isIntersecting; document.documentElement.classList.toggle('on-ride', inView); if (inView) wake(); else document.documentElement.dataset.ink = ''; }, { rootMargin: '0px 0px -60px 0px' }).observe(ride);
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); document.documentElement.classList.remove('has-ride'); document.documentElement.classList.add('no-ride'); });
    /* a link inside a stop reached with the keyboard brings its stop into view */
    ride.addEventListener('focusin', e => { const i = stops.indexOf(e.target.closest('.stop')); if (i >= 0 && Math.abs(goal() - i) > HOLD) scrollTo(0, ride.offsetTop + i / (N - 1) * (ride.offsetHeight - innerHeight)); });
    const ready = () => { writing(); wake(); requestAnimationFrame(() => canvas.classList.add('in')); };
    Promise.race([Promise.all([document.fonts.load('800 40px Anek'), document.fonts.load('700 40px "Anek BN"', stops.map(s => s.dataset.bn).join(''))]), new Promise(r => setTimeout(r, 1800))]).then(ready, ready);
    window.__ride = { draw: t => { cur = t; draw(t, words(t)); }, stops: N };       /* for the screenshots in testing */
})();
