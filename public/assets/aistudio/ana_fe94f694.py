import pandas as pd,numpy as np,sys,exp06 as X
r=X.load()[0]
def boot(m,rng): 
    v=m.values; return np.percentile([v[rng.integers(0,len(v),len(v))].mean() for _ in range(2000)],[2.5,97.5])
def rep(n):
    d=pd.read_pickle(f'res_{n}.pkl'); print('##',n,'fallback',d.groupby(['mode','level']).fallback.mean().round(4).loc[lambda s:s>0].to_dict())
    out={}
    for mode in ('loo','oracle'):
        q=d[d['mode']==mode]; s=q.pivot_table(index='sub',columns='level',values='dE',aggfunc='mean')
        for l in s: 
            rng=np.random.default_rng(X.SEED); c=boot(s[l],rng); z=q[q.level==l]; print(f"{mode:6s} {l:4s} mean {s[l].mean():.3f} [{c[0]:.3f},{c[1]:.3f}] med {z.dE.median():.2f} p90 {z.dE.quantile(.9):.2f} dL {z.dL.mean():.2f} da {z.da.mean():.2f} db {z.db.mean():.2f}")
        for nm,a,b in [('D_light','S1','S5'),('D_exposure','S1','S2'),('S1-S4','S1','S4')]:
            if a in s and b in s:
                x=s[a]-s[b]; c=boot(x,np.random.default_rng(X.SEED)); v='GO' if x.mean()>=1 and c[0]>.5 else 'KILL' if x.mean()<.5 else 'INCONCLUSIVE'; print(f"   {mode} {nm} {x.mean():.3f} [{c[0]:.3f},{c[1]:.3f}] {v if nm!='S1-S4' else ''}")
    return d
for n in sys.argv[1:]:
    d=rep(n)
    if n=='gate':
        q=d[d['mode']=='loo'].copy(); q['eth']=r.eth.values[q.rec]; L=r[['L','b']].astype(float).values[q.rec]; q['ita']=pd.cut(np.degrees(np.arctan2(L[:,0]-50,L[:,1])),[-91,-30,10,28,41,55,91],labels=['Dark','Brown','Tan','Inter','Light','VLight'])
        for g in ('eth','ita'):
            t=q.pivot_table(index=g,columns='level',values='dE',observed=True).round(2); t['n']=q.groupby(g,observed=True)['sub'].nunique(); t['D_light']=t.S1-t.S5; t['D_exp']=t.S1-t.S2; print(t.to_string())
        c=q.pivot_table(index='cam',columns='level',values='dE'); print('per-camera D_light',(c.S1-c.S5).min().round(2),(c.S1-c.S5).max().round(2),'D_exp',(c.S1-c.S2).min().round(2),(c.S1-c.S2).max().round(2))
