"""Christmas sprites for app/js/xmas.js: Santa on a motorcycle and a sleigh with two galloping reindeer, modelled and rendered
in Blender (free): `pip install bpy`, then python3 santa3d.py <bike|sleigh> <out folder> [frame numbers]; sheet.py packs the frames."""
import bpy, sys, math, os
from mathutils import Vector as V, Matrix as M
pi = math.pi; sin, cos = math.sin, math.cos
N = 16
WHAT, OUT = sys.argv[1], sys.argv[2]; FR = [int(a) for a in sys.argv[3:]] or range(N)
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

mats = {}
def mat(name, col, rough=.5, metal=0, coat=0, sheen=0, emit=0, sss=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    c = [((x / 255) / 12.92 if x / 255 <= .04045 else ((x / 255 + .055) / 1.055) ** 2.4) for x in bytes.fromhex(col)] + [1]
    for k, v in {'Base Color': c, 'Roughness': rough, 'Metallic': metal, 'Coat Weight': coat, 'Sheen Weight': sheen, 'Subsurface Weight': sss,
                 'Emission Color': c, 'Emission Strength': emit}.items():
        if k in b.inputs: b.inputs[k].default_value = v
    mats[name] = m
for a in [('red', 'd3141c', .7, 0, 0, .5), ('paint', 'c81a14', .22, .2, 1), ('fur', 'ffffff', .95, 0, 0, .6), ('beard', 'fffdf8', .9, 0, 0, .4), ('skin', 'f2b48c', .5, 0, 0, 0, 0, .15),
          ('nose', 'e98a6e', .45), ('cheek', 'ee9a7c', .6), ('black', '17130f', .35, 0, .3), ('rubber', '1b1a1a', .75), ('leather', '4a2a18', .5, 0, .3), ('chrome', 'd9dde2', .16, 1), ('steel', '70757c', .35, .9), ('engine', '34373b', .4, .7),
          ('gold', 'f0b429', .25, .9), ('sack', '9a6a35', .9, 0, 0, .4), ('green', '1f8a47', .4, 0, .4), ('orange', 'f0712f', .4, 0, .4), ('blue', '2f6fd0', .4, 0, .4), ('white', 'ffffff', .4), ('lamp', 'fff0b8', .3, 0, 0, 0, 4), ('tail', 'ff2a18', .3, 0, 0, 0, 3),
          ('deer', 'a8693a', .8, 0, 0, .4), ('deerlight', 'e3bf94', .85, 0, 0, .4), ('hoof', '3a2417', .5), ('antler', 'd9b98c', .6), ('eye', '0b0705', .08, 0, 1), ('rednose', 'ff2a1c', .25, 0, 1, 0, .6), ('wood', '7d4a24', .5)]: mat(*a)

T = [M.Identity(4)]
class at:   # a local frame: everything drawn inside is moved/turned together
    def __init__(s, loc=(0, 0, 0), rx=0, ry=0, rz=0, sc=1): s.m = M.Translation(loc) @ M.Rotation(rz, 4, 'Z') @ M.Rotation(ry, 4, 'Y') @ M.Rotation(rx, 4, 'X') @ M.Scale(sc, 4)
    def __enter__(s): T.append(T[-1] @ s.m)
    def __exit__(s, *a): T.pop()
def mesh(vs, fs, m):
    me = bpy.data.meshes.new('m'); me.from_pydata([T[-1] @ V(v) for v in vs], [], fs); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.materials.append(mats[m]); me.update()
    o = bpy.data.objects.new('o', me); S.collection.objects.link(o); return o
def ball(c, r, m, seg=28):
    r = (r, r, r) if isinstance(r, (int, float)) else r; vs, fs = [], []; n = seg // 2
    for i in range(n + 1):
        for j in range(seg):
            a, b = pi * i / n, 2 * pi * j / seg; vs.append((c[0] + r[0] * sin(a) * cos(b), c[1] + r[1] * sin(a) * sin(b), c[2] + r[2] * cos(a)))
    for i in range(n):
        for j in range(seg): fs.append((i * seg + j, (i + 1) * seg + j, (i + 1) * seg + (j + 1) % seg, i * seg + (j + 1) % seg))
    return mesh(vs, fs, m)
def tube(ps, rs, m, seg=18, smooth=5, flat=1, cap=True):   # a soft tube through points; flat <1 squashes it top to bottom
    ps = [V(p) for p in ps]; rs = [rs] * len(ps) if isinstance(rs, (int, float)) else list(rs)
    P, R = [], []
    for i in range(len(ps) - 1):
        a, b, c, d = ps[max(0, i - 1)], ps[i], ps[i + 1], ps[min(len(ps) - 1, i + 2)]
        for k in range(smooth):
            t = k / smooth; P.append(.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)); R.append(rs[i] + (rs[i + 1] - rs[i]) * (t * t * (3 - 2 * t)))
    P.append(ps[-1]); R.append(rs[-1])
    if cap:   # round ends
        d0, d1 = (P[0] - P[1]).normalized(), (P[-1] - P[-2]).normalized(); p0, r0, p1, r1 = P[0], R[0], P[-1], R[-1]
        A = [(p0 + d0 * r0 * sin(a), r0 * cos(a)) for a in (1.5, 1.2, .8, .4)]; B = [(p1 + d1 * r1 * sin(a), r1 * cos(a)) for a in (.4, .8, 1.2, 1.5)]
        P = [a[0] for a in A] + P + [b[0] for b in B]; R = [a[1] for a in A] + R + [b[1] for b in B]
    vs, fs = [], []; up = V((0, 1, 0))
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        u = up - d * up.dot(d); u = u.normalized() if u.length > .05 else V((1, 0, 0)); up = u; w = d.cross(u)
        for j in range(seg): a = 2 * pi * j / seg; vs.append(p + (u * cos(a) + w * sin(a) * flat) * R[i])
    for i in range(len(P) - 1):
        for j in range(seg): fs.append((i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j))
    fs += [tuple(range(seg))[::-1], tuple(range((len(P) - 1) * seg, len(P) * seg))]
    return mesh(vs, fs, m)
