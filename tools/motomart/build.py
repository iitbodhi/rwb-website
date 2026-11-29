import json,re,random,sys,collections
sys.path.insert(0,'/home/claude/cur')
from pick import main, HOSTBRAND
from fkpicks import FK
from cls import BANDS, band
BODHI='299fdedb-95e6-44c9-8676-e99e80d105a0'
GEAR={'Helmets','Riding jackets','Riding pants','Riding gloves','Riding boots','Rain gear','Base layers and balaclavas','Body armour and knee guards','Mesh intercoms','Bluetooth headsets','Saddle bags and saddle stays','Tail bags','Tank and handlebar bags','Top boxes and top racks','Backpacks and hydration packs','Bungee cords and cargo nets'}
STORE={'bikesterglobal.com':'Bikester','www.rynoxgears.com':'Rynox','www.viaterragear.com':'ViaTerra','www.cramster.in':'Cramster','www.axorhelmets.com':'Axor','www.ls2helmetsindia.com':'LS2 India','nhkindia.com':'NHK India','thebluarmor.com':'BluArmor','www.kriega.in':'Kriega India','www.carbonracing.in':'Carbon Racing','www.grandpitstop.com':'Grand Pitstop'}
DATE='Price as on 29 Nov 2026'
img=json.load(open('img.json')); cur=json.load(open('cur.json')); fk={r[0]:r for r in json.load(open('fk.json'))}
items=[]; seen=set()
# 1. existing curated rows: keep bike parts & non-gear; in gear categories keep only TVS / Ronin-specific ones
kept=dropped=0
for r in cur:
    id_,n,c,s,p,d,l,m,u,t=r
    if u!=BODHI: continue
    if c in GEAR and not re.search(r'ronin|tvs',(n+' '+(d or '')+' '+l),re.I): dropped+=1; continue
    items.append(dict(n=n,c=c,s=s,p=p,d=d,l=l,m=m,t=t,old=id_)); seen.add(l); kept+=1
# 2. store picks
now='2026-11-29T12:00:00+00:00'
def ts(k): return f'2026-11-29T{11-k//3600%10:02d}:{59-k//60%60:02d}:{59-k%60:02d}+00:00'
k=0
for r in main():
    l=f"https://{r['h']}/products/{r['handle']}"
    if l in seen: continue
    u=img.get(f"{r['h']}|{r['handle']}") or ''
    if not u: continue
    if u.startswith('//'): u='https:'+u
    u+=('&' if '?' in u else '?')+'width=600'
    items.append(dict(n=r['name'],c=r['c'],s=r['s'],p=r['p'],d=f"{r['brand']} · Sold by {STORE.get(r['h'],r['h'])} · {DATE}",l=l,m=u,t=None,new=True)); seen.add(l)
# 3. flipkart budget picks
for pid,c,s,n in FK:
    f=fk.get(pid)
    if not f or f[7]!='IN_STOCK': continue
    l='https://www.flipkart.com'+f[5]
    if l in seen: continue
    items.append(dict(n=n,c=c,s=s,p=f[2],d=f"{n.split()[0] if n.split()[0]!='Royal' else 'Royal Enfield'} · Rated {f[3]} by {f[4]:,} buyers on Flipkart · Sold by Flipkart · {DATE}",l=l,m=f[6],t=None,new=True)); seen.add(l)
DROP=re.compile(r'^(Randy Sun X-216|Viaterra Kruger Motorcycle Riding|Viaterra Condor 2 Up 100%|Viaterra Rtw Series)',re.I)
items=[x for x in items if not DROP.search(x['n'])]
FIX=[(r'Fly Non', 'Tank and handlebar bags','Strap-on tank bags'),(r'Thermo Rain','Rain gear','Boot and glove covers'),(r'BBG Marshal','Riding jackets','Waterproof'),
 (r'Silk Route','Helmets','Open face and half face'),(r'Ronin Edition Mesh','Riding jackets','Mesh'),(r'Canvas Cross Bag','Backpacks and hydration packs','Waist, sling and thigh bags'),
 (r'Ronin-Tank Bag','Tank and handlebar bags','Strap-on tank bags'),(r'Saddle (Bag )?Stay','Saddle bags and saddle stays','Saddle stays'),(r'TVS Ronin Saddle Bag','Saddle bags and saddle stays','Soft saddle bags'),
 (r'Backrest$','Top boxes and top racks','Backrests'),(r'Rear Rack|Back Carrier|Touring Kit|Downtown Kit','Top boxes and top racks','Top racks and carriers')]
for x in items:
    for pat,c,sub in FIX:
        if re.search(pat,x['n'],re.I) and (x['c']==c or not x.get('s')): x['c'],x['s']=c,sub; break
random.seed(29)
news=[x for x in items if x.get('new')]; random.shuffle(news)
for i,x in enumerate(news): x['t']=ts(i*7)
items.sort(key=lambda x:x['t'] or '',reverse=True)
out=[]
for i,x in enumerate(items,1):
    x['n']=re.sub(r'\s*\+\s*LS2 Helmet Back ?Pack Free','',x['n']); x['n']=re.sub(r'\s*\(ECE[^)]*\)|\s*-\s*06$|\s+0\d$','',x['n']).strip(' -')
    o={'i':i,'n':x['n'],'c':x['c'],'p':x['p'],'l':x['l'],'t':x['t']}
    if x.get('s'): o['s']=x['s']
    if x.get('d'): o['d']=x['d']
    if x.get('m'): o['m']=x['m']
    out.append(o)
json.dump({'v':'2026-11-29','items':out},open('/home/claude/rwb-website/app/data/store.json','w'),ensure_ascii=False,separators=(',',':'))
json.dump([x['old'] for x in items if x.get('old')]+[], open('keep_ids.json','w'))
print('kept',kept,'dropped',dropped,'total',len(out), 'gear',sum(1 for o in out if o['c'] in GEAR))
