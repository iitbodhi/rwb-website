"""The three gifts of the Santa surprise, rendered in Blender with the models of santa3d.py, packed side by side:
python3 prizes3d.py <out folder> <barlow-condensed .ttf> [only] ; copy its xmas-prizes.webp to app/img:  fuel, cap, keychain (360 px each)"""
import sys, os
OUT, FONT = sys.argv[1:3]; ONLY = sys.argv[3:]
here = os.path.dirname(os.path.abspath(__file__)); t = open(os.path.join(here, 'topple3d.py')).read()
sys.argv = ['x', 'prizes', OUT, FONT]; __file__ = os.path.join(here, 'topple3d.py'); exec(t[:t.index("if __name__ == '__main__':")])
mat('cap', '1c1a1a', .75, 0, 0, .6); mat('capo', 'e8641f', .5, 0, .2, .3); mat('chrome', 'd9dde2', .16, 1); mat('enam', 'ef6a22', .25, 0, .8); mat('screen', '10212b', .15, 0, 1); mat('ivory', 'fff4e4', .4)
def words(s, size, m, loc, rot, ext=.02, bend=None):
    c = bpy.data.curves.new('t', 'FONT'); c.font = bpy.data.fonts.load(os.path.abspath(FONT)); c.body = s; c.size = size; c.extrude = ext; c.bevel_depth = .006; c.align_x = 'CENTER'; c.align_y = 'CENTER'
    o = bpy.data.objects.new('t', c); S.collection.objects.link(o); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o); k = bpy.data.objects.new('t', me); S.collection.objects.link(k)
    if bend:
        for v in me.vertices: v.co = V(bend(v.co))
    else: k.location = loc; k.rotation_euler = rot
    me.materials.clear(); me.materials.append(mats[m]); return k
def disc(y0, y1, r, m, z=.28, n=96, b=.03):   # a round plate facing us, with soft edges
    ys = [(y1, r - b), (y1, r - b), (y1 + b * .3, r - b * .3), (y1 + b, r), (y0 - b, r), (y0, r - b)]; vs = [(q * cos(2 * pi * i / n), y, z + q * sin(2 * pi * i / n)) for y, q in ys for i in range(n)]
    fs = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(1, 5) for i in range(n)] + [tuple(range(n)), tuple(range(5 * n, 6 * n))]
    o = mesh(vs, fs, m); o = o or [q for q in bpy.data.objects if q.type == 'MESH'][-1]; [setattr(f, 'use_smooth', len(f.vertices) < 5) for f in o.data.polygons]
def fuel():
    box((0, 0, .95), (1.05, .62, 1.7), 'enam', .1); box((0, 0, .06), (1.3, .85, .14), 'black', .05); box((0, -.31, 1.36), (.78, .06, .5), 'screen', .03); box((0, 0, 1.84), (1.12, .68, .14), 'ivory', .05)
    words('100', .44, 'truegold', (.1, -.36, 1.36), (pi / 2, 0, 0), .025); [tube(q, [.021] * len(q), 'truegold') for q in ([(-.34, -.37, 1.5), (-.17, -.37, 1.5)], [(-.34, -.37, 1.42), (-.17, -.37, 1.42)], [(-.33, -.37, 1.5), (-.25, -.37, 1.49), (-.21, -.37, 1.42), (-.25, -.37, 1.345), (-.33, -.37, 1.335), (-.2, -.37, 1.2)])]; words('FUEL', .4, 'ivory', (0, -.33, .68), (pi / 2, 0, 0), .02)
    tube([(.5, 0, .5), (.86, 0, .42), (.98, -.02, .8), (.86, -.04, 1.2), (.74, -.05, 1.38)], [.055] * 5, 'black'); tube([(.66, -.05, 1.24), (.74, -.05, 1.5), (.82, -.05, 1.62)], [.09, .085, .07], 'black'); tube([(.82, -.05, 1.62), (.98, -.05, 1.66), (1.1, -.05, 1.54)], [.045, .04, .036], 'chrome')
