import json,re,sys
# Bodhi's list of 30 Nov 2026 (fog lights, helmets, sprays, jackets, boots, waterproof socks, bags, windscreens, fork covers)
exec(open(__file__.replace('picks_nov30.py', 'picks_nov30_data.py')).read())
P='/home/claude/rwb-website/app/data/store.json'
store=json.load(open(P)); items=store['items']
before=len(items)
# remove throttle locks / cruise control and non-waterproof socks; move waterproof socks to Rain gear
items[:]=[x for x in items if not x['c'].startswith('Throttle') and not (x.get('s')=='Socks' and not re.search(r'waterproof|\bwp\b',x['n'],re.I))]
for x in items:
    if x.get('s')=='Socks': x['c']='Rain gear'; x['s']='Waterproof socks'
base=lambda u: re.sub(r'^https?://(www\.)?','',u.split('?')[0]).rstrip('/')
have={base(x['l']) for x in items}; names={x['n'].lower() for x in items}
nxt=max(x['i'] for x in items)+1; T='2026-11-30T12:00:00+00:00'; DATE='30 Nov 2026'
def w(u): return u if 'flixcart' in u or 'wp.com' in u or not 'cdn.shopify' in u else u+('&' if '?' in u else '?')+'width=600'
new=[]
def add(n,c,s,p,l,m,d):
    global nxt
    if base(l) in have: print('dup',n,file=sys.stderr); return
    x={'i':nxt,'n':n,'c':c,'p':p,'l':l,'t':T,'d':d+' · Price as on '+DATE,'m':w(m)}
    if s: x['s']=s
    new.append(x); have.add(base(l)); nxt+=1
for h,hd,n,c,s,br in S:
    if hd=='randy-sun-waterproof-socks-knee-high-x-217': continue   # already in the store (Bikester copy)
    p,m=SH[hd]; d=(br+' · ' if br else '')+'Sold by '+SOLD[h]
    if c=='Crash guards' or c=='Windscreens and wind visors': d=(br+' · ' if br else '')+('For Ronin · Genuine TVS · ' if h=='shop.tvsmotor.com' else 'Universal · ')+'Sold by '+SOLD[h] if h!='shop.tvsmotor.com' else 'TVS · For Ronin · Genuine · Sold by TVS Motor'
    add(n,c,s,p,f'https://{h}/products/{hd}',m,d)
for l,n,c,s,p,m,d in O: add(n,c,s,p,l,m,d)
items+=new; store['v']='2026-11-30'
json.dump(store,open(P,'w'),ensure_ascii=False,separators=(',',':'))
print(before,'->',len(items),'added',len(new))
for x in new: print(x['i'],x['c'],'|',x.get('s'),'|',x['p'],x['n'],'|',x['d'])
