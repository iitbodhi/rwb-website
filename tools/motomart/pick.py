import json,re,collections,sys
sys.path.insert(0,'/home/claude/cur')
from cls import *
HOSTBRAND={'www.rynoxgears.com':'Rynox','www.viaterragear.com':'ViaTerra','www.cramster.in':'Cramster','www.axorhelmets.com':'Axor','www.ls2helmetsindia.com':'LS2','nhkindia.com':'NHK','thebluarmor.com':'BluArmor','www.kriega.in':'Kriega','www.carbonracing.in':'Carbon Racing','www.grandpitstop.com':'Grand Pitstop'}
BRANDS=[('alpinestars','Alpinestars',3),('dainese','Dainese',3),('shoei','Shoei',3),('arai','Arai',3),('agv','AGV',3),('hjc','HJC',3),('shark','Shark',3),('kyt','KYT',3),('ls2','LS2',3),('mt helmets','MT',2),('mt ','MT',2),('smk','SMK',2),('axor','Axor',2),('nhk','NHK',2),('studds','Studds',1),('steelbird','Steelbird',1),('vega','Vega',1),
 ('rynox','Rynox',3),('viaterra','ViaTerra',3),('kriega','Kriega',3),('givi','Givi',3),('sena','Sena',3),('cardo','Cardo',3),('bluarmor','BluArmor',3),('sas-tec','SAS-TEC',3),('sastec','SAS-TEC',3),('knox','Knox',3),
 ('raida','Raida',2),('solace','Solace',2),('bbg','BBG',2),('dsg','DSG',2),('tarmac','Tarmac',2),('korda','Korda',2),('cramster','Cramster',2),('guardian gears','Guardian Gears',2),('carbon racing','Carbon Racing',2),('adventour','Carbon Racing',2),('clan','Clan',2),('gadsyll','Gadsyll',2),('safe tech','Safe Tech',2),('asg','ASG',2),('midland','Midland',2),('randy sun','Randy Sun',2),('maddog','Maddog',2),('rhinowalk','Rhinowalk',1),
 ('bison','Bison ProGear',1),('scala','Scala',1),('moto arch','Moto Arch',1),('mototech','Mototech',1),('tecza','Tecza',1),('route ?95','Route 95',1),('lone ranger','Lone Ranger',1),('tvs','TVS',1),('revlox','Revlox',1),('tryka','Tryka',1)]
def brand(r):
    if r['h'] in HOSTBRAND:
        n=HOSTBRAND[r['h']]; return n,dict((b[1],b[2]) for b in BRANDS).get(n,0)
    v=(r['v']+' | '+r['t']).lower()
    for k,n,t in BRANDS:
        if re.search(r'(^|\W)'+k,v): return n,t
    if r['h'] in HOSTBRAND:
        n=HOSTBRAND[r['h']]; return n,dict((b[1],b[2]) for b in BRANDS).get(n,0)
    return None,0
def nice(t):
    if t.upper()==t: t=' '.join(w if re.search(r'\d',w) or len(w)<=3 and w in('GT','CE','WP','LS2','BBG','DSG','KYT','HJC','AGV','NHK','SMK','UCS','ADV','MX','II','III','IV','AA','AAA') else w.capitalize() for w in t.split())
    return re.sub(r'\s+',' ',t).strip(' -')
def model(r,b):
    t=re.split(r' - | – |\(',r['t'])[0].lower()
    t=re.sub(re.escape(b.lower()) if b else '^$','',t)
    t=re.sub(r'\b(viaterra|rynox|ls2|axor|helmets?|jackets?|gloves?|boots?|riding|motorcycle|moto|pants?|full face|half face|with|for|men|man|mens|women|womens|ladies|the|level ?\d|ce|certified|class|aa?a?|ece|dot|isi|22\.0\d|universal|waterproof|100%)\b',' ',t)
    toks=[w for w in re.split(r'\W+',t) if w and w not in ('ii','2','3','4','v2','v3','gen')]
    GEN={'tank','motorcycle','universal','waterproof','reflective','hydration','base','rain','bungee','saddle','tail','magnetic','non','knee','elbow','chest','back','safe','thigh','winter','fleece','street','urban','daily','compact','premium','high','performance','sports','sport','soft','semi','extra','quick','cam','lycra','touring','adventure','summer','dual','off','road','women','s','x','pro','air'}
    out=[]
    for w in toks:
        out.append(w)
        if w not in GEN: break
    if r.get('c')!='Helmets' and len(out)==1 and len(toks)>1 and re.fullmatch(r'[a-z]+',out[0]) and out[0] in ('stealth','kruger','compass','condor','fly','ace','claw'): out.append(toks[1])
    return ' '.join(out)
