#!/usr/bin/env python3
"""Checks a release build for the Play Console warnings we can see before upload (runs in GitHub Actions).

  python3 scan_build.py <app-release.apk> <mapping.txt> [<app-release.aab>]

1. Edge-to-edge: finds every call to the window APIs Android 15 deprecated (Play: "Your app uses deprecated APIs or
   parameters for edge-to-edge") and prints the class/method that makes it, with R8 names turned back into real ones.
2. R8: how much code kept its original name (Play's "R8 optimisation" finding counts obfuscation/optimisation), by
   package, and the r8.json numbers from the .aab when AGP writes them.
Never fails the build: it only prints.
"""
import collections, json, os, re, shutil, subprocess, sys, tempfile, zipfile

apk, mapping = sys.argv[1], sys.argv[2]
aab = sys.argv[3] if len(sys.argv) > 3 else None

def tool(name):
    home = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or '/usr/local/lib/android/sdk'
    bt = os.path.join(home, 'build-tools')
    for v in sorted(os.listdir(bt), reverse=True):
        p = os.path.join(bt, v, name)
        if os.path.exists(p): return p
    return shutil.which(name)

def dexdump():
    home = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or '/usr/local/lib/android/sdk'
    bt = os.path.join(home, 'build-tools')
    for v in sorted(os.listdir(bt), reverse=True):
        p = os.path.join(bt, v, 'dexdump')
        if os.path.exists(p): return p
    return shutil.which('dexdump')

# R8 mapping: obfuscated class name -> original
back = {}
kept = collections.Counter(); total = collections.Counter()
if os.path.exists(mapping):
    for line in open(mapping, encoding='utf-8', errors='replace'):
        m = re.match(r'^(\S+) -> (\S+):$', line)
        if not m: continue
        orig, obf = m.group(1), m.group(2)
        back[obf] = orig
        pk = '.'.join(orig.split('.')[:4])
        total[pk] += 1
        if orig == obf: kept[pk] += 1

def real(desc):
    c = desc[1:-1].replace('/', '.') if desc.startswith('L') else desc
    return back.get(c, c)

# dexdump writes method/field references as Lpkg/Class;.name:(sig)
BAD = ['Landroid/view/Window;.setStatusBarColor:', 'Landroid/view/Window;.setNavigationBarColor:',
       'Landroid/view/Window;.setNavigationBarDividerColor:', 'Landroid/view/WindowManager$LayoutParams;.layoutInDisplayCutoutMode:']
hits = collections.defaultdict(set)
win = 0
dd = dexdump()
tmp = tempfile.mkdtemp()
with zipfile.ZipFile(apk) as z:
    dex = [n for n in z.namelist() if re.match(r'classes\d*\.dex$', n)]
    size = sum(z.getinfo(n).file_size for n in dex)
    for n in dex: z.extract(n, tmp)
print(f'DEX: {len(dex)} files, {size/1e6:.1f} MB uncompressed (Play alerts on R8 only from 10 MB)')
if dd:
    for n in dex:
        cls = meth = None
        out = subprocess.run([dd, '-d', os.path.join(tmp, n)], capture_output=True, text=True, errors='replace').stdout
        for line in out.splitlines():
            m = re.search(r"Class descriptor\s*:\s*'([^']+)'", line)
            if m: cls = m.group(1); continue
            m = re.search(r"^\s+name\s*:\s*'([^']+)'", line)
            if m: meth = m.group(1); continue
            for b in BAD:
                if 'Landroid/view/Window;.' in line: win += 1
                if b in line and ('invoke' in line or 'iput' in line):
                    hits[b.split(';.')[1].rstrip(':')].add(f'{real(cls)}.{meth}')
else:
    print('edge-to-edge scan: dexdump not found')
print('EDGE-TO-EDGE deprecated calls:' + ('' if hits else ' none'))
for api, where in sorted(hits.items()):
    print(f'  {api}: {len(where)} place(s)')
    for w in sorted(where)[:25]: print('     ', w)

print(f'  (sanity: {win} calls to android.view.Window found in the DEX)')
a2 = tool('aapt2')
if a2:
    out = subprocess.run([a2, 'dump', 'resources', apk], capture_output=True, text=True, errors='replace').stdout
    style = None; seen = collections.defaultdict(set); styles = 0
    for line in out.splitlines():
        m = re.search(r'resource 0x[0-9a-f]+ (style/\S+)', line)
        if m: style = m.group(1); styles += 1; continue
        m = re.search(r'android:attr/(statusBarColor|navigationBarColor|navigationBarDividerColor|windowLayoutInDisplayCutoutMode|windowTranslucentStatus|windowTranslucentNavigation|enforceStatusBarContrast)', line)
        if m and style: seen[m.group(1)].add(style)
    print(f'  (sanity: {styles} styles read)')
    print('EDGE-TO-EDGE theme attributes in resources:' + ('' if seen else ' none'))
    for k, v in sorted(seen.items()): print(f'  {k}: ' + ', '.join(sorted(v)[:12]))
print('R8: classes that kept their real name, by package (kept / all):')
for pk, n in sorted(total.items(), key=lambda kv: -kept[kv[0]])[:30]:
    if kept[pk]: print(f'  {kept[pk]:5d} / {n:5d}  {pk}')
print(f'  overall {sum(kept.values())} / {sum(total.values())} classes keep their names')

if aab and os.path.exists(aab):
    with zipfile.ZipFile(aab) as z:
        for n in z.namelist():
            if n.endswith('r8.json') or 'com.android.tools' in n and n.endswith('.json'):
                print('AAB', n, ':')
                try:
                    d = json.loads(z.read(n))
                    s = json.dumps(d, indent=1)
                    print(s[:4000])
                except Exception as e:
                    print('  could not read', e)
