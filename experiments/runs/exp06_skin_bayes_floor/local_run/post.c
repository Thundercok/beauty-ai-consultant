#include <math.h>
#include <string.h>
// logw[l*N+n]: posterior log weights accumulated per record. obs o[3]; LX[L][N][3] log predicted at g=1
// mode 0: g ~ U[-R,R] (natural log units) ; mode 1: g known (gk)
void post(const float*restrict LX,const float*restrict lpl,int L,int N,const float*o,float s,float R,int mode,float gk,double*restrict out,float*restrict tmp,float*restrict tmpm){
  float i2=1.f/(2*s*s), sm=s/sqrtf(3.f), im=1.f/(sm*1.41421356f);
  float best=-1e30f;
  for(int l=0;l<L;l++){ if(lpl[l]<-1e20f) continue;
    const float*x0=LX+(size_t)l*3*N,*x1=x0+N,*x2=x1+N; float*t=tmp+(size_t)l*N,*tm=tmpm+(size_t)l*N; float b=-1e30f;
    #pragma GCC ivdep
    for(int n=0;n<N;n++){ float a=o[0]-x0[n],c=o[1]-x1[n],d=o[2]-x2[n]; float m=(a+c+d)*(1.f/3); float q=(a-m)*(a-m)+(c-m)*(c-m)+(d-m)*(d-m);
      t[n]=lpl[l]-q*i2; tm[n]=m; }
    if(mode){ for(int n=0;n<N;n++) {float u=tm[n]-gk; t[n]-=3*u*u*i2;} }
    else for(int n=0;n<N;n++){ float u=tm[n]; if(fabsf(u)>R+8*sm) t[n]=-1e30f; else if(fabsf(u)>R-8*sm){ float h=.5f*(erff((R-u)*im)+erff((R+u)*im)); t[n]=h>1e-30f?t[n]+logf(h):-1e30f; } }
    for(int n=0;n<N;n++) b=t[n]>b?t[n]:b; if(b>best) best=b; }
  for(int l=0;l<L;l++){ if(lpl[l]<-1e20f) continue; float*t=tmp+(size_t)l*N;
    for(int n=0;n<N;n++) if(t[n]>best-650) out[n]+=exp((double)(t[n]-best)); }
  out[N]=best;
}