def ring(c, R, r, m, axis='y', seg=48, a0=0, a1=2 * pi, wide=1):
    full = a1 - a0 > 6.28; n = seg if full else seg + 1; vs, fs = [], []; k = 14
    for i in range(n):
        a = a0 + (a1 - a0) * i / seg
        for j in range(k):
            b = 2 * pi * j / k; q = R + r * cos(b); h = r * sin(b) * wide
            vs.append((c[0] + q * cos(a), c[1] + h, c[2] + q * sin(a)) if axis == 'y' else (c[0] + q * cos(a), c[1] + q * sin(a), c[2] + h))
    for i in range(n if full else n - 1):
        for j in range(k): fs.append((i * k + j, ((i + 1) % n) * k + j, ((i + 1) % n) * k + (j + 1) % k, i * k + (j + 1) % k))
    return mesh(vs, fs, m)
def box(c, s, m, bev=.04, rot=0):
    with at(c, ry=rot):
        x, y, z = [q / 2 for q in s]; o = mesh([(a * x, b * y, d * z) for a in (-1, 1) for b in (-1, 1) for d in (-1, 1)], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], m)
    b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = 3; return o
def gift(c, s, m, rib, rz=0, ry=0):
    with at(c, rz=rz, ry=ry):
        box((0, 0, 0), (s, s, s), m, .03); box((0, 0, 0), (s * .2, s * 1.03, s * 1.03), rib, .01); box((0, 0, 0), (s * 1.03, s * .2, s * 1.03), rib, .01)
        for q in (-1, 1): ball((q * s * .17, 0, s * .6), (s * .2, s * .09, s * .13), rib, 14)

def furline(pts, r, m='fur'):   # a fluffy trim: overlapping little balls
    pts = [V(p) for p in pts]
    for i, p in enumerate(pts): ball(p + V((0, 0, .15 * r * sin(i * 2.4))), r * (1 + .14 * sin(i * 3.7)), m, 14)
