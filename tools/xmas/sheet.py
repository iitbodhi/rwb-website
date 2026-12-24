"""Packs santa3d.py's 16 frames into one 4x4 picture: python3 sheet.py <frames folder> <app/img>"""
import sys, os
from PIL import Image
src, out = sys.argv[1:3]
SIZE = {'bike': (250, 228), 'sleigh': (464, 209)}
for k in SIZE:
    f = [Image.open(f'{src}/{k}{i:02d}.png').convert('RGBA') for i in range(16)]; w, h = SIZE[k]; f = [p.resize((w, h), Image.LANCZOS) for p in f]; s = Image.new('RGBA', (w * 4, h * 4))
    for i, p in enumerate(f): s.paste(p, (i % 4 * w, i // 4 * h))
    s.save(f'{out}/xmas-{k}.webp', quality=42, alpha_quality=40, method=6)
Image.open(f'{src}/hat00.png').save(f'{out}/xmas-hat.webp', quality=84, method=6)
print({n: os.path.getsize(f'{out}/{n}') for n in sorted(os.listdir(out)) if n.startswith('xmas')})
