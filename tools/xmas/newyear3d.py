"""New Year sprites for app/js/newyear.js, rendered in Blender (free) with the models of santa3d.py:
python3 newyear3d.py <rider|gold|night|hat> <out folder> <barlow-condensed .ttf> [frame numbers]   (font: npm @fontsource/barlow-condensed, 800 italic)"""
import sys, os, re
from PIL import Image, ImageDraw, ImageFont
WHAT, OUT, FONT = sys.argv[1:4]; FRAMES = [int(a) for a in sys.argv[4:]]
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'santa3d.py')).read()
sys.argv = ['x', WHAT, OUT]
exec(src[:src.index('# ---- light, camera, render')].split('def deer(')[0].replace('        # sack of presents on the back seat', '        rider(t, w); return\n        # sack'))
for a in [('jacket', '23211f', .55, 0, .3), ('jeans', '2b3a55', .85, 0, 0, .3), ('helmet', 'f0641e', .18, 0, 1), ('visor', '0c0e14', .05, .3, 1), ('stone', '4b4038', .9), ('girder', '8b93a3', .5, .5), ('bulb', 'ffc26a', .3, 0, 0, 0, 9), ('bulb2', 'ff8a3c', .3, 0, 0, 0, 7), ('truegold', 'ffbe3a', .17, 1), ('edge', 'e07a12', .25, 1), ('purple', '5b3fd6', .4, 0, .4)]: mat(*a)

