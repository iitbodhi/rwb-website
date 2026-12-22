"""Where the numbered bubbles sit on each diagram, so riders can tap a part in the picture (Dec 22 2026).
The PDFs draw the numbers as pictures: this renders each figure at 300 dpi, finds the circles (OpenCV), reads the number in
each with tesseract and keeps it only when that figure's parts list has it. Run after build_parts.py (needs parts.json):
    python3 tools/parts/find_bubbles.py <folder with the 2 catalogue PDFs>
Writes figs[c][n].spots = [[ref, x, y], …] (‰ of the picture's width / height)."""
import cv2, json, numpy as np, os, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
D = sys.argv[1]; J = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../app/data/parts.json')
CAT = {'a': 'tvs-ronin-base-mid-top-part-number-guide-edd73fe3.pdf', 'b': 'tvs-ronin-mid-top-variant-part-number-8f32a963.pdf'}
data = json.load(open(J)); tot = got = 0
os.environ['OMP_THREAD_LIMIT'] = '1'
def pages(pdf):
    out = {}; n = int(re.search(r'Pages:\s+(\d+)', subprocess.run(['pdfinfo', pdf], capture_output=True, text=True).stdout).group(1))
    for p in range(1, n + 1):
        t = subprocess.run(['pdftotext', '-f', str(p), '-l', str(p), '-layout', pdf, '-'], capture_output=True, text=True).stdout
        m = re.search(r'FIG\.\s*NO\.\s*(\d+)\s+(.+?)\s+FIG\.\s*NO\.?\s*\d+', t)
        if m: out.setdefault(int(m.group(1)), p)
    return out
def read(img):
    r = subprocess.run(['tesseract', '-', '-', '--psm', '7', '-c', 'tessedit_char_whitelist=0123456789ABCD'], input=cv2.imencode('.png', img)[1].tobytes(), capture_output=True)
    return r.stdout.decode().strip().replace(' ', '')
def bubbles(im, refs):
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY); H, W = g.shape
    # a bubble: white inside, thin dark ring; fill what's enclosed by dark lines and keep the round white areas
    th = (g > 150).astype(np.uint8)
    n, lab, st, cen = cv2.connectedComponentsWithStats(th, connectivity=4)
    cand = []
    for i in range(1, n):
        x, y, w, h, a = st[i]
        if not (W * .032 < w < W * .075 and .85 < w / h < 1.18): continue
        m = (lab[y:y+h, x:x+w] == i).astype(np.uint8)
        c, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE); c = max(c, key=cv2.contourArea)
        ar = cv2.contourArea(c); (cx, cy), r = cv2.minEnclosingCircle(c)
        if ar / (np.pi * r * r) < .86: continue
        cand.append((x + cx, y + cy, r))
    # rings that touch a pointer line or aren't closed: Hough finds them too
    hc = cv2.HoughCircles(cv2.medianBlur(g, 3), cv2.HOUGH_GRADIENT, 1.2, W * .03, param1=160, param2=26, minRadius=int(W * .018), maxRadius=int(W * .034))
    for x, y, r in (hc[0] if hc is not None else []):
        if any((x-a)**2 + (y-b)**2 < (W*.02)**2 for a, b, _ in cand): continue
        q = g[max(0, int(y-r*.8)):int(y+r*.8), max(0, int(x-r*.8)):int(x+r*.8)]
        if q.size and (q > 200).mean() > .55: cand.append((float(x), float(y), float(r)))
    sat = cv2.cvtColor(im, cv2.COLOR_BGR2HSV)[:, :, 1]
    def one(b):
        cx, cy, r = b
        # a real bubble: white and colourless inside near the ring, dark ring almost all the way round
        an = np.linspace(0, 2 * np.pi, 72, endpoint=False)
        def at(a_, k): 
            x = np.clip((cx + k * np.cos(a_)).astype(int), 0, W - 1); y = np.clip((cy + k * np.sin(a_)).astype(int), 0, H - 1); return y, x
        ring = np.zeros(72, bool)
        for k in np.arange(r * .88, r * 1.2, 1): ring |= g[at(an, k)] < 130
        ins = at(an, r * .8)
        if ring.mean() < .8 or (g[ins] > 200).mean() < .8 or (sat[ins] < 60).mean() < .85: return None
        k = r * .8
        crop = g[max(0, int(cy-k)):int(cy+k), max(0, int(cx-k)):int(cx+k)]
        if min(crop.shape) < 20: return None
        yy, xx = np.ogrid[:crop.shape[0], :crop.shape[1]]
        crop = crop.copy(); crop[(yy-crop.shape[0]/2)**2 + (xx-crop.shape[1]/2)**2 > (k*1.0)**2] = 255
        crop = cv2.resize(crop, None, fx=120/crop.shape[0], fy=120/crop.shape[0], interpolation=cv2.INTER_CUBIC)
        crop = cv2.copyMakeBorder(crop, 24, 24, 24, 24, cv2.BORDER_CONSTANT, value=255)
        bw = cv2.threshold(crop, 0, 255, cv2.THRESH_OTSU)[1]
        # how many characters are there? (dark blobs as tall as a digit) – touching digits count by their width
        n_, _, st_, _ = cv2.connectedComponentsWithStats(255 - bw)
        big = [q for q in st_[1:] if q[3] > 26 and q[4] > 60]
        if not big: return None
        hgt = max(q[3] for q in big); chars = sum(max(1, round(q[2] / (hgt * .8))) for q in big)
        votes = {}
        # the number alone, centred: for comparing with clean examples of every number (second check below)
        x0 = min(q[0] for q in big); x1 = max(q[0] + q[2] for q in big); y0 = min(q[1] for q in big); y1 = max(q[1] + q[3] for q in big)
        mid = (x0 + x1) // 2; pad = cv2.copyMakeBorder(crop, 60, 60, 60, 60, cv2.BORDER_CONSTANT, value=255); mx, my = mid + 60, (y0 + y1) // 2 + 60
        pic = cv2.resize(pad[my-36:my+36, mx-60:mx+60], (60, 36), interpolation=cv2.INTER_AREA).astype(np.float32)
        ok = lambda t, n: dict(ref=t, votes=n, chars=chars, x=round(cx / W * 1000), y=round(cy / H * 1000), pic=(pic - pic.mean()) / (pic.std() + 1e-6))
        for v in (crop, bw, cv2.erode(crop, np.ones((3, 3), np.uint8)), cv2.dilate(crop, np.ones((3, 3), np.uint8)), cv2.GaussianBlur(crop, (5, 5), 0)):
            t = read(v)
            if t in refs and len(t) == chars: votes[t] = votes.get(t, 0) + 1
        if not votes: return ok(None, 0)
        t = max(votes, key=votes.get)
        return ok(t, votes[t])
    with ThreadPoolExecutor(4) as ex: return len(cand), [x for x in ex.map(one, cand) if x]
