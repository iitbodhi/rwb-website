import json,re
BANDS=[(0,999,'<1k'),(1000,1999,'1-2k'),(2000,2999,'2-3k'),(3000,3999,'3-4k'),(4000,4999,'4-5k'),(5000,7499,'5-7.5k'),(7500,9999,'7.5-10k'),(10000,14999,'10-15k'),(15000,24999,'15-25k'),(25000,10**9,'25k+')]
def band(p): return next(b for lo,hi,b in BANDS if lo<=p<=hi)
SPARE=r'visor|pinlock|cheek ?pad|liner|spoiler|vent set|insert|mechanism|chin ?curtain|breath|replacement|spare|lens|shield for|base plate|ratchet|buckle|strap only|screw|kit for helmet|helmet lock|helmet bag|helmet holder|helmet hook|cleaner|polish|sticker|decal|tear.?off'
BIKES=r'royal enfield|\bre\b|himalayan|ktm|duke|bmw|kawasaki|ninja|yamaha|\br15\b|mt.?15|fz|honda|cb\d|suzuki|v.?strom|triumph|speed 400|scrambler|harley|benelli|bajaj|pulsar|dominar|hero|xpulse|apache|\brtr\b|jawa|yezdi|interceptor|continental|meteor|classic 350|hunter|guerrilla|super meteor|shotgun|aprilia|ducati|husqvarna|svartpilen|vitpilen|keeway|hyosung|tvs'
def cls(t,v):
    x=t.lower()
    if re.search(r'sidestand|side stand|reservoir|master cylinder|exhaust|frame slider|crash ?guard|crash bar|radiator|sump|caliper|lever|mirror|headlight|fog|indicator|number plate|license|handle ?bar|footrest|foot peg|seat cowl|fender|mud ?guard|chain|sprocket|brake|clutch|filter|tyre|tire|battery',x): return None
    if re.search(r'\bkids?\b|\bchild|toddler|bicycle|cycling|\bcycle\b|sunglass|goggle|wallet|keychain|key ?chain|\bmug\b|t.?shirt|\bcap\b|beanie|hoodie|sweatshirt|patch|poster|gift card|tumbler|bottle|umbrella',x): return None
    if re.search(r'rain ?cover|raincover|replacement|\bextra\b|dry bags \(|fixing strap|adapter|monopod|insta360|open box|pouch|tool roll|heat shield|waist strap|shoulder strap|strap keeper|racing suit|mounting base|harness|hexapod|expander|1pc|one piece|jacket cover|\bmini helmet|miniature|helmet backpack|helmet holding|cable lock|recovery|rear pull|combo - ',x): return None
    if re.search(r'bluarmor|blu armor|route ?95',x) and re.search(r'c\d0|hs\d|duocomm|intercom|bluetooth|device',x):
        if re.search(r'kit',x): return None
        return ('Mesh intercoms',None) if re.search(r'c50|c60|c40',x) else ('Bluetooth headsets',None)
    if re.search(r'helmet',x) and re.search(r'balaclava',x): return ('Base layers and balaclavas','Balaclavas and neck warmers')
    if re.search(r'smart',x) and re.search(r'helmet',x) and not re.search(r'device|kit|headset',x): return ('Helmets','Full face')
    if re.search(r'helmet',x) and not re.search(r'\bff\d|of\d',x) and re.search(r'intercom|bluetooth|communication',x): return ('Mesh intercoms',None) if re.search(r'mesh',x) else ('Bluetooth headsets',None)
    if re.search(r'helmet|\b(ff|of|mx)\d{3}\b|^k5r\b|^gp.?r\b',x):
        if re.search(SPARE,x) or re.search(r'helmet (bag|lock|holder|camera|mount|intercom|headset|speaker|light)|for helmet|helmet cover|helmet hanger|helmet cleaner',x): return None
        if re.search(r'modular|flip|gullwing|scope|valiant|strobe|horizon|icon\b',x): return ('Helmets','Modular (flip-up)')
        if re.search(r'off.?road|motocross|\bmx\d|\bmx\b|x.?cross|mx436|mx701|enduro|dual.?sport|adventure|\badv\b|pioneer|explorer|allterra|subverter|scorpion',x): return ('Helmets','Off-road and dual sport')
        if re.search(r'open.?face|half.?face|\bjet\b|\bhf\b|3/4|of\d{3}|copter|kylo|retro jet|gtj|airflow|bob',x): return ('Helmets','Open face and half face')
        return ('Helmets','Full face')
    if re.search(r'intercom|mesh comm|headset|communicat|\bsena\b|cardo|bluarmor c\d|c50|c30|h20|helmet speaker',x) and not re.search(r'mount|bracket|clip|cable|charger|spare|replacement',x):
        if re.search(r'mesh',x) or re.search(r'cardo packtalk|sena 50|50s|50r|c50|spider|neo|packtalk',x): return ('Mesh intercoms',None)
        return ('Bluetooth headsets',None)
    if re.search(SPARE,x) and not re.search(r'rain|jacket|glove',x): return None
    if re.search(r'rain',x) and re.search(r'jacket|pant|trouser|suit|over ?boot|boot cover|glove cover|overglove|hoodie|poncho|coat',x):
        if re.search(r'boot|shoe|glove',x): return ('Rain gear','Boot and glove covers')
        if re.search(r'suit|set|combo',x): return ('Rain gear','Rain suits')
        if re.search(r'pant|trouser',x): return ('Rain gear','Rain pants')
        return ('Rain gear','Rain jackets')
    if re.search(r'glove',x) and not re.search(r'inner|liner|glove box|glove cover',x):
        if re.search(r'waterproof|winter|h2o|thermal|tundra|dry ?ice|heated',x): return ('Riding gloves','Waterproof and winter')
        if re.search(r'off.?road|motocross|\bmx\b|dual.?sport|enduro|trail|holeshot|gravel|dirt',x): return ('Riding gloves','Off-road and dual sport')
        if re.search(r'leather|race|racing|track|knox|gp\b',x): return ('Riding gloves','Leather and racing')
        if re.search(r'mesh|summer|\bair\b|airwave|air gt',x): return ('Riding gloves','Mesh')
        if re.search(r'short|urban|city|street|commut|fingerless',x): return ('Riding gloves','Short and urban')
        return ('Riding gloves','Touring')
    if re.search(r'shoe cover|boot cover|over ?boots?|cover for gloves|glove cover',x): return ('Rain gear','Boot and glove covers')
    if re.search(r'\bboots?\b|riding shoe|shoes?\b|sneaker',x) and not re.search(r'bag|lace|sock|insole|polish',x):
        if re.search(r'shoe|sneaker|urban',x): return ('Riding boots','Riding shoes')
        if re.search(r'off.?road|motocross|\bmx\b|enduro|trail',x): return ('Riding boots','Off-road')
        if re.search(r'short|ankle|\bmid\b|combat',x): return ('Riding boots','Short and ankle')
        return ('Riding boots','Touring')
    if re.search(r'sock',x): return ('Base layers and balaclavas','Socks')
    if re.search(r'balaclava|neck ?warmer|neck ?gaiter|buff\b|bandana|face mask|tubular',x): return ('Base layers and balaclavas','Balaclavas and neck warmers')
    if re.search(r'base ?layer|thermal|compression|mid.?layer|inner ?wear',x): return ('Base layers and balaclavas','Base layers')
    if re.search(r'knee|shin',x) and re.search(r'guard|protect|armou?r|pad|slider',x) and not re.search(r'knee ?slider',x): return ('Body armour and knee guards','Knee guards')
    if re.search(r'elbow|shoulder',x) and re.search(r'guard|protect|armou?r|pad',x): return ('Body armour and knee guards','Elbow and shoulder')
    if re.search(r'chest|back protector|back armou?r|spine|roost|body armou?r|armou?r (vest|jacket)|bionic|hip protector',x) and not re.search(r'jacket|pant',x): return ('Body armour and knee guards','Back and chest')
    if re.search(r'\bff\d{3}',x) and re.search(r'jean',x): return None
    if re.search(r'protector for riding jacket|body armou?r jacket|protective body armou?r',x): return ('Body armour and knee guards','Back and chest')
    if re.search(r'jean|denim',x) and re.search(r'riding|motorcycle|moto|pant|jean',x): return ('Riding pants','Riding jeans')
    if re.search(r'pant|trouser',x):
        if re.search(r'off.?road|motocross|\bmx\b|enduro|trailcraft',x): return ('Riding pants','Off-road')
        if re.search(r'mesh|summer|\bair\b',x): return ('Riding pants','Mesh')
        return ('Riding pants','Touring')
    if re.search(r'jacket|riding suit|1pc|one.?piece',x) and not re.search(r'jacket bag|lining only',x):
        if re.search(r'leather',x): return ('Riding jackets','Leather')
        if re.search(r'mesh|summer|\bair\b|\bvent',x): return ('Riding jackets','Mesh')
        if re.search(r'waterproof|h2o|all.?weather|laminat|drystar|gore|3.?season|all.?season|storm|tornado',x): return ('Riding jackets','Waterproof')
        if re.search(r'urban|city|casual|hoodie|denim|cafe|street|bomber|shirt|flannel|warm|fleece',x): return ('Riding jackets','Urban and casual')
        return ('Riding jackets','Touring')
    if re.search(r'tank ?bag|tankbag|tank lock',x):
        if re.search(r'magnet',x) and not re.search(r'non.?magnet',x): return ('Tank and handlebar bags','Magnetic tank bags')
        if re.search(r'ring|lock',x) and not re.search(r'bag',x): return None
        return ('Tank and handlebar bags','Strap-on tank bags')
    if re.search(r'handlebar bag|bar bag',x): return ('Tank and handlebar bags','Handlebar bags')
    if re.search(r'saddle ?bag|pannier|side ?bag',x) and not re.search(r'stay|rack|bracket|mount|frame',x):
        if re.search(r'alumin|hard|box',x): return ('Saddle bags and saddle stays','Hard panniers')
        if re.search(BIKES,x) and not re.search(r'universal',x): return None
        return ('Saddle bags and saddle stays','Soft saddle bags')
    if re.search(r'tail ?bag|tailbag|seat bag|duffel|dry bag|roll bag|tail pack|pod\b|stacker|grab tail',x): return ('Tail bags',None)
    if re.search(r'top ?box|top case|topcase|tail box',x) and not re.search(r'plate|bracket|mount|rack|lock|backrest|pad',x): return ('Top boxes and top racks','Top boxes')
    if re.search(r'hydration',x) and not re.search(r'clean|tube|bite|valve',x): return ('Backpacks and hydration packs','Hydration packs')
    if re.search(r'thigh|waist|sling|leg bag|belt bag|hip',x) and re.search(r'bag|pack|pouch',x): return ('Backpacks and hydration packs','Waist, sling and thigh bags')
    if re.search(r'backpack|back pack|rucksack',x): return ('Backpacks and hydration packs','Backpacks')
    if re.search(r'bungee|cargo net|luggage net|tie.?down|rok ?strap|strap',x) and not re.search(r'helmet|chin',x): return ('Bungee cords and cargo nets',None)
    return None
GEARCATS=['Helmets','Riding jackets','Riding pants','Riding gloves','Riding boots','Rain gear','Base layers and balaclavas','Body armour and knee guards','Mesh intercoms','Bluetooth headsets','Saddle bags and saddle stays','Tail bags','Tank and handlebar bags','Top boxes and top racks','Backpacks and hydration packs','Bungee cords and cargo nets']