def furring(c, R, r, n=16, tilt=0, ry=1):
    with at(c, ry=tilt): furline([(R * cos(2 * pi * i / n), R * ry * sin(2 * pi * i / n), 0) for i in range(n)], r)

def head(t, look=-.75):   # t: 0..1 round the loop; the beard and hat flutter back in the wind
    w = 2 * pi * t
    with at((0, 0, 0), rz=look):
        ball((0, 0, 0), (.33, .32, .33), 'skin'); ball((.33, 0, .0), (.085, .08, .075), 'nose', 18)
        for s in (-1, 1):
            ball((.24, s * .17, -.02), (.09, .09, .07), 'cheek', 16); ball((.285, s * .115, .1), (.045, .05, .07), 'eye', 16); ball((.318, s * .125, .125), .013, 'white', 10)
            tube([(.3, s * .06, .215), (.29, s * .13, .24), (.24, s * .2, .2)], [.026, .034, .018], 'beard', 10)
            tube([(.33, s * .015, -.075), (.33, s * .12, -.1), (.25, s * .25, -.05)], [.05, .06, .02], 'beard', 12)
            ball((-.0, s * .31, .0), (.06, .035, .08), 'skin', 14)
        for i in range(9):   # beard locks
            a = (i / 8 - .5) * 2.5; k = 1 - abs(i - 4) / 7
            x, y = .27 * cos(a), .29 * sin(a); fl = .025 * sin(w * 2 + i)
            tube([(x, y, -.08), (x + .06 * cos(a), y * 1.12, -.24 - .05 * k), (x + .02 - .03 * k, y * .72 + fl, -.36 - .2 * k)], [.085, .115, .03], 'beard', 14)
        ball((.17, 0, -.24), (.17, .2, .17), 'beard')
        ball((-.14, 0, -.05), (.25, .29, .27), 'beard')
        furring((0, 0, .2), .32, .072, 18, -.12)
    f1, f2 = .035 * sin(w * 2), .06 * sin(w * 2 - 1)   # the hat streams backwards (-x)
    tube([(.0, 0, .17), (-.05, 0, .38), (-.24, .0, .52 + f1), (-.5, -.05, .5 + f1 + f2)], [.325, .25, .14, .06], 'red', 24)
    ball((-.57, -.06, .47 + f1 + f2 * 1.3), .1, 'fur', 20)

def arm(a, b, c): tube([a, b, c], [.15, .135, .105], 'red'); d = (V(c) - V(b)).normalized(); furline([V(c) + (V((0, 1, 0)) * cos(q) + d.cross(V((0, 1, 0))) * sin(q)) * .085 for q in [i * pi / 4 for i in range(8)]], .055); ball(V(c) + d * .12, (.1, .085, .1), 'green')
def torso(lean=.12):
    with at((0, 0, 0), ry=lean):
        ball((0, 0, .32), (.4, .41, .48), 'red'); ball((.05, 0, .2), (.41, .42, .36), 'red')
        ring((.03, 0, .2), .395, .045, 'black', 'z', wide=1.5); furring((.02, 0, -.03), .36, .08, 20)
        for s in (0,):
            with at((.03, 0, .2), rz=-.6): box((.425, 0, 0), (.05, .2, .17), 'gold', .02); box((.445, 0, 0), (.03, .11, .08), 'black', .01)
        furline([(.43 * cos(-.55) - .06 * (i / 6) ** 2 * 3, -.43 * sin(.55) * (1 - .3 * (i / 6) ** 2), .32 + i * .08) for i in range(6)], .055)
        furring((.02, 0, .74), .2, .085, 12)

