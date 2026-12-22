"""Sculpts the RWB helmet for the website from distance fields (no downloaded model) -> assets/3d/helmet.bin (gzipped; the page unpacks it)
   x right, y up, z front. Parts: shell, visor, liner, trim, hard (vents, pivots). Needs numpy, scikit-image, fast-simplification.
   File: uint32 header length, JSON {parts:[{name,v,i}]}, then per part: int16 xyz (/12000), int8 normal xyz + uint8 AO, uint16 index."""
import numpy as np, json, struct, sys
from skimage.measure import marching_cubes
import fast_simplification as fs
sm=lambda a,b,k:(lambda h:np.minimum(a,b)-h*h*k*.25)(np.maximum(k-np.abs(a-b),0)/k)      # smooth union
smx=lambda a,b,k:-sm(-a,-b,k)
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def ell(x,y,z,c,r):
    p=((x-c[0])/r[0],(y-c[1])/r[1],(z-c[2])/r[2]); k0=np.sqrt(p[0]**2+p[1]**2+p[2]**2)+1e-9; k1=np.sqrt((p[0]/r[0])**2+(p[1]/r[1])**2+(p[2]/r[2])**2)+1e-9
    return k0*(k0-1)/k1
def solid(x,y,z):
    w=1-.10*ss(.2,1.1,z)                                    # narrower towards the face
    X=x/w
    a=ell(X,y,z,(0,.14,-.08),(.775,.81,1.03))
    b=ell(X,y,z,(0,-.30,-.05),(.735,.72,.93))
    d=sm(a,b,.30)
    chin=ell(X,y,z,(0,-.46,.42),(.57,.35,.715)); d=sm(d,chin,.17)
    tail=ell(X,y,z,(0,.42,-.80),(.46,.11,.38)); d=sm(d,tail,.18)   # small spoiler
    # flat planes give it an edge: cheek facet and brow
    ax=np.abs(x); facet=(ax*.80+(-y-.30)*.42+(z-.35)*.42)-.745; d=smx(d,facet,.07)
    jaw=(-(y+.47)*.86+(z-.75)*.62)-.33; d=smx(d,jaw,.09)            # undercut of the chin
    return d
def bottom(x,y,z): return -(y+.735+.10*ss(-.2,-1.,z)*-1 - .07*ss(.3,1.,z))
def port(x,y,z,g=0.):                                       # eyeport in (angle, height)
    th=np.arctan2(np.abs(x)*1.12,z-.02); u=th*.86; cy=.12-.05*(u/1.1)**2; top=.265-.055*(u/1.15)**2; bot=-.245+.13*(u/1.15)**2
    c=(top+bot)/2; h=(top-bot)/2+g; q0=np.abs(u)-(1.10+g)+.16; q1=np.abs(y-c-.02)-h+.16
    return np.sqrt(np.maximum(q0,0)**2+np.maximum(q1,0)**2)+np.minimum(np.maximum(q0,q1),0)-.16
def line(d,f,w,dep): return d+dep*np.exp(-(f/w)**2)          # a groove
def shell(x,y,z):
    s=solid(x,y,z); ax=np.abs(x)
    p=port(x,y,z)
    r=ss(-.02,.035,-port(x,y,z,.10)); s=s+.024*r                # the visor sits flush in this step
    s=smx(s,bottom(x,y,z),.05)
    s=np.maximum(s,-(solid(x,y,z)+.075))                     # hollow
    s=smx(s,-p,.035)
    # chin vent: three slots
    for cx in(0,.155,.295):
        q0=np.abs(ax-cx)-.052; q1=np.abs(y+.475+.035*(cx/.3)**2)-.030; sl=np.sqrt(np.maximum(q0,0)**2+np.maximum(q1,0)**2)+np.minimum(np.maximum(q0,q1),0)-.012
        s=smx(s,-np.maximum(sl,-(z-.4)),.02)
    return s
def visor(x,y,z):
    s=solid(x,y,z)+.002; p=port(x,y,z,.092); th=np.arctan2(np.abs(x)*1.12,z-.02)
    ear=np.sqrt((np.arctan2(np.abs(x)*1.12,z-.02)*.86-1.13)**2+(y-.10)**2)-.135    # tongue to the pivot
    p=sm(p,ear,.10)
    v=smx(np.maximum(s,-(s+.030)),p,.012)
    tab=np.sqrt(((np.abs(x)-.0)/2.2)**2+(y+.300)**2)-.026; tab=np.maximum(tab,np.maximum(s-.022,-(s+.02))); tab=np.maximum(tab,-z+.3)
    return sm(v,tab,.03)
def liner(x,y,z):
    s=solid(x,y,z)+.090
    inner=ell(x,y,z,(0,.10,-.06),(.55,.66,.76)); neck=ell(x,y,z,(0,-.55,-.02),(.47,.62,.66)); hole=sm(inner,neck,.1)
    d=smx(smx(s,-hole,.05),bottom(x,y,z)+.05,.06)
    d=smx(d,-port(x,y,z,-.015),.06)
    ax=np.abs(x); d=line(d,ax-.17,.014,.022*ss(.2,.5,y)); d=line(d,y+.16,.014,.022*ss(.4,.1,np.abs(z)))
    d=d+.0035*np.sin(x*60)*np.sin(y*60)*np.sin(z*60)
    return d
