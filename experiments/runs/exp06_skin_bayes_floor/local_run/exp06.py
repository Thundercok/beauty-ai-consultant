import numpy as np,pandas as pd,glob,os,ctypes,json,colour,sys,time,hashlib
from multiprocessing import Pool
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from exp04_spectral_camera_validation import delta_e_2000
SEED=20260601; WL=np.arange(400,701,10); LN2=np.log(2); HERE=os.path.dirname(os.path.abspath(__file__))
lib=ctypes.CDLL(HERE+'/post.so'); P=lambda a:a.ctypes.data_as(ctypes.c_void_p); cf=ctypes.c_float
def post(LX,lpl,o,s,R,gk=None,bufs={}):
    L,_,N=LX.shape
    if bufs.get('n',0)<L*N: bufs.update(n=L*N,a=np.empty(L*N,'f4'),b=np.empty(L*N,'f4'))
    out=np.zeros(N+1); o=np.asarray(o,'f4'); lpl=np.asarray(lpl,'f4')
    lib.post(P(LX),P(lpl),L,N,P(o),cf(s),cf(R),0 if gk is None else 1,cf(gk or 0),P(out),P(bufs['a']),P(bufs['b'])); return out[:N],out[N]
def lights():
    sh=colour.SpectralShape(400,700,10); cm=colour.MSDS_CMFS['CIE 1931 2 Degree Standard Observer'].copy().align(sh).values
    G={'A':['A'],'D':['D50','D55','D65','D75'],'FL':['FL%d'%i for i in range(1,13)]+['FL3.%d'%i for i in range(1,16)],'LED':['LED-B1','LED-B2','LED-B3','LED-B4','LED-B5','LED-BH1','LED-RGB1','LED-V1','LED-V2']}
    E=[];g=[];nm=[]
    for k,v in G.items():
        for n in v: s=colour.SDS_ILLUMINANTS[n].copy().align(sh).values; E.append(s/(s@cm[:,1]));g.append(k);nm.append(n)
    return np.array(E),np.array(g),nm
def cams():
    fs=sorted(glob.glob(HERE+'/phones/*.txt')); return [os.path.basename(f)[:-4] for f in fs],np.array([[[float(v) for v in l.split()] for l in open(f) if l.strip()] for f in fs])
def load():
    r=pd.read_csv(HERE+'/issa.csv.gz').rename(columns=lambda c:int(c) if c.isdigit() else c); r=r[r['loc'].isin([2,6])].reset_index(drop=True)
    S=r[list(WL)].astype(float).values/100; sid=r.groupby(['org','sub']).ngroup().values
    d=pd.DataFrame(S).groupby(list(range(31))).ngroup().values
    shared=pd.Series(sid).groupby(d).transform('nunique').values>1
    return r,S,sid,shared,r[['L','a','b']].astype(float).values
def logpred(S,E,C,iD): # -> [cam][light,3,N]
    C=C/np.einsum('w,kwc->kc',E[iD],C)[:,None]
    return np.log(np.einsum('nw,lw,kwc->klcn',S,E,C,optimize=True)).astype('f4').copy(order='C')
def setup():
    r,S,sid,shared,Lab=load(); E,grp,nm=lights(); cn,C=cams(); return r,S,sid,shared,Lab,E,grp,nm,cn,C,logpred(S,E,C,nm.index('D65'))
def prior(grp,kind='group'):
    if kind=='group': w=np.array([1/(grp==g).sum() for g in grp])
    elif kind=='spectra': w=np.ones(len(grp))
    else: w=np.isin(grp,kind.split('+'))*np.array([1/(grp==g).sum() for g in grp])
    with np.errstate(divide='ignore'): return np.maximum(np.log(w/w.sum()),-1e30),w/w.sum()
def rot(v,ang,rng):
    v=v/np.linalg.norm(v); t=rng.normal(size=3); t-=t@v*v; t/=np.linalg.norm(t); return v*np.cos(ang)+t*np.sin(ang)
_Z=None
def init(): global _Z,_D; _Z=setup(); L=_Z[4]; _D=np.stack([delta_e_2000(np.broadcast_to(L[i],L.shape),L) for i in range(len(L))]).astype('f4')
def subj_job(a):
    si,levels,noise,stop,lk,ncam=a; r,S,sid,shared,Lab,E,grp,nm,cn,C,LX=_Z; lpl,w=prior(grp,lk); R=stop*LN2
    rng=np.random.default_rng([SEED,si]); i=rng.choice(np.flatnonzero(sid==si)); W=[];key=[]
    own=(sid==si)|shared if shared[i] else (sid==si)
    for k in rng.permutation(len(cn))[:ncam]:
        l=rng.choice(len(E),p=prior(grp,'group')[1] if lk=='group' else w); g=rng.uniform(-1,1)*R; eps=rng.normal(size=3); u=rng.normal(size=2); sd=rng.integers(1<<31)
        o=LX[k,l,:,i]+g+noise*eps;
        Lr=_ER[k]
        for q in levels:
            one=np.full(len(E),-1e30); one[l]=0
            if q=='S0':
                ps=[post(LX[m],lpl,o,noise,R) for m in range(len(cn))]; b=max(p[1] for p in ps); p=sum(x*np.exp(max(y-b,-700)) for x,y in ps)
            elif q=='S1': p=post(LX[k],lpl,o,noise,R)[0]
            elif q=='S2': p=post(LX[k],lpl,o,noise,R,g)[0]
            elif q=='S5': p=post(LX[k],one,o,noise,R)[0]
            elif q=='S4': p=post(LX[k],one,o,noise,R,g)[0]
            elif q=='B0': p=np.ones(len(Lab))
            elif q[:2]=='S3':
                dl=np.radians(float(q[2:])); v=rot(Lr[l],dl*np.hypot(*u)/np.sqrt(2),np.random.default_rng(sd)); an=np.arccos(np.clip(Lr@v/np.linalg.norm(Lr,axis=1),-1,1)); p=post(LX[k],np.maximum(lpl-an**2/dl**2,-1e30),o,noise,R)[0]
            for mode in ('oracle','loo'):
                pp=p if mode=='oracle' else np.where(own,0,p)
                if pp.sum()<=0:  # all in-window mass was the subject: fall back is flagged
                    key.append((q,mode,k,1)); W.append(np.ones(len(p))/len(p)); continue
                key.append((q,mode,k,0)); W.append(pp/pp.sum())
    W=np.array(W,'f4'); j=(W@_D).argmin(1); e=_D[i,j]; ab=np.abs(Lab[j]-Lab[i]); return [(si,i,q,m,k,f,float(x),*map(float,c)) for (q,m,k,f),x,c in zip(key,e,ab)]
_ER=None
def init2():
    global _ER; init(); E,C=_Z[5],_Z[9]; iD=_Z[7].index('D65'); Cn=C/np.einsum('w,kwc->kc',E[iD],C)[:,None]; _ER=np.einsum('lw,kwc->klc',E,Cn)
def run(levels,noise=.01,stop=1.,lk='group',ncam=20,nsub=None,pool=None):
    n=_Z[2].max()+1; ids=np.arange(n) if nsub is None else np.random.default_rng(SEED).choice(n,nsub,replace=False)
    out=[x for y in pool.imap_unordered(subj_job,[(int(s),levels,noise,stop,lk,ncam) for s in ids],chunksize=8) for x in y]
    return pd.DataFrame(out,columns='sub rec level mode cam fallback dE dL da db'.split())