def bike(t):
    w = 2 * pi * t; bob = .018 * sin(w * 2); roll = -t * 2 * pi * 2 / 5     # 2 of 5 spokes per loop = a seamless turning wheel
    for x in (-1.05, 1.05):
        ring((x, 0, .5), .4, .115, 'rubber', wide=1.05); ring((x, 0, .5), .3, .035, 'steel', wide=2)
        for i in range(30):    # tyre blocks, so the turning shows on the tyre too
            a = roll + i * 2 * pi / 30
            with at((x + .505 * cos(a), 0, .5 + .505 * sin(a)), ry=-a): box((0, 0, 0), (.03, .15, .05), 'rubber', .008)
        with at((x, 0, .5), ry=-roll):
            for i in range(5):
                a = i * 2 * pi / 5
                for s in (-1, 1): tube([(.05 * cos(a), s * .05, .05 * sin(a)), (.3 * cos(a + s * .13), s * .03, .3 * sin(a + s * .13))], [.03, .022], 'gold', 10, 2)
        ring((x, -.085, .5), .16, .018, 'chrome'); tube([(x, -.14, .5), (x, .14, .5)], .055, 'steel')
    ring((-1.05, 0, .5), .585, .035, 'paint', a0=.5, a1=2.5, wide=3.2); 
    with at((0, 0, bob)):
        ring((1.05, 0, .5), .585, .03, 'paint', a0=.55, a1=2.3, wide=3.4)
        for s in (-1, 1):
            tube([(1.05, s * .13, .5 - bob), (.72, s * .13, 1.32)], [.05, .042], 'gold', 14); tube([(.86, s * .13, .97), (.7, s * .13, 1.36)], .058, 'black', 14)
            tube([(-1.05, s * .14, .5 - bob), (-.15, s * .14, .55)], .045, 'steel', 12); tube([(-.92, s * .16, .56), (-.68, s * .16, 1.02)], .055, 'red', 12)
            for k in range(5): ring((-.9 + k * .045, s * .16, .62 + k * .085), .06, .016, 'chrome', 'z', 18)
        tube([(.7, 0, 1.2), (.45, 0, .5), (-.2, 0, .42), (-.4, 0, .95), (.66, 0, 1.18)], .045, 'black', 12)
        box((.12, 0, .56), (.56, .34, .3), 'engine', .08); ball((-.05, -.2, .52), (.17, .06, .15), 'chrome'); ball((.27, -.19, .5), (.12, .05, .11), 'steel')
        for k in range(6): box((.22, 0, .72 + k * .048), (.3 - .01 * k, .32, .02), 'steel', .008, -.12)
        tube([(.36, -.12, .78), (.52, -.17, .62), (.4, -.2, .36), (-.1, -.22, .32), (-.5, -.24, .38)], .045, 'chrome', 14)
        tube([(-.45, -.24, .37), (-.75, -.25, .43), (-1.35, -.26, .55)], [.05, .085, .09], 'chrome', 18)
        tube([(.62, 0, 1.22), (.4, 0, 1.24), (.1, 0, 1.17), (-.1, 0, 1.08)], [.15, .235, .21, .1], 'paint', 26, 6, .85); tube([(.55, -.21, 1.2), (.3, -.232, 1.21), (.06, -.2, 1.13)], .016, 'gold', 8)
        ball((.3, 0, 1.42), (.06, .06, .025), 'chrome', 16)
        tube([(.0, 0, 1.1), (-.35, 0, 1.06), (-.85, 0, 1.12), (-1.12, 0, 1.18)], [.13, .2, .19, .1], 'leather', 22, 5, .5)
        ball((-1.24, 0, 1.08), (.05, .09, .05), 'tail', 14)
        ball((.86, 0, 1.2), (.14, .16, .16), 'black'); ball((.93, 0, 1.2), (.1, .14, .14), 'lamp'); ring((0, 0, 0), .001, .0005, 'black')
        tube([(.52, -.48, 1.5), (.62, -.3, 1.5), (.68, 0, 1.4), (.62, .3, 1.5), (.52, .48, 1.5)], .028, 'chrome', 12)
        for s in (-1, 1): tube([(.6, s * .33, 1.52), (.62, s * .42, 1.72)], .013, 'chrome', 8); ball((.61, s * .45, 1.78), (.03, .085, .06), 'black', 14)
        # sack of presents on the back seat
        j = .012 * sin(w * 2 + 1)
        tube([(-.85, 0, 1.28), (-.93, 0, 1.5), (-.95, 0, 1.85 + j), (-.88, 0, 2.12 + j)], [.36, .47, .41, .2], 'sack', 26); ring((-.88, 0, 2.14 + j), .2, .035, 'gold', 'z')
        gift((-1.0, -.12, 2.3 + j), .26, 'green', 'gold', .3, .25); gift((-.76, .08, 2.32 + j), .22, 'orange', 'white', -.4, -.2); tube([(-.9, .1, 2.2 + j), (-.95, .12, 2.55 + j), (-1.07, .12, 2.58 + j), (-1.1, .12, 2.48 + j)], .03, 'white', 10)
        with at((-.22, 0, 1.22 + .01 * sin(w * 2 + .5))):
            torso(.14)
            for s in (-1, 1): arm((.04, s * .34, .62), (.42, s * .5, .4), (.7, s * .44, .31))
            with at((.12, 0, 1.02), ry=.02 * sin(w * 2)): head(t)
        for s in (-1, 1):
            tube([(-.2, s * .2, 1.22), (.28, s * .34, 1.12), (.12, s * .33, .72)], [.2, .17, .13], 'red'); tube([(.13, s * .33, .74), (.09, s * .33, .5)], [.125, .115], 'black'); tube([(.06, s * .33, .43), (.3, s * .34, .42)], [.1, .085], 'black'); furring((.13, s * .33, .75), .12, .055, 10)

