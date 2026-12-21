// SPDX-License-Identifier: GPL-3.0-or-later
// Numerical regression tests. No audio device or plug-in host is involved.
#include "Effects.h"
#include "Instruments.h"
#include <cstdio>
#include <cstdlib>
#include <limits>

using namespace companions;

static void require(bool ok,const char* message) {
    if (!ok) {
        std::fprintf(stderr,"Failed: %s\n",message);
        std::exit(1);
    }
}

static void pocket() {
    Instrument<Pocket> x;
    x.reset(48000);
    x.block({0,0,1},120,.125);
    x.midi(0x90,36,127);
    for (int i=0;i<3000;++i) require(x.tick().l==0,"Pocket hit before grid");
    float peak=0;
    for (int i=0;i<200;++i) peak=std::max(peak,std::abs(x.tick().l));
    require(peak>.001f,"Pocket missed grid");
    x.midi(0x90,36,127);
    x.midi(0xb0,120,0);
    for (int i=0;i<9600;++i) require(x.tick().l==0,"Pocket queued hit after panic");
}

static void answer() {
    Instrument<Answer> x;
    x.reset(48000);
    x.block({4,12,80},120);
    x.midi(0x90,54,127);
    for (int i=0;i<96000;++i) {
        if (i==12000) x.midi(0x90,63,127);
        x.tick();
    }
    // Compare the entire two-note reply to independent single voices.
    atelier::Voice first, second;
    first.start(7,75,.8f,48000);
    float peak=0;
    for (int i=0;i<18000;++i) {
        if (i==12000) second.start(7,66,.8f,48000);
        if (i==7679) first.release();
        const float expected=(first.tick()+second.tick())*1.20f;
        peak=std::max(peak,std::abs(expected));
        require(std::abs(expected-x.tick().r)<.00002f,"Reverse order, pitch shift or timing");
    }
    require(peak>.01f,"Silent answer");
}

template<Kind K>
static void pattern(int rate) {
    Instrument<K> x;
    float peaks[4]{};
    x.reset(rate);
    const int beat=rate/2;
    Settings controls(K);
    if constexpr (K==Midnight) controls.a=1;
    x.block(controls,120);
    x.midi(0x93,48,111);
    for (int i=0;i<beat*4;++i) {
        if (i==beat) x.midi(0x82,48,0); // unrelated MIDI channel
        const auto s=x.tick();
        peaks[i/beat]=std::max(peaks[i/beat],std::abs(s.l));
    }
    for (auto p:peaks) require(p>.001f,"Held pattern stopped");
    x.midi(0x93,48,0);
    for (int i=0;i<rate*3;++i) x.tick();
    require(x.tick().l==0,"Zero-velocity note-on did not stop pattern");
    for (int i=0;i<150;++i) {
        x.midi(0x90,48,127);
        const auto s=x.tick();
        require(std::isfinite(s.l) && std::abs(s.l)<1 && std::abs(s.r)<1,"Voice pressure");
    }
    x.reset(rate);
    require(x.tick().l==0,"Reset should silence voices");
}

static void effects(int rate) {
    Effect<Side> pan;
    pan.reset(rate);
    pan.block({-100,0,100},120);
    auto s=pan.tick(.75f,.6f);
    require(std::abs(s.l-.75f)<1.e-6f && s.r==0,"Pan left");
    pan.reset(rate);
    pan.block({0,-6,0},120);
    s=pan.tick(1,-1);
    require(s.l==0 && s.r==0,"Mid/side cancellation");
    s=pan.tick(1,1);
    require(std::abs(s.l-.501187f)<1.e-5f && s.l==s.r,"Trim");

    Effect<Echo> echo;
    echo.reset(rate);
    echo.block({4,50,100},60);
    require(echo.tick(.75f,0).l==0,"Wet-only delay leaked dry sound");
    for (int i=1;i<=rate*2;++i) {
        s=echo.tick(0,0);
        require(s.r==0 && s.l==(i==rate?.75f:i==rate*2?.375f:0.f),"Tempo and feedback");
    }
    echo.block({32,85,80},20);
    for (int i=0;i<rate/10;++i) {
        s=echo.tick(0,0);
        require(std::isfinite(s.r) && std::isfinite(s.l),"Tap transition");
    }

    Effect<Velvet> room;
    room.reset(rate);
    room.block({1700,60,.5f},120);
    s=room.tick(1,0);
    require(s.l>0 && s.l<.4f && s.r==0,"Cutoff or dry path");
    float early=0,late=0;
    for (int i=1;i<2*rate;++i) {
        s=room.tick(0,0);
        if (i<rate/3) early=std::max(early,std::abs(s.r));
        if (i>rate) late=std::max(late,std::abs(s.l)+std::abs(s.r));
    }
    require(early>.0001f && late<.0001f,"Stereo reflections or reverb decay");
    room.reset(rate);
    room.block(Settings(Velvet),120);
    require(room.tick(std::numeric_limits<float>::quiet_NaN(),0).l==0,"Invalid sample");
}

int main() {
    pocket();
    answer();
    for (const int rate:{44100,48000,96000,192000}) {
        pattern<Break>(rate);
        pattern<Glass>(rate);
        pattern<Midnight>(rate);
        effects(rate);
    }
    std::puts("DSP: 8 algorithms, scheduling, note release, stereo, rate changes, and delay taps passed.");
}