def cap():
    ns, nr = 48, 16; R = 1.0; H = .92
    pt = lambda a, e: (R * cos(e) ** .8 * cos(a), .92 * R * cos(e) ** .8 * sin(a), .1 + H * sin(e) ** .92)
    vs = [pt(2 * pi * i / ns, pi / 2 * j / nr) for j in range(nr) for i in range(ns)] + [(0, 0, .1 + H)]
    fs = [(j * ns + i, j * ns + (i + 1) % ns, (j + 1) * ns + (i + 1) % ns, (j + 1) * ns + i) for j in range(nr - 1) for i in range(ns)] + [((nr - 1) * ns + i, (nr - 1) * ns + (i + 1) % ns, nr * ns) for i in range(ns)]
    mesh(vs, fs, 'cap'); ball((0, 0, 1.04), (.09, .09, .05), 'capo')
    for k in range(6): a = k * pi / 3; tube([tuple(c * 1.004 for c in pt(a, pi / 2 * q / 10)) for q in range(11)], [.011] * 11, 'capo')
    # the brim, towards -y, curved down at the sides
    n, m = 40, 10; A = lambda i: pi + pi * i / n
    def br(i, j, dz): a = A(i); q = j / m; w = max(0, -sin(a)) ** .7; r = 1 + .78 * q * w; x = r * cos(a) * (1 - .04 * q); y = .92 * sin(a) - .74 * q * w; return (x, y, .13 - .2 * x * x * (.35 + .65 * q) * 1.0 - .06 * q + .07 * 0 + dz)
    vs = [br(i, j, d) for d in (.03, -.03) for j in range(m + 1) for i in range(n + 1)]; N = (n + 1) * (m + 1); ix = lambda i, j, k: k * N + j * (n + 1) + i
    fs = [(ix(i, j, 0), ix(i + 1, j, 0), ix(i + 1, j + 1, 0), ix(i, j + 1, 0)) for j in range(m) for i in range(n)] + [(ix(i, j, 1), ix(i, j + 1, 1), ix(i + 1, j + 1, 1), ix(i + 1, j, 1)) for j in range(m) for i in range(n)] + [(ix(i, m, 0), ix(i + 1, m, 0), ix(i + 1, m, 1), ix(i, m, 1)) for i in range(n)]
    mesh(vs, fs, 'capo'); 
    def bend(c): a = -pi / 2 + c.x / .93; e = .42 + c.y * .95; p = V(pt(a, e)); o = V((cos(a), sin(a), .45)).normalized(); return p + o * (c.z + .03)
    words('RWB', .5, 'ivory', None, None, .025, bend)
def keychain():
    with at((0, 0, .1)):
        ring((-.02, 0, 1.72), .34, .035, 'chrome', 'y')
        for i in range(3): ring((0, 0, 1.33 - .13 * i), .085, .024, 'chrome', 'y' if i % 2 else 'x')
        ring((0, 0, .93), .1, .035, 'chrome', 'y')
        disc(.075, -.075, .68, 'chrome'); disc(-.05, -.1, .6, 'enam', b=.012); ring((0, -.09, .28), .62, .03, 'truegold', 'y')
        words('RWB', .54, 'ivory', (0, -.12, .3), (pi / 2, 0, 0), .03)
S.view_settings.exposure = .1
for n, f, sc, cen, yaw, tilt in (('fuel', fuel, 2.35, (.12, 0, .95), .42, .16), ('cap', cap, 3.05, (0, -.5, .3), .38, .28), ('keychain', keychain, 2.75, (0, 0, .98), .36, .06)):
    if ONLY and n not in ONLY: continue
    clear(); cam.ortho_scale = sc; look(cen, yaw, tilt); f(); shot('p-' + n, 400, 400, 64)
if not ONLY:
    from PIL import Image
    s = Image.new('RGBA', (1080, 360))
    for i, n in enumerate(('fuel', 'cap', 'keychain')): s.paste(Image.open(f'{OUT}/p-{n}.png').convert('RGBA').resize((360, 360), Image.LANCZOS), (i * 360, 0))
    s.save(f'{OUT}/xmas-prizes.webp', quality=82, alpha_quality=85, method=6)