# well-reviewed best-sellers riders in India recommend (forums, YouTube reviews, rider groups): ranked first in their budget step
MUST=r'axor apex|nhk k5r|\bk5r|smk stellar|smk typhoon|ls2 ff320|stream|ls2 ff800|storm|mt thunder|thunder 4|kyt tt.?revo|kyt nf.?r|hjc c10|hjc i71|hjc c71|agv k1|retro jet|kylo|smk gtj|copter|gullwing|scope|x.?cross|mt hummer|hummer|studds|steelbird|vega|ls2 ff352|rookie|axor street|street fighter|air gt|stealth evo|kruger|raida tourer|tourer|air.?x|breeze|ladakh|tornado|spencer|miller|cooper|garda|cypher|outlander|urban x|austin|downtown pro|velocity|mercury|helium|striker gt|tundra|dry ice|versadry|holeshot|roost|grid|k2k|flux|avantur|drift|explorer|discover|pathfinder|tourmaster|stealth|urbanr|g.?star|h2go|b100|rainpro|m200|condor|leh mini|mustang|compass|stacker|claw|element|hammerhead|navigator|optimus|fly magnetic|fly universal|jaws|ace|beetle|hydration backpack|ruckus|quench|reload|sastec|sas.?tec|bionic|safe tech|rage bionic|dual axis|vapour|hyperflex|s.?dry|randy sun|c30|c50|c40|hs3|sena|10s|spider|50s|60s|20s|asg|givi|kriega'
TOP=r'axor apex|\bk5r|ls2 ff320|stream ii|smk stellar|tt.?revo|thunder 4|storm ii|hjc c10|hjc i71|retro jet|gullwing|x.?cross|air gt|stealth evo|kruger|tornado pro|helium gt|h2go|condor|navigator tank|fly magnetic|c30|c50|sastec'
CAP={'Bungee cords and cargo nets':6}
def main(cap=6):
    g=json.load(open('/home/claude/cur/all.json'))
    rows=[]
    for r in g:
        c=cls(r['t'],r['v'])
        if not c: continue
        r['c'],r['s']=c; r['b']=band(r['p'])
        r['brand'],r['tier']=brand(r)
        if r['tier']==0: continue
        r['m']=r['brand']+'|'+model(r,r['brand'])
        rows.append(r)
    # one row per model across stores: brand's own store first, then plain colourway, then lowest price
    best={}
    for r in sorted(rows,key=lambda r:(r['h'] not in HOSTBRAND or HOSTBRAND[r['h']]!=r['brand'], not re.search(r'solid|plain|black|matt',r['t'],re.I), r['p'])):
        best.setdefault((r['c'],r['s'],r['m']),r)
    by=collections.defaultdict(list)
    for r in best.values(): by[(r['c'],r['s'] or '-',r['b'])].append(r)
    picks=[]
    for k,v in by.items():
        cand=sorted(v,key=lambda r:(-(r['tier']+ (2 if re.search(MUST,(r['brand']+' '+r['t']).lower()) else 0)+(3 if re.search(TOP,(r['brand']+' '+r['t']).lower()) else 0)),-r['p']))
        out,bc=[],collections.Counter()
        for r in cand:
            if bc[r['brand']]>=2: continue
            out.append(r); bc[r['brand']]+=1
            if len(out)>=cap: break
        picks+=out
    for c,n in CAP.items():
        xs=sorted([r for r in picks if r['c']==c],key=lambda r:(-r['tier'],r['p']))
        drop=set(id(r) for r in xs[n:]); picks=[r for r in picks if id(r) not in drop]
    for r in picks:
        n=nice(r['t'])
        if r['brand'].lower().split()[0] not in n.lower(): n=r['brand']+' '+n
        r['name']=n[:120]
    return picks
if __name__=='__main__':
    p=main(); json.dump(p,open('/home/claude/cur/picks.json','w'))
    by=collections.defaultdict(list)
    for r in p: by[(r['c'],r['s'] or '-')].append(r)
    with open('/home/claude/cur/review.txt','w') as f:
        for k,v in sorted(by.items()):
            f.write(f'## {k[0]} › {k[1]} ({len(v)})\n')
            for r in sorted(v,key=lambda r:r['p']): f.write(f"  {r['p']:>6} {r['name'][:78]}\n")
    print(len(p))
