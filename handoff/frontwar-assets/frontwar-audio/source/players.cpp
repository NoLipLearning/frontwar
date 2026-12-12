// FrontWar studio ensemble. No sound banks, samples or impulse recordings.
#include <cmath>
#include <cstdio>
#include <vector>
#include <algorithm>
#include <random>
using namespace std;
constexpr int sr=44100, N=4096;
constexpr float tau=6.28318530718f;
mt19937 gen(1936);
inline float U(){return float(gen())*2.3283064e-10f;}
inline float rng(){return 2*U()-1;}
struct Pair {float l=0,r=0;};
inline float sat(float x){return min(1.f,max(0.f,x));}
inline float smooth(float x){x=sat(x);return x*x*(3-2*x);}
struct Table{
 float y[N+1]={};
 inline float get(float x){int i=int(x);float k=x-i;return y[i]+k*(y[i+1]-y[i]);}
 void norm(){float r=0;for(int i=0;i<N;i++)r+=y[i]*y[i]; r=sqrt(r/N);for(float &x:y)x/=r;y[N]=y[0];}
};
Table st;
enum {STR, CEL, HORN, CLAR, OBOE, TRUMP, TROM, PIZZ, PIANO, TIMP, SNARE, BD, MUTED};
float form(float f,float center,float w){float x=(f-center)/w;return 1/(1+x*x);}
float spectrum(int ins,int h,float f){
 switch(ins){
 case STR:case CEL:return powf(h,-.92)*(.38+1.2*form(f,ins==STR?465:260,107)+.9*form(f,ins==STR?1070:630,175)+1.7*form(f,2450,650)+.58*form(f,4100,600));
 case HORN:return expf(-f/2000.f)*(.7+1.7*form(f,560,230)+1.15*form(f,990,200))/powf(h,.7);
 case TROM:return (.56+1.48*form(f,610,270)+1.8*form(f,1330,390))*expf(-f/2400.f)/powf(h,.68);
 case CLAR:return ((h%2)?1:.13)*(.89+2.4*form(f,1480,430))*expf(-f/3100.f)/powf(h,1.01);
 case OBOE:return (.54+2.1*form(f,1370,470)+.7*form(f,2420,525))*expf(-f/2800.f)/powf(h,.88);
 case TRUMP:return (.61+2.4*form(f,1530,730))*expf(-f/2800.f)/powf(h,.59);
 case MUTED:return (.5+2*form(f,920,240)+2*form(f,1900,390))*expf(-f/2300.f)/powf(h,.83);
 case PIZZ:return sinf(.59*h)*powf(h,-1.1)*(.8+.6*form(f,500,340));
 default:return sqrtf(abs(sinf(.397*h)))*powf(h,-.8)*expf(-f/4000.f);
 }}
