"""The Christmas easter egg (Santa falls off his bike), rendered in Blender with the models of santa3d.py:
python3 topple3d.py <fall|gifts|gold> <out folder> <barlow-condensed .ttf> [frame numbers]"""
import sys, os
WHAT, OUT, FONT = sys.argv[1:4]; FRAMES = [int(a) for a in sys.argv[4:]]
here = os.path.dirname(os.path.abspath(__file__)); src = open(os.path.join(here, 'santa3d.py')).read(); sys.argv = ['x', WHAT, OUT]
exec(src[:src.index('# ---- light, camera, render')].split('def deer(')[0].replace('        # sack of presents on the back seat', '        return\n        # sack'))
mat('snow', 'f7fbff', .8, 0, 0, .5); mat('truegold', 'ffbe3a', .17, 1)
FPS, NF = 18, 66
clamp = lambda v, a=0, b=1: max(a, min(b, v)); ease = lambda v: (lambda k: k * k * (3 - 2 * k))(clamp(v)); mix = lambda a, b, k: a + (b - a) * k
def mixv(a, b, k): return tuple(mix(x, y, k) for x, y in zip(a, b))

SIT = dict(la=((.42, .5, .4), (.7, .44, .31)), ra=((.42, -.5, .4), (.7, -.44, .31)), lk=(.5, .34, -.1), rk=(.5, -.34, -.1), lf=(.34, .33, -.72), rf=(.34, -.33, -.72))      # as on the bike
STAR = dict(la=((.1, .72, .8), (.25, 1.1, 1.0)), ra=((.1, -.72, .8), (.25, -1.1, 1.0)), lk=(.3, .4, -.42), rk=(.36, -.42, -.3), lf=(.12, .55, -.95), rf=(.6, -.6, -.75))
DIVE = dict(la=((.3, .5, 1.0), (.2, .4, 1.4)), ra=((.3, -.5, 1.0), (.2, -.4, 1.4)), lk=(.22, .22, -.5), rk=(.22, -.22, -.5), lf=(.1, .26, -1.02), rf=(.1, -.26, -1.02))
FLOOR = dict(la=((.1, .55, .3), (.02, .62, -.08)), ra=((.5, -.62, .62), (.98, -.66, 1.22)), lk=(.55, .3, .02), rk=(.55, -.3, .02), lf=(1.08, .36, -.1), rf=(1.08, -.36, -.1))   # sitting in the snow, one hand up
def blend(a, b, k): return {n: (tuple(mixv(x, y, k) for x, y in zip(a[n], b[n])) if n in ('la', 'ra') else mixv(a[n], b[n], k)) for n in a}
def santa(p, t, look=-.75, lean=.1, snowy=0, thumb=False):   # hips at the origin
    torso(lean)
    arm((.04, .34, .62), *p['la']); arm((.04, -.34, .62), *p['ra'])
    if thumb: h = V(p['ra'][1]); d = (h - V(p['ra'][0])).normalized(); ball(h + d * .2, (.15, .1, .17), 'green', 18); tube([h + d * .14, h + d * .2 + V((-.2, 0, .06))], [.06, .05], 'green', 12)   # an open mitten
    for s, k, f in ((1, V(p['lk']), V(p['lf'])), (-1, V(p['rk']), V(p['rf']))):
        d = (f - k).normalized(); m = k + (f - k) * .42; toe = V((d.z, 0, -d.x)) * -1; toe = toe if toe.length > .1 else V((1, 0, 0)); toe.normalize()
        tube([(.02, s * .2, 0), k, m], [.2, .17, .13], 'red'); tube([m, f], [.125, .115], 'black'); tube([f + d * .03, f + d * .03 + toe * .24], [.105, .088], 'black')
        a = d.cross(V((0, 1, 0))).normalized(); furline([m + (V((0, 1, 0)) * cos(q) + a * sin(q)) * .12 for q in [i * pi / 5 for i in range(10)]], .055)
    with at((.14, 0, 1.02)):
        head(t, look)
        if snowy > 0:
            for x, y, z, r in ((-.02, 0, .47, .17), (.1, -.12, .37, .11), (-.2, .05, .55, .13), (.1, .13, .38, .1)): ball((x, y, z), r * snowy, 'snow', 16)
