"""Packs newyear3d.py's pictures for the app: python3 nysheet.py <frames folder> <app/img>"""
import sys, os
from PIL import Image
src, out = sys.argv[1:3]; w, h = 414, 328
f = [Image.open(f'{src}/rider{i:02d}.png').convert('RGBA').resize((w, h), Image.LANCZOS) for i in range(16)]; s = Image.new('RGBA', (w * 4, h * 4))
for i, p in enumerate(f): s.paste(p, (i % 4 * w, i // 4 * h))
s.save(f'{out}/ny-rider.webp', quality=46, alpha_quality=45, method=6)
g = Image.open(f'{src}/gold.png').convert('RGBA'); g = g.crop(g.getchannel('A').getbbox()); g.resize((640, round(640 * g.height / g.width)), Image.LANCZOS).save(f'{out}/ny-gold.webp', quality=80, alpha_quality=85, method=6)
Image.open(f'{src}/night.png').convert('RGBA').save(f'{out}/ny-night.webp', quality=64, alpha_quality=75, method=6)
Image.open(f'{src}/nyhat.png').convert('RGBA').save(f'{out}/ny-hat.webp', quality=82, method=6)
print({n: os.path.getsize(f'{out}/{n}') for n in sorted(os.listdir(out)) if n.startswith('ny-')})
