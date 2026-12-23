import unittest,numpy as np,exp06 as X
from exp04_spectral_camera_validation import delta_e_2000
SH=[((50,2.6772,-79.7751),(50,0,-82.7485),2.0425),((50,-1.3802,-84.2814),(50,0,-82.7485),1.0),((50,2.5,0),(50,0,-2.5),4.3065),((50,2.5,0),(73,25,-18),27.1492),((60.2574,-34.0099,36.2677),(60.4626,-34.1751,39.4387),1.2644),((22.7233,20.0904,-46.694),(23.0331,14.973,-42.5619),2.0373),((2.0776,.0795,-1.135),(.9033,-.0636,-.5514),.9082)]
class T(unittest.TestCase):
    @classmethod
    def setUpClass(c): X.init2()
    def test_sharma(s):
        for a,b,e in SH: s.assertAlmostEqual(float(delta_e_2000(np.array(a,float),np.array(b,float))),e,places=4)
    def test_bruteforce(s):
        r=np.random.default_rng(0); LX=r.normal(0,.3,(3,3,7)).astype('f4'); lp=np.log([.2,.3,.5]); o=LX[1,:,4]+.2; sg=.1;R=np.log(2)
        g=np.linspace(-R,R,40001); b=np.zeros(7)
        for l in range(3):
            for n in range(7): b[n]+=np.exp(lp[l])*np.exp(-((o-LX[l,:,n])[:,None]-g)**2/(2*sg**2)).prod(0).mean() if 0 else np.exp(lp[l])*np.exp((-((o-LX[l,:,n])[:,None]-g)**2/(2*sg**2)).sum(0)).mean()
        p=X.post(LX,lp,o,sg,R)[0]; np.testing.assert_allclose(p/p.sum(),b/b.sum(),atol=1e-4)
        p=X.post(LX,lp,o,sg,R,.2)[0]; b=np.array([sum(np.exp(lp[l]-((o-LX[l,:,n]-.2)**2).sum()/(2*sg**2)) for l in range(3)) for n in range(7)]); np.testing.assert_allclose(p/p.sum(),b/b.sum(),atol=1e-4)
    def test_noiseless_s4_oracle(s):
        LX,D=X._Z[10],X._D; bad=0
        for i in range(0,len(D),97):
            one=np.full(41,-1e30);one[3]=0; p=X.post(LX[4],one,LX[4,3,:,i]+.1,5e-4,np.log(2),.1)[0]; e=D[i,(p/p.sum()@D).argmin()]; bad+=e>.1
        s.assertEqual(bad,0)
    def test_loo_and_paired(s):
        r=X.subj_job((5,['S4'],.01,1.,'group',3)); sid=X._Z[2]
        for x in r:
            if x[3]=='loo': s.assertTrue(x[6]>0)
        s.assertEqual(len(X._Z[6]),41)
unittest.main(verbosity=2)