void tables(Table& a,Table& b,float hz,int ins){
 for(int h=1;h<=min(48,int(9400/hz));h++){
  float f=hz*h, amp=spectrum(ins,h,f)*(1+.19*rng()),phase=U()*tau;
  float soft=amp*expf(-(f-hz)/(ins==PIANO?520:ins==STR||ins==CEL?1480:810));
  for(int i=0;i<N;i++){float t=sin(tau*h*i/N+phase);a.y[i]+=t*soft;b.y[i]+=t*amp;}
 }a.norm();b.norm();
}
int main(int argc,char** argv){
 int length=round(atof(argv[1])*sr);
 vector<Pair> bus(length);
 for (int i=0;i<=N;i++)st.y[i]=sin(tau*i/N);
 float time,len,vol,pan; int ins,midi;
 while(scanf("%d %d %f %f %f %f",&ins,&midi,&time,&len,&vol,&pan)==6){
  float hz=440*pow(2.,(midi-69)/12.);
  bool sec=(ins==STR||ins==CEL), hit=(ins==PIZZ||ins==PIANO), drum=(ins>=TIMP&&ins<=BD);
  int voices=sec?5:ins==HORN||ins==TROM||ins==PIANO?2:1;
  for(int v=0; v<voices;v++){
   float p=pan+(voices>1?(v/(voices-1.f)-.5f)*(sec?.5f:.16f):0)+rng()*.035;
   int begin=max(0,int((time+(sec?.021:.007)*rng())*sr));float amp=vol/sqrtf(voices),L=amp*sqrtf(.5f-.5f*p),R=amp*sqrtf(.5f+.5f*p);
   float release=hit?(ins==PIZZ?.23f:.49f):sec?.33f:.19f;
   float a=min(len*.54f,(ins==STR?.18f:ins==CEL?.13f:ins==HORN?.113f:ins==OBOE?.068f:.079f))*(1+.2f*rng());
   float hold=len*(1+.028*rng()); int samples=min(length-begin,int(sr*(hold+release)));
   if(drum){
    float ph=U()*tau,noise=0,noise2=0;float dur=ins==SNARE?.27:ins==BD?1.8:1.93;
    for(int j=0;j<min(length-begin,int(sr*dur));j++){
     float t=j/float(sr), n=rng();
     noise+=.46f*(n-noise);noise2+=.05f*(noise-noise2);
     float y;
     if(ins==SNARE){
      y=.69f*(sin(tau*183*t+ph)+.66f*sin(tau*346*t)+.36f*sin(tau*489*t))*expf(-38*t)+
      (2.6f*(noise-noise2)+.7f*n)*expf(-26*t)*(.85+.22*sin(90*t));
     }else{
      float u=t*(ins==BD?46.f:hz)*tau+1.56f*(1-expf(-65*t));
      y=1.12f*sin(u)*expf(-3.8f*t)+.71f*sin(u*1.495f)*expf(-5.74f*t)+.61f*sin(u*2.06f)*expf(-8*t)+.22f*sin(u*2.615f)*expf(-9*t)+.18f*sin(u*3.14f)*expf(-13*t)+noise2*3*expf(-35*t);
     }
     y*=smooth(t/(ins==SNARE?.0014f:.005f));bus[begin+j].l+=L*y;bus[begin+j].r+=R*y;
    }
    continue;
   }
   Table soft,bright;tables(soft,bright,hz,ins);
   float phase=U()*N, bend=U()*N, bow=U()*N;
   float step=hz*(N/float(sr))*(1+rng()*(sec?.005f:hit?.00085f:.0018f));
   float vibr=(4.92f+.62f*rng())*N/sr, rate=(1.39f+.43f*rng())*N/sr;
   float roll=0, body=0, env=0,delta=0,k=0,br=0;
   for(int j=0;j<samples;j++){
    if((j&31)==0){
     float t=j/float(sr),rel=smooth((hold+release-t)/release),e,b;
     float mod=st.get(bend), breath=st.get(bow);
     if(hit){
      e=smooth(t/(ins==PIANO?.005f:.012f))*expf(-t*(ins==PIANO?.72f+hz*.0011f:5.f+hz*.004f));
      b=.92f*expf(-t*(ins==PIANO?3.f:12.f));
     }else{
      e=smooth(t/a)*(.81f+.12f*breath+.05f*mod+.12f*sinf(3.14159f*min(1.f,t/len)));
      b=sat(.12f+vol*.73f+.13f*breath+.07f*mod-.14f*t/len);
     }
     float vib=hit?0:(ins==CLAR?.0015f:sec?.0046f:.0033f)*mod*smooth(t/.32f);
     k=step*(1+vib+.00064f*breath-(hit?-.003f:.008f)*expf(-t*29));
     delta=(e*rel-env)/32; br=b;
     bend+=vibr*32;bow+=rate*32;if(bend>=N)bend-=N;if(bow>=N)bow-=N;
    }
    float y=soft.get(phase)*(1-br)+bright.get(phase)*br;
    roll+=.36f*(rng()-roll);body+=.08f*(roll-body);
    y+=(roll-body)*(hit?.12f:sec?.104f:.061f);
    phase+=k;if(phase>=N)phase-=N;
    env+=delta;y*=env;
    bus[begin+j].l+=L*y;bus[begin+j].r+=R*y;
   }
  }
 }
 // Diffuse hall with early wall returns and eight independent damped delays.
 int lens[]={1459,1597,1777,1879,2111,2383,2663,2801};
 float mem[8][3000]={}, damp[8]={}, x[8]={},l=0,r=0;
 vector<Pair> dry=bus;
 float peak=0;
 for(int i=0;i<length;i++){
  Pair p=dry[i];if(i>888){p.l+=.17*dry[i-823].r;p.r+=.19*dry[i-716].l;}
  if(i>1143){p.l+=.13*dry[i-997].l;p.r+=.12*dry[i-1143].r;}
  float sum=0;
  for(int d=0;d<8;d++){float z=mem[d][i%lens[d]];damp[d]+=.55*(z-damp[d]);sum+=x[d]=damp[d];}
  for(int d=0;d<8;d++)mem[d][i%lens[d]]=(d&1?p.l:p.r)*(d&2?-.39:.39)+(.87-.012*d)*(.25*sum-x[d]);
  float a=p.l+.28*(x[0]-x[2]+x[5]+x[6]),b=p.r+.28*(x[1]-x[3]+x[4]+x[7]);
  l+=.64f*(a-l);r+=.64f*(b-r);
  float fade=smooth(i/(sr*1.7f))*smooth((length-i)/(sr*4.73f));
  bus[i]={l*fade,r*fade}; peak=max(peak,max(abs(l*fade),abs(r*fade)));
 }
 for(auto &p:bus){p.l=tanhf(p.l*1.56f/peak)*.86f;p.r=tanhf(p.r*1.56f/peak)*.86f;}
 fwrite(bus.data(),sizeof(Pair),length,stdout);
}