def pile_(x, y, w, h, seed=0):   # a heap of snow
    for i in range(9): a = i * 2.4 + seed; q = w * (i / 9) ** .6; ball((x + q * cos(a), y + q * sin(a) * .7, h * .12), (w * (.52 - .03 * i), w * (.5 - .03 * i), h * (1.0 - .085 * i)), 'snow', 20)

import random; random.seed(11); COL = [('green', 'gold'), ('orange', 'white'), ('blue', 'white'), ('red', 'gold')]
GIFTS = [dict(t0=.42 + i * .035, vx=-1.5 + 4.1 * ((i * 7) % 11) / 10, y=random.uniform(-.55, .5), vz=random.uniform(2.2, 4.3), s=random.uniform(.2, .32), c=COL[i % 4], w=random.uniform(-7, 7)) for i in range(11)]
def fall(u):
    G = 9.0; k = ease((u - .3) / .62)            # the bike goes down on its side, towards us, and slides
    wob = .2 * sin(u * 24) * clamp(u / .1) * (1 - k); sl = 1.0 * (1 - (1 - clamp((u - .3) / 1.1)) ** 2)
    with at((.15 + sl * .5 - .5 * k, -.1 * k, .1 * k), rz=-.42 * k, rx=wob + 1.32 * k): bike((u * 1.1 if u < .8 else .88) % 1 * (1 - .0))
    if u > .55: pile_(1.0 + sl * .5, .35, .5 * ease((u - .55) / .4), .3 * ease((u - .55) / .4), 1)     # snow ploughed up by the front wheel
    # the sack and its presents
    b = clamp((u - .38) / .95); x, z = mix(-.95, -1.85, b), 1.65 + 4.4 * b * .95 - .5 * 10.6 * (b * .95) ** 2; z = max(.42, z) if b < 1 else .42
    with at((x, .25 * b, z), ry=-1.75 * ease(b)):
        q = 1 - .3 * ease((b - .3) * 2); tube([(0, 0, -.42), (0, 0, -.18), (0, 0, .15), (.05, 0, .42)], [.34, .46 * q + .06, .4 * q, .22], 'sack', 26); ring((.05, 0, .44), .21, .035, 'gold', 'z')
    for g in GIFTS:
        e = u - g['t0']
        if e < 0: continue
        T0 = (g['vz'] + (g['vz'] ** 2 + 2 * G * 1.5) ** .5) / G; r = g['s'] / 2
        if e < T0: X, Z, A = -.9 + g['vx'] * e, 1.7 + g['vz'] * e - .5 * G * e * e, g['w'] * e
        else:   # one small bounce, then it stays
            f = min(e - T0, .4); X, Z, A = -.9 + g['vx'] * (T0 + f * .5), r + .9 * f - .5 * 4.5 * f * f * 1.0, round(g['w'] * T0 / (pi / 2)) * pi / 2 * ease(f / .3) + g['w'] * T0 * (1 - ease(f / .3))
        gift((X, g['y'], max(r, Z)), g['s'], *g['c'], g['y'] * 1.5, A)
    # Santa: over the handlebar, one and a half somersaults, head first into the snow, legs kicking; then he sits up and waves
    L = 2.75
    if u < .42: P, pos, ry, lean, look = SIT, (.0, wob * -1.1, 1.24 + .04 * sin(u * 30)), .12 * clamp(u / .4), .14, -.75
    elif u < 1.32:
        e = u - .42; q = e / .9; vz = (.62 - 1.24 + .5 * G * .81) / .9
        P = blend(SIT, STAR, ease(q * 3)) if q < .6 else blend(STAR, DIVE, ease((q - .6) / .4)); pos = (mix(0, L, q), -.12 * q, 1.24 + vz * e - .5 * G * e * e); ry, lean, look = .12 + (3 * pi - .12) * (q * .8 + .2 * ease(q)), .1, -.75
    elif u < 2.18:
        e = u - 1.32; P = {**DIVE}; a = .34 * sin(e * 25); c = .34 * sin(e * 25 + 2.3)
        P.update(lk=(.24 + a * .55, .22, -.48), lf=(.1 + a * 1.5, .27, -1.0), rk=(.24 + c * .55, -.22, -.48), rf=(.1 + c * 1.5, -.27, -1.0)); pos = (L, -.12, .62 - .16 * ease(e / .12)); ry, lean, look = 3 * pi + .1 * sin(e * 14), .08, -.75
    else:
        e = u - 2.18; q = ease(e / .42); P = blend(DIVE, FLOOR, q); wv = sin((u - 2.18) * 2 * pi / (14 / FPS)) * ease((e - .35) * 4)
        P['ra'] = (P['ra'][0], (P['ra'][1][0] + .17 * wv, P['ra'][1][1], P['ra'][1][2] - .05 * abs(wv))); pos = (mix(L, L + .35, q), mix(-.12, -.2, q), mix(.46, .33, q) + .5 * sin(pi * q) + .025 * abs(wv)); ry, lean, look = 3 * pi + pi * q, .04, -.95
    with at(pos, ry=ry): santa(P, (u * 1.3) % 1, look, lean, ease((u - 2.3) / .2) if u > 2.18 else 0, u > 2.5)
    if u > 1.2:
        m = ease((u - 1.2) / .16); pile_(L + .1, .15, .95 * m, .4 * m); pile_(L - .4, -.6, .6 * m, .24 * m, 2); pile_(L + .8, -.65, .55 * m, .22 * m, 3); pile_(L + .1, -.8, .55 * m, .2 * m, 5)