def flagmat():
    im = Image.new('RGB', (640, 340)); d = ImageDraw.Draw(im)
    for y in range(340): k = y / 340; d.line([(0, y), (640, y)], fill=(int(255 - 38 * k), int(140 - 62 * k), int(52 - 30 * k)))
    d.rectangle([0, 0, 640, 26], fill=(255, 246, 236)); d.rectangle([0, 314, 640, 340], fill=(255, 246, 236))
    f = ImageFont.truetype(FONT, 270); w = d.textlength('2027', font=f); d.text(((640 - w) / 2 - 6, 5), '2027', font=f, fill=(255, 255, 255), stroke_width=3, stroke_fill=(120, 40, 5))
    p = os.path.join(OUT, 'flag.png'); im.save(p); m = bpy.data.materials.new('flag'); m.use_nodes = True; n = m.node_tree; t = n.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.abspath(p)); b = n.nodes['Principled BSDF']
    n.links.new(t.outputs[0], b.inputs['Base Color']); n.links.new(t.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = .18; b.inputs['Roughness'].default_value = .8; mats['flag'] = m
if WHAT in ('rider', 'night'): flagmat()
def flag(t, x0, z0, z1, L):
    w = 2 * pi * t; nx, nz = 44, 12; vs, fs, uv = [], [], []
    for i in range(nx + 1):
        for j in range(nz + 1):
            u, v = i / nx, j / nz; a = .2 * min(1, u * 1.6)
            vs.append((x0 - L * u * .97, a * sin(u * 8.5 - w * 2 + v * .7), z0 + (z1 - z0) * v - .16 * u * u + .05 * u * sin(u * 7 - w * 2 + 1)))
    for i in range(nx):
        for j in range(nz): fs.append((i * (nz + 1) + j, i * (nz + 1) + j + 1, (i + 1) * (nz + 1) + j + 1, (i + 1) * (nz + 1) + j))
    o = mesh(vs, fs, 'flag'); l = o.data.uv_layers.new()
    for q in o.data.loops: i, j = divmod(q.vertex_index, nz + 1); l.data[q.index].uv = (1 - i / nx, j / nz)

RIDER = {'jac': 'jacket', 'hel': 'helmet', 'flag': True, 'fist': False}
def rider(t, w):
    j = .01 * sin(w * 2 + 1)
    if RIDER['flag']:
        tube([(-1.02, .1, 1.1), (-1.06, .1, 2.2), (-1.12, .1, 3.62)], .035, 'chrome', 10); ball((-1.12, .1, 3.68), .075, 'gold', 14); flag(t, -1.13, 2.52, 3.55, 1.95)
    with at((-.25, 0, 1.22 + j)):
        with at((0, 0, 0), ry=.2):
            tube([(0, 0, 0), (.02, 0, .35), (.02, 0, .68)], [.3, .36, .3], RIDER['jac'], 26); ring((.02, 0, .36), .345, .035, 'orange', 'z', wide=2); ring((0, 0, .02), .29, .04, 'black', 'z', wide=1.4); ball((.04, 0, .82), .16, 'black', 18)
            tube([(-.32, 0, .16), (-.42, 0, .42), (-.33, 0, .66)], [.13, .2, .13], 'black', 18); tube([(-.6, 0, .32), (-.61, 0, .5)], .025, 'orange', 8)   # backpack
        for s in (-1, 1):
            if RIDER['fist'] and s == 1: tube([(.12, s * .32, .62), (.1, s * .62, .85), (.1, s * .58, 1.35)], [.14, .125, .1], RIDER['jac']); ball((.1, s * .58, 1.5), .115, 'black', 18); continue
            tube([(.12, s * .32, .62), (.42, s * .5, .4), (.76, s * .44, .3)], [.145, .13, .1], RIDER['jac']); tube([(.36, s * .47, .44), (.46, s * .5, .38)], .142, 'orange', 16); ball((.86, s * .44, .28), (.11, .09, .1), 'black', 18)
        with at((.27, 0, 1.12), ry=.03 * sin(w * 2)):   # full-face helmet
            ball((0, 0, 0), (.36, .315, .335), RIDER['hel']); ball((.09, 0, -.12), (.285, .265, .2), RIDER['hel']); ball((.1, 0, .035), (.3, .3, .165), 'visor'); 
            tube([(.3, 0, .2), (.05, 0, .335), (-.25, 0, .24), (-.35, 0, 0)], .035, 'white', 10)
    for s in (-1, 1):
        tube([(-.2, s * .17, 1.2), (.3, s * .33, 1.12), (.12, s * .33, .7)], [.18, .155, .115], 'jeans'); tube([(.13, s * .33, .76), (.09, s * .33, .5)], [.12, .115], 'black'); tube([(.06, s * .33, .43), (.3, s * .34, .42)], [.1, .085], 'black')

def howrah():   # the bridge, in units of 10 m: two towers, cantilever arms, a hung middle span
    dk = 1.7; top = lambda x: dk + (.7 + 7.4 * max(0, 1 - (22.9 - abs(x)) / 17.4) ** 1.2 + .9 if abs(x) <= 22.9 else 9.2 - (abs(x) - 22.9) / 9.9 * 8.3)
    xs = [-32.8 + i * 1.64 for i in range(41)]; xs = [-22.9 if abs(x + 22.9) < .83 else 22.9 if abs(x - 22.9) < .83 else x for x in xs]
    for s in (-1, 1):
        y = s * 1.15
        tube([(x, y, top(x)) for x in xs], .16, 'girder', 6, 1); tube([(-34, y, dk), (34, y, dk)], .2, 'girder', 6, 1); tube([(-34, y, dk - .35), (34, y, dk - .35)], .12, 'girder', 6, 1)
        for i, x in enumerate(xs):
            tube([(x, y, dk), (x, y, top(x))], .075, 'girder', 5, 1)
            if i < 40: a, b = xs[i], xs[i + 1]; up = (a + b) / 2; f = (up < -22.9) or (0 < up < 22.9); tube([(a, y, top(a) if f else dk), (b, y, dk if f else top(b))], .065, 'girder', 5, 1)
            ball((x, y * 1.12, top(x) + .16), .15, 'bulb', 8)
        for i in range(84): ball((-34 + i * .82, y * 1.25, dk + .12), .1, 'bulb2', 6)
    for x in (-22.9, 22.9):
        for s in (-1, 1): tube([(x, s * 1.15, -.6), (x, s * 1.15, dk + 9.3)], .34, 'girder', 8, 1)
        for z in (3.4, 5.4, 7.4, 9.4, 10.9): tube([(x, -1.15, z), (x, 1.15, z)], .15, 'girder', 6, 1)
        for z in (3.4, 5.4, 7.4): tube([(x, -1.15, z), (x, 1.15, z + 2)], .09, 'girder', 5, 1)
        box((x, 0, -.5), (2.6, 4.2, 1.6), 'stone', .2)
    box((0, 0, dk - .15), (68, 2.3, .16), 'girder', .02)

S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.use_denoising = True; S.cycles.max_bounces = 5; S.render.film_transparent = True; S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'; S.view_settings.view_transform = 'Standard'
W = bpy.data.worlds.new('w'); S.world = W; W.use_nodes = True; BG = W.node_tree.nodes['Background']
def light(kind, rot, e, col, ang=.3, loc=(0, 0, 0), size=1):
    l = bpy.data.lights.new('l', kind); l.energy = e; l.color = col
    if kind == 'SUN': l.angle = ang
    if kind == 'AREA': l.size = size
    o = bpy.data.objects.new('l', l); o.rotation_euler = rot; o.location = loc; S.collection.objects.link(o)
def aim(o, a, b): o.location = a; o.rotation_euler = (V(b) - V(a)).to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.cameras.new('c'); CAM = bpy.data.objects.new('c', cam); S.camera = CAM; S.collection.objects.link(CAM)
def shot(name, rx, ry, n): S.render.resolution_x, S.render.resolution_y, S.cycles.samples = rx, ry, n; S.render.filepath = f'{OUT}/{name}.png'; bpy.ops.render.render(write_still=True)
def day(): BG.inputs[0].default_value = (.62, .7, .86, 1); BG.inputs[1].default_value = .75; light('SUN', (.75, .25, .35), 3.4, (1, .93, .82), .25); light('SUN', (1.1, 0, 2.6), 2.2, (1, .75, .5), .4)

if WHAT == 'rider':
    day(); cam.type = 'ORTHO'; cam.ortho_scale = 5.0; cen = V((-.72, 0, 1.86)); yaw, tilt = .36, .11; d = V((sin(yaw) * cos(tilt), -cos(yaw) * cos(tilt), sin(tilt))); aim(CAM, cen + d * 20, cen)
    for f in FRAMES or range(N):
        for o in [o for o in bpy.data.objects if o.type == 'MESH']: bpy.data.objects.remove(o)
        bike(f / N); shot(f'rider{f:02d}', 460, 364, 40)
elif WHAT == 'hat':
    day(); cam.type = 'ORTHO'; cam.ortho_scale = 1.15; aim(CAM, (6, -18, 3), (0, 0, .42))
    vs, fs = [], []
    for i in range(41):
        for j in range(24): a = 2 * pi * i / 40; k = j / 23; r = .3 * (1 - k) + .012; vs.append((r * cos(a), r * sin(a), k * .78))
    for i in range(40):
        for j in range(23): fs.append((i * 24 + j, (i + 1) * 24 + j, (i + 1) * 24 + j + 1, i * 24 + j + 1))
    mesh(vs, fs, 'purple')
    for q in range(3): tube([(r * cos(a), r * sin(a), k * .78) for k in [i / 14 for i in range(15)] for a in [q * 2 * pi / 3 + k * 5] for r in [.3 * (1 - k) + .015]], .022, 'gold', 8)
    furring((0, 0, .02), .3, .055, 18); ball((0, 0, .82), .1, 'gold', 18)
    for i in range(12): a = i * 2.4; tube([(0, 0, .82), (.13 * cos(a), .13 * sin(a), .84 + .1 * sin(i * 1.7))], [.02, .008], 'gold' if i % 2 else 'white', 6)
    shot('nyhat', 132, 150, 64)
elif WHAT == 'gold':
    n = W.node_tree; g = n.nodes.new('ShaderNodeTexCoord'); sp = n.nodes.new('ShaderNodeSeparateXYZ'); cr = n.nodes.new('ShaderNodeValToRGB')   # a studio sky for the metal to mirror
    n.links.new(g.outputs['Generated'], sp.inputs[0]); mr = n.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = -.6; mr.inputs['From Max'].default_value = .6; n.links.new(sp.outputs['Z'], mr.inputs[0]); n.links.new(mr.outputs[0], cr.inputs[0]); n.links.new(cr.outputs[0], BG.inputs[0])
    e = cr.color_ramp.elements; e[0].position, e[0].color = 0, (.05, .012, .005, 1); e[1].position, e[1].color = 1, (.5, .45, .42, 1)
    for ps, col in ((.3, (.32, .1, .02, 1)), (.42, (1.1, .8, .5, 1)), (.5, (.55, .3, .12, 1)), (.62, (1.25, 1.05, .8, 1)), (.75, (.3, .2, .14, 1))): k = e.new(ps); k.color = col
    c = bpy.data.curves.new('t', 'FONT'); c.font = bpy.data.fonts.load(os.path.abspath(FONT)); c.body = '2027'; c.size = 2.6; c.extrude = .2; c.bevel_depth = .045; c.bevel_resolution = 5; c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.space_character = 1.02
    o = bpy.data.objects.new('t', c); S.collection.objects.link(o); o.rotation_euler = (pi / 2, 0, 0); c.materials.append(mats['truegold'])
    for loc, e, col, sz in [((-3, -4, 4), 420, (1, .93, .8), 3), ((4, -3.5, 2.5), 260, (1, .7, .4), 2.4), ((0, -5, -3), 170, (1, .45, .18), 4), ((-4.5, -1.5, -1), 200, (1, .8, .5), 2), ((0, -7, 5.5), 260, (1, 1, 1), 1.2)]:
        l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.color = col; l.size = sz; q = bpy.data.objects.new('l', l); S.collection.objects.link(q); aim(q, loc, (0, 0, 0))
    cam.type = 'PERSP'; cam.lens = 60; aim(CAM, (.5, -7.2, -.75), (0, 0, 0)); shot('gold', 860, 440, 160)
elif WHAT == 'night':
    BG.inputs[0].default_value = (.02, .025, .06, 1); BG.inputs[1].default_value = 1
    with at((-4, 128, -.6), rz=.62, sc=2.3): howrah()
    # river
    o = mesh([(-400, 7, -1.2), (400, 7, -1.2), (400, 700, -1.2), (-400, 700, -1.2)], [(0, 1, 2, 3)], 'visor'); m = bpy.data.materials.new('water'); m.use_nodes = True; n = m.node_tree; b = n.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (.006, .01, .025, 1); b.inputs['Roughness'].default_value = .12
    x = n.nodes.new('ShaderNodeTexNoise'); x.inputs['Scale'].default_value = .55; x.inputs['Detail'].default_value = 5; u = n.nodes.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .35; u.inputs['Distance'].default_value = .5; g = n.nodes.new('ShaderNodeNewGeometry'); mp = n.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.35, 1, 1)
    n.links.new(g.outputs['Position'], mp.inputs[0]); n.links.new(mp.outputs[0], x.inputs[0]); n.links.new(x.outputs[0], u.inputs['Height']); n.links.new(u.outputs[0], b.inputs['Normal']); o.data.materials.clear(); o.data.materials.append(m)
    # far bank with little lights
    import random; random.seed(7)
    for i in range(70):
        X = -210 + i * 6.2; h = random.uniform(3, 11); box((X, 330, h / 2 - 1), (random.uniform(4, 7), 4, h), 'visor', .1)
        for k in range(random.randint(1, 4)): ball((X + random.uniform(-2.4, 2.4), 326, random.uniform(0, h - 1.5)), .3, random.choice(['bulb', 'bulb2']), 6)
    # the ghat (steps down to the river)
    for i in range(4): box((0, 2.6 + i * 1.4, -.16 - i * .3), (60, 1.5, .32), 'stone', .03)
    box((0, -3, -.1), (60, 10, .2), 'stone', .03)
    for X, Y, rz, kw in [(-2.15, .4, pi / 2 + .16, {'jac': 'jacket', 'hel': 'helmet'}), (.05, 1.0, pi / 2 - .02, {'jac': 'red', 'hel': 'white', 'fist': True}), (2.2, .3, pi / 2 - .2, {'jac': 'jacket', 'hel': 'red', 'flag': False})]:
        RIDER.update({'flag': False, 'fist': False}); RIDER.update(kw)
        with at((X, Y, 0), rz=rz, sc=.98): bike(.1)
    light('SUN', (-.95, .15, 0), 1.5, (1, .5, .2), .6); light('SUN', (-1.15, -.6, 0), 1.0, (.55, .5, 1), .6)      # the glow of the sky, from the front
    light('SUN', (.9, 0, .3), .45, (.5, .6, 1), .5)
    for X, e, col in ((-46, 9e4, (1, .45, .15)), (-8, 9e4, (.75, .35, 1)), (28, 9e4, (1, .5, .2))): light('POINT', (0, 0, 0), e, col, loc=(X, 96, 1))
    cam.type = 'PERSP'; cam.lens = 30; cam.sensor_width = 36; cam.clip_end = 2000; aim(CAM, (0, -7.9, 2.35), (0, 10, 4.9)); q = int(os.environ.get('Q', 100)); shot('night', 9 * q, int(8.4 * q), 96)
