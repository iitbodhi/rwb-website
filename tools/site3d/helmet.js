/* The RWB helmet: loads assets/3d/helmet.bin (made by tools/helmet/build.py) and gives each part its material */
import * as T from 'three';

/* photo-studio light: white room, long soft boxes, black flags between them so gloss has something to reflect */
export function studio(renderer) {
    const s = new T.Scene(), box = (w, h, x, y, z, v) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(v, v, v), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    s.add(new T.Mesh(new T.SphereGeometry(20, 24, 16), new T.MeshBasicMaterial({ color: new T.Color(.13, .132, .138), side: T.BackSide })));
    box(9, 4, 0, 10, -1, 6); box(2.4, 13, -10, 2.5, 4, 9); box(1.1, 13, 9.5, 2, 6.5, 8); box(5, 9, 11, 3, -7, 3.2); box(5, 9, -10, 3, -8, 2.6);
    box(7, 7, 0, 1, 14, .05); box(4, 10, -7, 0, 11, .02); box(4, 10, 6.4, 0, 11.4, .02); box(16, 16, 0, -11, 0, .55);
    const p = new T.PMREMGenerator(renderer), t = p.fromScene(s, .012).texture; p.dispose(); return t;
}
export async function loadHelmet(url, mark) {
    const b = await new Response((await fetch(url)).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), hl = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, hl)));
    let o = 4 + hl; const geo = {};
    for (const p of head.parts) {
        const g = new T.BufferGeometry(), pos = new Int16Array(b, o, p.v * 4); o += p.v * 8;
        const nb = new Uint8Array(b, o, p.v * 4); o += p.v * 4; const idx = new Uint16Array(b, o, p.i); o += p.i * 2; o += -o & 3 && (4 - ((p.i * 2) % 4)) % 4;
        const P = new Float32Array(p.v * 3), N = new Float32Array(p.v * 3), A = new Float32Array(p.v);
        for (let i = 0; i < p.v; i++) { for (let k = 0; k < 3; k++) { P[i * 3 + k] = pos[i * 4 + k] / 12000; N[i * 3 + k] = (nb[i * 4 + k] << 24 >> 24) / 127; } A[i] = nb[i * 4 + 3] / 255; }
        g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setAttribute('ao', new T.BufferAttribute(A, 1)); g.setIndex(new T.BufferAttribute(idx, 1)); geo[p.name] = g;
    }
    /* corner shadow + painted lines, straight in the material */
    const paint = (m, body = '') => { m.onBeforeCompile = s => { s.uniforms.uMark = { value: mark };
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float ao;varying float vAo;varying vec3 vP;varying vec3 vNo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAo=ao;vP=position;vNo=normal;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAo;varying vec3 vP;varying vec3 vNo;uniform sampler2D uMark;').replace('#include <color_fragment>', `#include <color_fragment>\nfloat inkR=-1.;float seam=0.;${body}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif(inkR>=0.)roughnessFactor=inkR;')
            .replace('#include <aomap_fragment>', 'float aoK=mix(.12,1.,vAo);reflectedLight.indirectDiffuse*=aoK;reflectedLight.indirectSpecular*=mix(aoK*aoK,1.,.12)*(1.-.9*seam);\n#ifdef USE_CLEARCOAT\nclearcoatSpecularIndirect*=mix(aoK*aoK,1.,.12)*(1.-.96*seam);\n#endif'); }; return m; };
    const M = {
        shell: paint(new T.MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: .42, metalness: .15, clearcoat: 1, clearcoatRoughness: .035, envMapIntensity: 1.0 }), `
float ax=abs(vP.x);float aw=fwidth(vP.y)+fwidth(vP.z)+.0015;
float e1=vP.y-(.445+.30*vP.z*.0+.10*smoothstep(.2,-.9,vP.z));float side=smoothstep(.36,.44,ax);
float st=(1.-smoothstep(.013-aw*.5,.013+aw*.5,abs(e1)))*smoothstep(.62,.30,vP.z)*smoothstep(-.88,-.62,vP.z)*smoothstep(.30,.34,ax);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.16,.01),st);
float g2=(1.-smoothstep(.006-aw*.4,.006+aw*.4,abs(e1-.045)))*smoothstep(.36,.2,vP.z)*smoothstep(-.80,-.5,vP.z)*smoothstep(.30,.34,ax);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.35),g2);

#define LN(f,w) (1.-smoothstep(w*.55,w+aw,abs(f)))
float gl=LN(ax-(.33+.12*vP.z),.004)*smoothstep(.42,.5,vP.y)*smoothstep(-.8,-.55,vP.z);
gl=max(gl,LN(vP.y+.345-.16*(vP.z-.3),.004)*smoothstep(.45,.5,ax)*smoothstep(.62,.5,vP.z)*smoothstep(-.9,-.7,vP.z));
diffuseColor.rgb*=1.-.0*gl;if(gl>.35)inkR=.9;
if(ax>.3&&vNo.x*vP.x>0.){vec2 uv=vec2((vP.x>0.?-1.:1.)*(vP.z+.24)/.84+.5,(vP.y+.13)/.21+.5);if(uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.){float a=texture2D(uMark,uv).r;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.92),smoothstep(.35,.65,a));}}
seam=gl;`),
        visor: paint(new T.MeshPhysicalMaterial({ color: 0xff5a00, roughness: .03, metalness: .95, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: .68, emissive: 0xff4400, emissiveIntensity: .3 }), 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.38,.02),smoothstep(-.15,.4,vP.y)*.7);'),
        liner: paint(new T.MeshStandardMaterial({ color: 0x3a3b3e, roughness: .95, envMapIntensity: .8 }), 'float q=step(.5,fract((vP.y+vP.z*.5)*42.));diffuseColor.rgb*=.86+.14*q;'),
        trim: paint(new T.MeshStandardMaterial({ color: 0x101011, roughness: .62, envMapIntensity: .9 })),
        hard: paint(new T.MeshPhysicalMaterial({ color: 0x1a1b1d, roughness: .34, metalness: .55, clearcoat: .35, clearcoatRoughness: .25 }), 'if(abs(vP.x)>.55){float r=length(vP.yz-vec2(.10,.10));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.17,.01),step(.047,r)*step(r,.060));}')
    };
    const root = new T.Group(), part = {}; for (const k in geo) { part[k] = new T.Mesh(geo[k], M[k]); root.add(part[k]); } root.userData = { part, M }; return root;
}
/* the RWB letters from the club emblem, as a mask */
export const loadMark = url => new Promise(r => new T.TextureLoader().load(url, t => { t.anisotropy = 8; t.generateMipmaps = true; r(t); }));