S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.use_denoising = True; S.cycles.max_bounces = 5; S.render.film_transparent = True; S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'; S.view_settings.view_transform = 'Standard'
W = bpy.data.worlds.new('w'); S.world = W; W.use_nodes = True; BG = W.node_tree.nodes['Background']; BG.inputs[0].default_value = (.62, .72, .9, 1); BG.inputs[1].default_value = .75
def sun(rot, e, col, ang): l = bpy.data.lights.new('l', 'SUN'); l.energy = e; l.color = col; l.angle = ang; o = bpy.data.objects.new('l', l); o.rotation_euler = rot; S.collection.objects.link(o)
sun((.75, .25, .35), 3.4, (1, .93, .82), .25); sun((1.1, 0, 2.6), 2.2, (.7, .83, 1), .4)
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; CAM = bpy.data.objects.new('c', cam); S.camera = CAM; S.collection.objects.link(CAM)
def look(cen, yaw, tilt): d = V((sin(yaw) * cos(tilt), -cos(yaw) * cos(tilt), sin(tilt))); CAM.location = V(cen) + d * 20; CAM.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
def clear():
    for o in [o for o in bpy.data.objects if o.type == 'MESH']: bpy.data.objects.remove(o)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
def shot(name, rx, ry, n): S.render.resolution_x, S.render.resolution_y, S.cycles.samples = rx, ry, n; S.render.filepath = f'{OUT}/{name}.png'; bpy.ops.render.render(write_still=True)
if __name__ == '__main__':
    if WHAT == 'fall':
        cam.ortho_scale = 7.4; look((.75, 0, 1.72), .42, .13)
        for f in FRAMES or range(NF): clear(); fall(f / FPS); shot(f'fall{f:02d}', 592, 330, 28)
    elif WHAT == 'gold':   # the gold words, lit like the 2027 of newyear3d.py
        clear(); t = open(os.path.join(here, 'newyear3d.py')).read(); a = t.index("elif WHAT == 'gold':"); b = t.index("elif WHAT == 'night':")
        for o in [o for o in bpy.data.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
        def aim(o, p, q): o.location = p; o.rotation_euler = (V(q) - V(p)).to_track_quat('-Z', 'Y').to_euler()
        exec('if 1:' + t[a:b].split(':', 1)[1].replace("'2027'", "'HO HO HO!'").replace('-7.2', '-13.4').replace("shot('gold', 860, 440, 160)", "shot('hoho', 1000, 330, 120)"))
    elif WHAT == 'gifts':
        cam.ortho_scale = 1.75; look((0, 0, .08), .5, .35)
        for i, c in enumerate(COL): clear(); gift((0, 0, 0), .95, *c, .25, 0); shot(f'gift{i}', 120, 120, 48)