def deer(t, red=False):   # a gallop: hind legs push, front legs reach, one stride per loop
    w = 2 * pi * t; pitch = .1 * sin(w); up = .1 * sin(w + 1.2)
    with at((0, 0, 1.2 + up), ry=-pitch):
        tube([(-.62, 0, .02), (-.3, 0, .04), (.15, 0, -.03), (.52, 0, .08)], [.24, .27, .27, .25], 'deer', 26); ball((.1, 0, -.14), (.5, .2, .18), 'deerlight')
        tube([(-.8, 0, .14), (-.94, 0, .26 + .04 * sin(w * 2))], [.08, .05], 'deerlight', 14)
        n = -.07 * sin(w + .4)
        with at((.55, 0, .12), ry=n):
            tube([(0, 0, 0), (.2, 0, .3), (.3, 0, .55)], [.22, .155, .14], 'deer', 22); tube([(.16, 0, .02), (.3, 0, .28)], [.13, .1], 'deerlight', 16)
            with at((.33, 0, .64), rz=-.35):
                tube([(-.08, 0, .03), (.12, 0, .02), (.36, 0, -.09)], [.17, .165, .1], 'deer', 22); ball((.38, 0, -.1), (.12, .1, .09), 'deerlight', 18); ball((.49, 0, -.05), .068 if red else .05, 'rednose' if red else 'eye', 18)
                for s in (-1, 1):
                    ball((.17, s * .135, .08), (.035, .03, .045), 'eye', 14); ball((.195, s * .155, .1), .01, 'white', 8)
                    tube([(-.07, s * .12, .12), (-.17, s * .28, .17)], [.055, .02], 'deer', 12, flat=.6)
                    tube([(-.02, s * .07, .16), (-.12, s * .14, .4), (-.06, s * .24, .62), (.03, s * .26, .76)], [.035, .032, .026, .014], 'antler', 10)
                    tube([(-.1, s * .13, .38), (.05, s * .15, .5)], [.027, .013], 'antler', 8); tube([(-.08, s * .22, .57), (-.2, s * .3, .7)], [.024, .012], 'antler', 8)
                ring((.24, 0, -.035), .125, .016, 'red', 'y') if 0 else None
            ring((.09, 0, .16), .19, .035, 'red', 'z', wide=1.6)
            for a in range(6): ball((.09 + .215 * cos(a * pi / 3), .215 * sin(a * pi / 3), .13), .036, 'gold', 12)
        with at((.12, 0, 0)): 
            with at((0, 0, 0), rz=pi / 2): ring((0, 0, 0), .285, .03, 'red', wide=2)
        def leg(x, y, ph, front):
            a = sin(w + ph); k = max(0, cos(w + ph))      # a: swing back and forth, k: folded while it comes forward
            hip = (.62 if front else .68) * a + (.12 if front else -.05); kn = (-1.5 * k - .1) if front else (-1.15 * k - .55)
            p0 = V((x, y, -.08)); p1 = p0 + V((sin(hip), 0, -cos(hip))) * .4
            if not front: h2 = hip + .5; p1 = p0 + V((sin(h2), 0, -cos(h2))) * .4; q = h2 + kn - .3
            else: q = hip + kn
            p2 = p1 + V((sin(q), 0, -cos(q))) * .34; r = q + (.35 if not front else -.25 * k); p3 = p2 + V((sin(r), 0, -cos(r))) * .24
            tube([p0, p1, p2, p3], [.15 if front else .19, .075, .05, .045], 'deer', 16, 4); tube([p3, p3 + (p3 - p2).normalized() * .07], [.055, .068], 'hoof', 14)
        leg(.44, -.14, 0, True); leg(.44, .14, .7, True); leg(-.52, -.15, 2.7, False); leg(-.52, .15, 3.4, False)
    return up

