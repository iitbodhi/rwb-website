import re,json,subprocess,os,hashlib
from PIL import Image
import sys
D=sys.argv[1] if len(sys.argv)>1 else './'   # folder with the two catalogue PDFs from rwb-media maint/pdfs/2026-12
CAT={'a':os.path.join(D,'tvs-ronin-base-mid-top-part-number-guide-edd73fe3.pdf'),'b':os.path.join(D,'tvs-ronin-mid-top-variant-part-number-8f32a963.pdf')}
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../app/data/parts'); os.makedirs(OUT,exist_ok=True)
def fix(t): return re.sub(r'\s+',' ',t).strip()
data={'figs':{},'rows':[]}
seen_img={}
for c,pdf in CAT.items():
    n=int(re.search(r'Pages:\s+(\d+)',subprocess.run(['pdfinfo',pdf],capture_output=True,text=True).stdout).group(1))
    figpage={}; prev_rm=''
    for p in range(1,n+1):
        txt=subprocess.run(['pdftotext','-f',str(p),'-l',str(p),'-layout',pdf,'-'],capture_output=True,text=True).stdout
        fig=None
        for ln in txt.splitlines():
            m=re.search(r'FIG\.\s*NO\.\s*(\d+)\s+(.+?)\s+FIG\.\s*NO\.?\s*\d+',ln)
            if m:
                fig=int(m.group(1)); figpage.setdefault(fig,p)
                data['figs'].setdefault(c,{}).setdefault(str(fig),{'t':fix(m.group(2)).title().replace('Assy.','Assy').replace(' Lh ',' LH ').replace(' Rh',' RH').replace('Abs','ABS').replace('Ch.','CH').replace(' Lh',' LH')})
                continue
            m=re.search(r'(?:^|\s{2,})(\d{1,3}[A-Z]?)\s+([A-Z0-9][A-Z0-9/-]{5,}|-{2,})\s+(\S.*?)\s{2,}(\d+|AR|A/R)\b(?:\s{2,}(.*?))?\s*$',ln)
            if m and fig:
                rm=fix(m.group(5) or '')
                if rm in ('"','“','”'): rm=prev_rm
                prev_rm=rm
                pn=m.group(2)
                if pn.startswith('--'): continue
                if re.match(r'REF',rm,re.I) and 'COLOUR' not in rm.upper(): rm=''   # refer-to notes aren't useful to riders
                data['rows'].append([c,fig,m.group(1),pn,fix(m.group(3)),m.group(4),rm])
    # diagrams
    for fig,p in figpage.items():
        subprocess.run(['pdftoppm','-f',str(p),'-l',str(p),'-r','150','-png',pdf,'/tmp/fp'],check=True)
        f=[x for x in os.listdir('/tmp') if x.startswith('fp') and x.endswith('.png')][0]
        im=Image.open('/tmp/'+f).convert('RGB'); os.remove('/tmp/'+f)
        W,H=im.size; crop=im.crop((0,int(H*.07),int(W*.47),int(H*.9)))
        h=hashlib.md5(crop.resize((64,64)).tobytes()).hexdigest()
        name=f'{c}{fig:02d}.webp'
        crop.save(f'{OUT}/{name}','WEBP',quality=62,method=6)
        data['figs'][c][str(fig)]['img']=name
json.dump(data,open(OUT+'/../parts.json','w'),separators=(',',':'),ensure_ascii=False)
print(len(data['rows']))
