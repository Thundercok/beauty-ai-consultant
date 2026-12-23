import exp06 as X,time,sys
from multiprocessing import Pool
J=[('gate',dict(levels=['B0','S1','S2','S4','S5'])),
 ('info',dict(levels=['S0','S1','S31','S32','S33','S35','S5'],ncam=3)),
 ('noise0.5',dict(levels=['S1','S2','S4','S5'],noise=.005,ncam=4)),('noise2',dict(levels=['S1','S2','S4','S5'],noise=.02,ncam=4)),
 ('g0.5',dict(levels=['S1','S2','S5'],stop=.5,ncam=4)),('g0.25',dict(levels=['S1','S2','S5'],stop=.25,ncam=4)),
 ('light_spectra',dict(levels=['S1','S2','S5'],lk='spectra',ncam=4)),('light_D+LED',dict(levels=['S1','S2','S5'],lk='D+LED',ncam=4))]
if __name__=='__main__':
    with Pool(2,X.init2) as p:
        for n,k in J:
            t=time.time(); d=X.run(pool=p,**k) if 0 else None
            import numpy as np,pandas as pd
            args=dict(noise=.01,stop=1.,lk='group',ncam=20); args.update({a:b for a,b in k.items() if a!='levels'})
            o=[x for y in p.imap_unordered(X.subj_job,[(s,k['levels'],args['noise'],args['stop'],args['lk'],args['ncam']) for s in range(2102)],chunksize=8) for x in y]
            pd.DataFrame(o,columns='sub rec level mode cam fallback dE dL da db'.split()).to_pickle(f'res_{n}.pkl'); print(n,round(time.time()-t),'s',len(o),flush=True)