def sleigh(t):
    w = 2 * pi * t; b = .03 * sin(w); 
    with at((-2.35, 0, .25 + b), ry=.025 * sin(w + .8)):
        # the tub: a curved shell from cross-sections
        prof = [(-1.02, 1.5, .02), (-1.0, 1.0, .3), (-.85, .6, .42), (-.4, .42, .46), (.2, .4, .46), (.62, .5, .44), (.86, .78, .38), (1.02, 1.12, .24)]
        for s in (-1, 1):
            top = [(-1.12, 1.62), (-.9, 1.42), (-.62, 1.08), (-.2, .93), (.25, .92), (.6, .98), (.86, 1.12), (1.05, 1.28)]
            bot = [(-1.0, 1.2), (-.92, .78), (-.72, .52), (-.35, .4), (.2, .38), (.55, .46), (.82, .68), (1.0, 1.05)]
            vs, fs = [], []
            for (a, z1), (c, z0) in zip(top, bot):
                for k in range(6):
                    f = k / 5; vs.append((a + (c - a) * f, s * (.5 - .1 * f * f), z1 + (z0 - z1) * f))
            for i in range(7):
                for k in range(5): fs.append((i * 6 + k, i * 6 + k + 1, i * 6 + k + 7, i * 6 + k + 6))
            o = mesh(vs, fs, 'paint'); so = o.modifiers.new('s', 'SOLIDIFY'); so.thickness = .06; so.offset = 0; su = o.modifiers.new('u', 'SUBSURF'); su.levels = su.render_levels = 2
            tube([(x, s * .5, z) for x, z in top], .045, 'gold', 14); tube([(x, s * .42, z) for x, z in bot[1:]], .025, 'gold', 10)
            tube([(-.62, s * .53, .78), (-.3, s * .52, .62), (.1, s * .52, .7), (.42, s * .52, .62), (.68, s * .5, .82)], .02, 'gold', 8)
            tube([(-1.25, s * .4, .0), (-.6, s * .4, -.02), (.6, s * .4, -.02), (1.15, s * .4, .06), (1.5, s * .4, .38), (1.42, s * .4, .68), (1.2, s * .4, .66)], .045, 'gold', 14)
            for x in (-.62, .0, .6): tube([(x, s * .4, 0), (x * .85, s * .38, .42)], .035, 'gold', 10)
        box((0, 0, .42), (1.35, .8, .1), 'wood', .04)
        tube([(-1.0, 0, 1.45), (-.88, 0, .9), (-.7, 0, .52)], .02, 'paint'); box((-.86, 0, 1.05), (.1, .9, 1.0), 'paint', .04, -.24); box((.93, 0, .95), (.08, .8, .6), 'paint', .03, .35)
        furline([(-1.1, -.45 + i * .1, 1.62) for i in range(10)], .085)
        tube([(-.62, 0, .6), (-.66, 0, 1.05), (-.64, 0, 1.55), (-.58, 0, 1.82)], [.36, .46, .4, .18], 'sack', 26); ring((-.58, 0, 1.82), .19, .035, 'gold', 'z')
        gift((-.72, -.14, 2.0), .28, 'green', 'gold', .3, .2); gift((-.45, .08, 1.98), .24, 'orange', 'white', -.4, -.2); gift((.72, -.2, 1.06), .3, 'blue', 'white', .3); gift((.7, .2, 1.02), .24, 'green', 'gold', -.2)
        wave = .16 * sin(w)
        with at((.12, 0, .86)):
            torso(.04); arm((.04, .34, .62), (.38, .46, .42), (.66, .36, .5)); arm((.04, -.34, .62), (.52, -.56, .6), (.94 + wave * .7, -.6, 1.08 + .05 * cos(w)))
            with at((.06, 0, 1.02), ry=.03 * sin(w)): head(t, -.85)
        tube([(.1, -.2, .8), (.5, -.22, .86), (.62, -.22, .6)], [.2, .17, .13], 'red'); tube([(.1, .2, .8), (.5, .22, .86), (.62, .22, .6)], [.2, .17, .13], 'red')
        hand = T[-1] @ V((.8, .36, 1.38))
    ups = []
    for x, y, ph, red in ((.45, .28, .0, False), (2.55, -.12, .42, True)):
        with at((x, y, 0)): u = deer((t + ph) % 1, red)
        ups.append((x, y, 1.2 + u))
    for s in (-1, 1):
        p = [hand + V((0, s * .05, 0))] + [V((x + d, y + s * .3, z + .12)) for x, y, z in ups for d in (.12,)]
        tube([p[0], (p[0] + p[1]) / 2 - V((0, 0, .12)), p[1], (p[1] + p[2]) / 2 - V((0, 0, .1)), p[2]], .02, 'leather', 8)