def same(a, b): return float((a * b).mean())
def near(p, bank, t):   # best match with the examples of number t, a few pixels either way
    return max((same(np.roll(p, (dy, dx), (0, 1)), q) for q in bank[t] for dx in (-1, 0, 1) for dy in (-1, 0, 1)), default=-1)
for c, f in CAT.items():
    pdf = os.path.join(D, f); found = {}
    for fig, p in pages(pdf).items():
        refs = {r[2] for r in data['rows'] if r[0] == c and r[1] == fig}
        if str(fig) not in data['figs'][c]: continue
        with tempfile.TemporaryDirectory() as t:
            subprocess.run(['pdftoppm', '-f', str(p), '-l', str(p), '-r', '300', '-png', pdf, t + '/p'], check=True)
            im = cv2.imread(t + '/' + os.listdir(t)[0])
        H, W = im.shape[:2]; found[fig] = (refs, bubbles(im[int(H*.07):int(H*.9), :int(W*.47)], refs)[1])
    # clean examples: all five readings agreed. The odd one out among its own kind is thrown away.
    bank = {}
    for fig, (refs, l) in found.items():
        for b in l:
            if b['votes'] == 5: bank.setdefault(b['ref'], []).append((fig, b['pic']))
    for k, v in list(bank.items()):
        if len(v) >= 3: med = np.median([p for _, p in v], axis=0); v = [x for x in v if same(x[1], med) > .8] or v
        bank[k] = [p for _, p in v][:12]
    for fig, (refs, l) in found.items():
        F = data['figs'][c][str(fig)]; sp = []; no = []
        for b in l:
            sc = sorted(((near(b['pic'], bank, t), t) for t in refs if t in bank and len(t) == b['chars']), reverse=True)
            best, second = sc[0] if sc else (-1, None), sc[1][0] if len(sc) > 1 else -1
            if b['ref'] and b['ref'] in bank and len(bank[b['ref']]) >= 2: keep = b['ref'] if best[1] == b['ref'] and best[0] > .7 else None
            else: keep = b['ref'] if (b['votes'] == 5 and best[1] == b['ref']) or (b['votes'] >= 4 and best[0] < .9) else None           # a number seen too rarely to compare
            if keep: sp.append([keep, b['x'], b['y']])
            else: no.append((b['ref'], b['votes'], best[1], round(best[0], 2)))
        F['spots'] = sorted(sp, key=lambda s: (s[2], s[1])); hit = {s[0] for s in sp}; tot += len(refs); got += len(refs & hit)
        print(c, fig, F['t'], 'read', len(sp), 'refs', len(refs), 'missing', sorted(refs - hit, key=lambda x: (len(x), x)), 'dropped', no, flush=True)
print('parts with a tappable bubble:', got, 'of', tot)
json.dump(data, open(J, 'w'), separators=(',', ':'), ensure_ascii=False)
