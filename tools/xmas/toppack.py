"""Packs topple3d.py's pictures: python3 toppack.py <frames folder> <app/img>"""
import sys, os
from PIL import Image
src, out = sys.argv[1:3]; w, h = 432, 241
s = Image.new('RGBA', (w * 8, h * 9))
for i in range(66): s.paste(Image.open(f'{src}/fall{i:02d}.png').convert('RGBA').resize((w, h), Image.LANCZOS), (i % 8 * w, i // 8 * h))
s.save(f'{out}/xmas-fall.webp', quality=45, alpha_quality=45, method=6)
g = Image.new('RGBA', (320, 80))
for i in range(4): g.paste(Image.open(f'{src}/gift{i}.png').convert('RGBA').resize((80, 80), Image.LANCZOS), (i * 80, 0))
g.save(f'{out}/xmas-gifts.webp', quality=78, method=6)
t = Image.open(f'{src}/hoho.png').convert('RGBA'); t = t.crop(t.getchannel('A').getbbox()); t.resize((640, round(640 * t.height / t.width)), Image.LANCZOS).save(f'{out}/xmas-hoho.webp', quality=80, alpha_quality=85, method=6)
print({n: os.path.getsize(f'{out}/{n}') for n in ('xmas-fall.webp', 'xmas-gifts.webp', 'xmas-hoho.webp')})