# ---- light, camera, render ----
W = bpy.data.worlds.new('w'); S.world = W; W.use_nodes = True; W.node_tree.nodes['Background'].inputs[0].default_value = (.62, .72, .9, 1); W.node_tree.nodes['Background'].inputs[1].default_value = .75
def sun(rot, e, col, ang): l = bpy.data.lights.new('l', 'SUN'); l.energy = e; l.color = col; l.angle = ang; o = bpy.data.objects.new('l', l); o.rotation_euler = rot; return o
LIGHTS = [sun((.75, .25, .35), 3.4, (1, .93, .82), .25), sun((1.1, 0, 2.6), 2.2, (.7, .83, 1), .4)]
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; CAM = bpy.data.objects.new('c', cam); S.camera = CAM
yaw, tilt = .42, .13
if WHAT == 'bike': RX, RY, cam.ortho_scale, cen = 340, 310, 3.55, V((-.08, 0, 1.47)); draw = bike
elif WHAT == 'hat':   # Pookie's hat (one picture)
    RX, RY, cam.ortho_scale, cen = 150, 124, 1.2, V((-.13, 0, .3))
    def draw(t):
        furring((0, 0, .1), .32, .085, 18, -.05); tube([(.0, 0, .1), (-.03, 0, .36), (-.2, .0, .52), (-.44, -.04, .42), (-.52, -.05, .28)], [.31, .25, .16, .09, .06], 'red', 28); ball((-.55, -.06, .2), .11, 'fur')
else: RX, RY, cam.ortho_scale, cen = 600, 270, 7.35, V((.05, 0, 1.42)); draw = sleigh
d = V((sin(yaw) * cos(tilt), -cos(yaw) * cos(tilt), sin(tilt))); CAM.location = cen + d * 20; CAM.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = 48; S.cycles.use_denoising = True; S.cycles.max_bounces = 5
S.render.film_transparent = True; S.render.resolution_x, S.render.resolution_y = RX, RY; S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'; S.view_settings.view_transform = 'Standard'; S.render.threads_mode = 'FIXED'; S.render.threads = 2
for f in FR:
    for o in list(bpy.data.objects): 
        if o.type == 'MESH': bpy.data.objects.remove(o)
    for me in list(bpy.data.meshes): bpy.data.meshes.remove(me)
    for o in LIGHTS + [CAM]:
        if o.name not in S.collection.objects: S.collection.objects.link(o)
    draw(f / N); S.render.filepath = f'{OUT}/{WHAT}{f:02d}.png'; bpy.ops.render.render(write_still=True)
