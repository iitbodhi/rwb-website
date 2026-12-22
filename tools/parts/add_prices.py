"""TVS's own part list (CSV from Bodhi, Dec 22 2026: 663 Ronin part numbers with MRP and minimum order) into parts.json,
and small pictures for the "Where on the bike?" tiles. Run last (build_parts.py → find_bubbles.py → this):
    python3 tools/parts/add_prices.py <the CSV>
parts.json gets  price: {part no: MRP in rupees}  and  pack: {part no: minimum order, when more than 1}."""
import csv, json, os, re, sys
from PIL import Image, ImageChops
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../app/data'); J = D + '/parts.json'
d = json.load(open(J)); rows = list(csv.DictReader(open(sys.argv[1], encoding='utf-8-sig')))
nos = {r['PARTNO'].strip() for r in rows}; fixed = 0
for r in d['rows']:   # the PDF glued the first word of the name to a few numbers: "M1200260BALL" + "BEARING …"
    m = re.match(r'^([A-Z]{0,2}\d{5,9})([A-Z]{3,})$', r[3])
    if m and m.group(1) in nos: r[3] = m.group(1); r[4] = m.group(2) + ' ' + r[4]; fixed += 1
d['price'] = {}; d['pack'] = {}
for r in rows:
    n = r['PARTNO'].strip(); p = float(r['MRP'] or 0); q = int(float(r['MOQ'] or 0))
    if p > 0: d['price'][n] = int(p) if p == int(p) else p
    if q > 1: d['pack'][n] = q
have = {r[3] for r in d['rows']}
print('numbers fixed', fixed, '| in the CSV but not in a diagram:', sorted(nos - have), '| diagram numbers without a price:', len(have - nos))
json.dump(d, open(J, 'w'), separators=(',', ':'), ensure_ascii=False)
for fig, f in d['figs']['b'].items():   # the drawing without its frame, title and FWD arrow
    im = Image.open(f"{D}/parts/{f['img']}").convert('RGB'); W, H = im.size
    im = im.crop((int(W*.06), int(H*.095), int(W*.985), int(H*.885)))
    bb = ImageChops.difference(im, Image.new('RGB', im.size, 'white')).point(lambda v: 255 if v > 24 else 0).getbbox(); im = im.crop(bb) if bb else im
    im.thumbnail((300, 300), Image.LANCZOS); sq = Image.new('RGB', (300, 300), 'white'); sq.paste(im, ((300-im.width)//2, (300-im.height)//2)); sq.save(f'{D}/parts/t{int(fig):02d}.webp', 'WEBP', quality=60, method=6)
