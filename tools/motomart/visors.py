import json,sys
# Visors section (Nov 30 2026). Needs shops.json (visorwala.com + visorpro.in products.json) and official.json ({handle: [price, image]}) fetched from SQL with net.http_get
exec(open(__file__.replace('visors.py', 'visors_list.py')).read())
off=json.load(open('official.json')); shops=json.load(open('shops.json'))
SH={}
for p in shops:
    host='visorpro.in' if 'visorpro' in json.dumps(p['img'] or '')+p['h'] or p['t'].lower().startswith('visorpro') else None
    SH[p['h']]=p
store=json.load(open('/home/claude/rwb-website/app/data/store.json'))
items=store['items']; nxt=max(x['i'] for x in items)+1
SOLD={A:'Axor',L:'LS2 India',N:'NHK India',B:'Bikester',H:'HTRZ Modz',W:'Visorwala',P:'VisorPro'}
BR={A:'Axor',L:'LS2',N:'NHK'}
def w600(u): return u + ('&' if '?' in u else '?') + 'width=600'
DATE='30 Nov 2026'; T='2026-11-30T06:00:00+00:00'
new=[]; miss=[]
for h,hd,vt,name,sub in ITEMS:
    if h in (W,P):
        p=SH.get(hd)
        if not p: miss.append(hd); continue
        v=next((v for v in p['v'] if vt is None or v['t'].strip().lower()==vt.strip().lower()),None)
        if not v: miss.append((hd,vt)); continue
        if v['a']!='true': miss.append(('sold out',hd,vt)); continue
        pr=round(float(v['p'])); img=v.get('img') or p['img']
        link=f'https://{h}/products/{hd}'+(f"?variant={v['id']}" if len(p['v'])>1 else '')
        d=f'Aftermarket · Sold by {SOLD[h]} · Check it fits your helmet model · Price as on {DATE}'
    else:
        pr,img=off[hd]; pr=round(float(pr)); link=f'https://{h}/products/{hd}'
        d=(f'{BR[h]} · ' if h in BR and h not in (A,) else '')+f'Sold by {SOLD[h]} · Price as on {DATE}'
        if h==A: d=f'Sold by Axor · Price as on {DATE}'
    if not img: miss.append(('noimg',hd)); continue
    new.append({'i':nxt,'n':name,'c':'Visors','s':sub,'p':pr,'l':link,'t':T,'d':d,'m':w600(img)}); nxt+=1
print('missing',miss,file=sys.stderr)
# move the 5 existing visor/pinlock items
for x in items:
    if x.get('c')=='Visors, pinlocks and helmet parts':
        x['c']='Visors'; x['s']='Smoke' if 'Smoke' in x['n'] else 'Antifog lens'
# per (sub, budget step) keep max 6 (in list order)
steps=[0,1000,2000,3000,4000,5000,10**9]
cnt={}; keep=[]
for x in items:
    if x.get('c')=='Visors':
        k=(x['s'],next(i for i in range(6) if steps[i]<=x['p']<steps[i+1])); cnt[k]=cnt.get(k,0)+1
for x in new:
    k=(x['s'],next(i for i in range(6) if steps[i]<=x['p']<steps[i+1]))
    if cnt.get(k,0)>=6: print('cap',x['n'],x['p'],file=sys.stderr); continue
    cnt[k]=cnt.get(k,0)+1; keep.append(x)
items+=keep; store['v']='2026-11-30'
json.dump(store,open('/home/claude/rwb-website/app/data/store.json','w'),ensure_ascii=False,separators=(',',':'))
from collections import Counter
print(len(keep),'added; visors total',sum(1 for x in items if x.get('c')=='Visors'),Counter(x['s'] for x in items if x.get('c')=='Visors'))
