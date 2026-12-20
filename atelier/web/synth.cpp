// SPDX-License-Identifier: GPL-3.0-or-later
#include "../dsp/engine.h"
// No host imports. Keep allocations, IO and object construction off the audio callback.
namespace {
constexpr int capacity=32;
struct Slot {
    atelier::Voice v;
    int token;
    unsigned long long age;
    float pan, last;
};
// Force constant initialization. A freestanding WASM linker can otherwise
// call the array constructor on every export, clearing the active voices.
constinit Slot notes[capacity]{};
int count;
unsigned long long serial;
float left[256], right[256], rate, width, gain, tone, lowL, lowR, tailL, tailR;
float targetWidth, targetGain, targetTone;
float knee(float x) {
    float m=x<0?-x:x;
    if (m<=.72f) return x;
    float t=.72f+.27f*(m-.72f)/(.27f+m-.72f);
    return x<0?-t:t;
}
}
extern "C" {
unsigned int lbuf() __attribute__((export_name("lbuf")));
unsigned int rbuf() __attribute__((export_name("rbuf")));
int active() __attribute__((export_name("active")));
void control(float,float,float) __attribute__((export_name("control")));
void setup(float) __attribute__((export_name("setup")));
void press(int,int,float,int) __attribute__((export_name("press")));
void lift(int) __attribute__((export_name("lift")));
void render(int) __attribute__((export_name("render")));
unsigned int lbuf() { return (unsigned int)left; }
unsigned int rbuf() { return (unsigned int)right; }
int active() { return count; }
void control(float out,float colour,float spread) {
    targetGain=atelier::detail::unit(out);
    targetWidth=atelier::detail::unit(spread);
    float t=atelier::detail::unit(colour);
    targetTone=(.012f+t*t*t)/1.012f;
}
void setup(float hz) {
    count=0; serial=0;
    rate=hz>=8000 && hz<=384000?hz:48000;
    lowL=lowR=tailL=tailR=0;
    control(.8f,1.f,.32f);
    width=targetWidth; tone=targetTone; gain=targetGain;
}
void lift(int token) {
    for(int i=0;i<count;i++) if(!token || notes[i].token==token) {
        if(notes[i].token) notes[i].v.release();
        notes[i].token=0;
    }
}
void press(int patch,int key,float velocity,int token) {
    if (patch<0 || patch>=20 || key<0 || key>=128 || token<=0 || !(velocity>0)) return;
    lift(token);
    int k=count;
    if(count==capacity) {
        k=0;
        for(int j=1;j<count;j++) {
            if((!notes[j].token && notes[k].token) ||
               (!!notes[j].token==!!notes[k].token && notes[j].age<notes[k].age)) k=j;
        }
        tailL+=notes[k].last*(1-notes[k].pan*width);
        tailR+=notes[k].last*(1+notes[k].pan*width);
    } else count++;
    auto& s=notes[k];
    s.token=token; s.age=++serial; s.last=0;
    s.pan=key<42?0:float((key*7+6)%12-6)/8;
    s.v.start(patch,key,velocity,rate);
}
void render(int frames) {
    const float smooth=240.f/rate;
    for(int i=0;i<frames && i<256;i++) {
        tone+=(targetTone-tone)*smooth;
        gain+=(targetGain-gain)*smooth;
        width+=(targetWidth-width)*smooth;
        float l=tailL,r=tailR;
        tailL=__builtin_fabsf(tailL)<1e-10f?0:tailL*(1-800.f/rate);
        tailR=__builtin_fabsf(tailR)<1e-10f?0:tailR*(1-800.f/rate);
        for(int j=0;j<count;) {
            auto& s=notes[j];
            float x=s.last=s.v.tick(), side=x*s.pan*width;
            l+=x-side; r+=x+side;
            if (!s.v.active()) s=notes[--count]; else ++j;
        }
        lowL+=tone*(l-lowL); lowR+=tone*(r-lowR);
        if(__builtin_fabsf(lowL)<1e-16f) lowL=0;
        if(__builtin_fabsf(lowR)<1e-16f) lowR=0;
        left[i]=knee(lowL*gain); right[i]=knee(lowR*gain);
    }
}
}
