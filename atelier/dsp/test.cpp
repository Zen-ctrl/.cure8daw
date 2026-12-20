// SPDX-License-Identifier: GPL-3.0-or-later
// Standalone offline checks. No audio device or external fixtures required.
// Return the line of the first failed invariant, or zero.
#include "engine.h"

#define CHECK(condition) do { if (!(condition)) return __LINE__; } while (false)

namespace {
float energy(atelier::Voice& v, int frames) {
    float sum = 0;
    for (int i=0; i<frames; ++i) {
        const float x=v.tick();
        sum+=x*x;
    }
    return sum/frames;
}
}

extern "C" int verify() {
    using namespace atelier;
    static_assert(sizeof(Voice)<=512, "Review voice memory budget");
    static_assert(sizeof(names)/sizeof(names[0])==20, "Review new presets");
    Voice v{}, reference{};
    CHECK(!v.active() && v.tick()==0);
    v.start(-1,60,1,48000);
    CHECK(!v.active());
    v.start(20,60,1,48000);
    CHECK(!v.active());
    v.start(0,128,1,48000);
    CHECK(!v.active());
    v.start(0,60,0,48000);
    CHECK(!v.active());
    v.start(0,60,1,0);
    CHECK(!v.active());

    constexpr int rates[] = {8000,16000,32000,44100,48000,96000,192000,384000,768000};
    for (int preset=0; preset<20; ++preset) {
        CHECK(names[preset][0]);
        for (int rate : rates) {
            // Bounds over attacks and sweeps, including every key at common
            // rates and representative notes at oversampled rates.
            const int stride=rate>96000 ? 5:1;
            const int n=rate>64000 ? 8192:rate/8;
            for (int key=0; key<128; key+=stride) {
                v.start(preset,key,1,static_cast<float>(rate));
                float sum=0;
                for (int f=0; f<n; ++f) {
                    const float x=v.tick();
                    CHECK(x>-.99f && x<.99f);
                    sum+=x*x;
                }
                if (rate>=32000) CHECK(sum>0);
            }
        }
        // Reusing a stolen voice must not inherit its previous oscillators,
        // filter state, evolving timbre, noise sequence or release envelope.
        const int key=preset>=18 ? 38:60;
        v.start(preset,key,.75f,48000);
        reference.start(preset,key,.75f,48000);
        for (int f=0; f<4096; ++f) CHECK(v.tick()==reference.tick());
        v.release();
        const int maximum=static_cast<int>(releaseSeconds[preset]*48000+.5f);
        for (int f=0; f<maximum; ++f) {
            if (f==100) v.release();
            const float x=v.tick();
            CHECK(x>-.99f && x<.99f);
            if (preset>=18) CHECK(x==reference.tick());
        }
        CHECK(!v.active() && v.tick()==0);
        // A dynamic performance should still articulate at low velocities.
        v.start(preset,key,.2f,44100);
        const float quiet=energy(v,16384);
        v.start(preset,key,1,44100);
        const float loud=energy(v,16384);
        CHECK(quiet>0 && loud>quiet*4.f && loud<.15f);

        if ((preset>=6 && preset<12) || preset>=18) {
            energy(v,44100*6);
            CHECK(!v.active());
        } else {
            CHECK(energy(v,44100*2)>1.e-5f);
            CHECK(v.active());
        }
    }
    // Steady pitch on a pure low-register voice. Ignore the short attack.
    for (int rate : rates) {
        v.start(3,69,1,static_cast<float>(rate));
        energy(v,rate/2);
        float previous=v.tick();
        int crossing=0;
        for(int f=0; f<rate; ++f) {
            const float x=v.tick();
            if (x>0 && previous<=0) ++crossing;
            previous=x;
        }
        CHECK(crossing>=439 && crossing<=441);
    }
    return 0;
}

#ifndef __wasm__
int main() { return verify(); }
#endif