def trim(x,y,z):
    s=solid(x,y,z); rim=np.sqrt((bottom(x,y,z)+.0)**2+(s+.034)**2)-.046
    e=np.sqrt((port(x,y,z)-.0)**2+(s+.058)**2)-.030
    return np.minimum(rim,e)
def hard(x,y,z):
    s=solid(x,y,z); ax=np.abs(x)
    pv=np.sqrt((z-.10)**2+(y-.10)**2); d=np.maximum(np.abs(s)-.022,pv-.088); d=smx(d,-(np.sqrt((pv-.050)**2+(s-.024)**2)-.010),.006)
    slot=np.maximum(np.maximum(np.abs(z-.10+ (y-.10)*.6)-.009,pv-.036),-(s-.010)); d=np.maximum(d,-slot)
    # crown scoops
    c=.215-.10*(z+.1); w=np.abs(ax-c)-.044*ss(-.42,.15,z); q=np.maximum(w,np.maximum(s-.030*ss(-.45,.30,z),-(s+.03))); q=smx(q,np.maximum(z-.46,-z-.42),.02); q=smx(q,.3-y,.02); slot=np.maximum(np.abs(ax-c)-.030,np.maximum(np.abs(s-.012)-.008,.33-z)); q=np.maximum(q,-slot); d=np.minimum(d,q)
    # rear exhaust
    q=np.sqrt(np.maximum(ax-.17,0)**2+(y-.40)**2)-.028; q=np.maximum(q,np.maximum(np.abs(s)-.018,z+.6)); d=np.minimum(d,q)
    # chin mesh behind the slots
    m=np.maximum(np.abs(s+.055)-.010,np.maximum(ax-.38,np.maximum(np.abs(y+.48)-.06,.4-z))); d=np.minimum(d,m)
    return d
parts={'shell':(shell,26000),'visor':(visor,7000),'liner':(liner,6000),'trim':(trim,4500),'hard':(hard,9000)}
N=float(sys.argv[2]) if len(sys.argv)>2 else .0105
gx=np.arange(-.95,.95+N,N,dtype=np.float32); gy=np.arange(-.95,1.15+N,N,dtype=np.float32); gz=np.arange(-1.25,1.25+N,N,dtype=np.float32)
out=[];blob=b''
allf=lambda x,y,z:np.minimum(np.minimum(shell(x,y,z),visor(x,y,z)),np.minimum(liner(x,y,z),hard(x,y,z)))
for name,(f,tri) in parts.items():
    vol=np.empty((len(gx),len(gy),len(gz)),np.float32)
    Y,Z=np.meshgrid(gy,gz,indexing='ij')
    for i,x in enumerate(gx): vol[i]=f(np.full_like(Y,x),Y,Z)
    v,t,_,_=marching_cubes(vol,0.); v=v*N+np.array([gx[0],gy[0],gz[0]]); t=t[:,::-1]
    def grad(p,e=.0035):
        g=np.stack([f(*(p+np.eye(3)[k]*e).T)-f(*(p-np.eye(3)[k]*e).T) for k in range(3)],1)/(2*e); return g
    def snap(p,n=3):
        for _ in range(n):
            g=grad(p); l=(g**2).sum(1)+1e-6; s=np.clip(f(*p.T)/l,-.006,.006); p=p-g*s[:,None]
        return p
    v=snap(v); v2,t2=fs.simplify(v.astype(np.float32),t.astype(np.int32),target_count=tri,agg=3); v2=snap(v2.astype(np.float64),2)
    g=grad(v2); n=g/(np.linalg.norm(g,axis=1)[:,None]+1e-9)
    # split hard edges: where a face disagrees with the smooth normal, use the face normal
    fn=np.cross(v2[t2[:,1]]-v2[t2[:,0]],v2[t2[:,2]]-v2[t2[:,0]]); fn/=np.linalg.norm(fn,axis=1)[:,None]+1e-12
    if (fn*n[t2[:,0]]).sum(1).mean()<0: t2=t2[:,::-1]; fn=-fn
    P=v2[t2].reshape(-1,3); M=n[t2].reshape(-1,3); FN=np.repeat(fn,3,0); bad=(M*FN).sum(1)<.55; M[bad]=FN[bad]
    ao=np.zeros(len(P))
    for h,wt in((.03,.22),(.07,.26),(.14,.28),(.26,.24)): ao+=wt*np.clip(allf(*(P+M*(h+.004)).T)/h,0,1)
    q=np.concatenate([np.round(P*12000),np.round(M*127),np.round(ao*255)[:,None]],1).astype(np.int32)
    u,ix=np.unique(q,axis=0,return_inverse=True); ix=ix.ravel()
    print(name,len(u),'verts',len(t2),'tris'); assert len(u)<65536
    pad=np.zeros((len(u),1),np.int16)
    blob+=np.concatenate([u[:,:3].astype(np.int16),pad],1).tobytes()+np.concatenate([u[:,3:6].astype(np.int8).view(np.uint8),u[:,6:7].astype(np.uint8)],1).tobytes()
    b=ix.astype(np.uint16).tobytes(); blob+=b+b'\0'*(-len(b)%4); out.append({'name':name,'v':len(u),'i':len(ix)})
h=json.dumps({'parts':out}).encode(); h+=b' '*(-len(h)%4)
import gzip; open(sys.argv[1],'wb').write(gzip.compress(struct.pack('<I',len(h))+h+blob,9))
