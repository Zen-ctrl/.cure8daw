// SPDX-License-Identifier: GPL-3.0-or-later
// CURE8 Atelier. The same voice runs in the native plug-in and the browser.
// No files, heap, runtime initialization, libm calls or mutable global state.
#pragma once

namespace atelier {
inline const char* const names[20] = {
    "Ember", "Halation", "Arc", "Meridian", "Filament", "Switchyard",
    "Silt", "Lumen", "Graphite", "Prism", "Marigold", "Trellis",
    "Tidepool", "Northstar", "Choirglass", "Canopy", "Nightjar", "Sundial",
    "Lowline", "Hotwire"
};

inline constexpr float attackSeconds[20] = {
    .017f,.031f,.005f,.008f,.002f,.013f, .001f,.002f,.003f,.003f,.001f,.001f,
    .255f,.160f,.240f,.003f,.036f,.113f, .0005f,.0004f
};
inline constexpr float releaseSeconds[20] = {
    .44f,.57f,.21f,.19f,.16f,.33f, .39f,.60f,.35f,1.44f,.25f,.33f,
    1.86f,1.45f,1.64f,.10f,.31f,.96f, 2.2f,2.2f
};

namespace detail {
inline float absf(float x) { return x < 0 ? -x : x; }
inline float minf(float x, float y) { return x < y ? x : y; }
inline float maxf(float x, float y) { return x > y ? x : y; }
inline float limit(float x, float low, float high) {
    return x >= low ? minf(x, high) : low;
}
inline float unit(float x) { return limit(x, 0, 1); }
inline float wrap(float x) { return x >= 1.f ? x-1.f : x; }

// Twelve-tone ratios based on MIDI key 0. Integer octaves are exact.
inline float frequency(int key) {
    constexpr float octave[12] = {
        8.175799f, 8.661957f, 9.177024f, 9.722718f, 10.300861f, 10.913382f,
        11.562326f, 12.249857f, 12.978272f, 13.75f, 14.567618f, 15.433853f
    };
    return octave[key%12] * static_cast<float>(1 << (key/12));
}
// Sine in cycles. Fold to the first quadrant, then evaluate an odd
// polynomial there. Also used to tune the modal resonators at note-on.
inline float sine(float p) {
    p = wrap(p);
    if (p > .5f) p -= 1.f;
    if (p > .25f) p = .5f-p;
    if (p < -.25f) p = -.5f-p;
    const float x = p*6.28318530718f;
    const float q = x*x;
    return x*(1.f + q*(-.166666667f + q*(.008333333f + q*(-.0001984127f +
           q*(.0000027557319f - q*.0000000250521f)))));
}
// First-order approximation to exp(-k / sampleRate) at audio rates.
inline float loss(float k, float dt) { return 1.f/(1.f+k*dt); }
inline float damp(float x, float factor) {
    return x < 1.e-12f ? 0.f : x*factor;
}
inline float band(float step) { return unit((.465f-step)*12.f); }

// Polynomial step correction on both sides of a discontinuity. Width is
// exactly the phase advance for one sample. A guard band removes high notes.
inline float edge(float p, float step) {
    if (p < step) {
        const float t = 1.f-p/step;
        return -t*t;
    }
    if (p > 1.f-step) {
        const float t = 1.f+(p-1.f)/step;
        return t*t;
    }
    return 0.f;
}
inline float saw(float p, float step) {
    return band(step)*(2.f*p-1.f-edge(p,step));
}
inline float pulse(float p, float step, float width) {
    const float q = wrap(p + (1.f-width));
    return band(step)*((p < width ? 2.f : 0.f) - 2.f*width + edge(p,step)-edge(q,step));
}

struct Resonator {
    float s, c, k, decay;
    void set(float step, float level, float damping) {
        s = 0;
        c = level*sine(.25f-.5f*step);
        k = 2.f*sine(.5f*step);
        decay = damping;
    }
    float tick() {
        // Staggered sine and cosine states. Stability requires k < 2.
        const float next = c-k*s;
        s = (s+k*next)*decay;
        c = next*decay;
        return s;
    }
};

struct Filter {
    float s1, s2, g, r, norm;
    void setup(float cutoff, float resistance) {
        const float x = minf(.225f,cutoff)*3.141592654f;
        // Rational tan(x) for a two-integrator trapezoidal filter.
        const float q = x*x;
        g = x*(1.f-q/15.f)/(1.f-.4f*q);
        r = resistance;
        norm = 1.f/(1.f+g*(g+r));
    }
    float pass(float x, float bandMix = 0.f) {
        const float mid = (s1+g*(x-s2))*norm;
        const float low = s2+g*mid;
        s1 = 2.f*mid-s1;
        s2 = 2.f*low-s2;
        return low + bandMix*mid;
    }
};

struct Patch {
    float gain, sustain, decay, accent, vibrato, life;
};
// Time constants are in inverse seconds. Life = 0 allows indefinite sustain.
inline constexpr Patch patch[20] = {
    {.30f,.78f, 3.f,  7.f,.31f,0}, {.34f,.79f, 2.f,  9.f,.21f,0},
    {.27f,.65f, 9.f,  8.f,5.9f,0}, {.29f,.72f, 4.f,  8.f,.38f,0},
    {.38f,.33f,11.f, 15.f,.51f,0}, {.30f,.66f, 7.f, 14.f,5.5f,0},
    {.34f,1.f,  0.f,250.f,0.f,  2.1f}, {.28f,1.f,0.f,85.f,4.9f,5.0f},
    {.27f,1.f,  0.f, 75.f,0.f,  5.8f}, {.28f,1.f,0.f,91.f,0.f, 6.0f},
    {.29f,1.f,  0.f,130.f,0.f,  3.2f}, {.24f,1.f,0.f,79.f,0.f, 4.1f},
    {.31f,.95f, 1.f,  2.f,.46f,0}, {.30f,.95f, 1.f,1.5f,.73f,0},
    {.24f,.90f, 1.f,  3.f,.24f,0}, {.22f,.78f, 7.f,85.f,5.8f,0},
    {.27f,.96f, 1.f, 12.f,5.2f,0}, {.33f,.90f, 1.f,3.8f,5.3f,0},
    {.45f,0.f,  0.f, 40.f,0.f, 2.2f}, {.48f,0.f,0.f,56.f,0.f,2.2f}
};
} // namespace detail

class Voice {
    using Mode = detail::Resonator;
    enum Hit { Kick, Rim, Snare, Clap, Tom, Hat, Cymbal, Bell, Shaker, Other };
    Mode modes[12]{};
    detail::Filter filter{}, second{};
    int preset=0, key=60, modeCount=0;
    unsigned age=0, end=0, releaseFrames=0, remaining=0, seed=1;
    float a=0,b=0,c=0,lfo=0, step=0, lfoStep=0, dt=0;
    float velocity=0, level=0, rise=0, attackStep=0, tailStep=0;
    float contour=1, contourLoss=1, accent=1, accentLoss=1;
    float sustain=0, bend=0;
    Hit hit=Other;

    float random() {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        return static_cast<float>(seed >> 8) * (1.f/8388608.f) - 1.f;
    }
    void mode(float ratio, float amplitude, float rate) {
        const float freq = ratio*step;
        if (freq >= .465f || modeCount >= 12) return;
        const float strength = ratio <= 1.f ? 1.f : .34f+.66f*velocity;
        modes[modeCount++].set(freq, amplitude*strength*detail::band(freq),detail::loss(rate,dt));
    }
    float bank() {
        float sum = 0;
        for (int i=0; i<modeCount; ++i) sum += modes[i].tick();
        return sum;
    }
    void tuneModes() {
        // Each material has its own strike, dispersion and individual partial
        // lifetimes. A small offset in the second string gives slow beating.
        filter.setup(2500.f*dt,1.f);
        switch (preset) {
        case 6:
            mode(1,.89f,4.7f); mode(3.991f,.48f,11.f); mode(9.71f,.25f,21.f);
            mode(15.8f,.12f,37.f);
            break;
        case 7:
            mode(1,.86f,1.45f); mode(1.003f,.15f,2.2f); mode(2,.21f,2.7f);
            mode(3.001f,.11f,2.f); mode(5.996f,.28f,6.9f); mode(11.94f,.14f,12.f);
            break;
        case 8: {
            const float k = detail::limit(1.f+(key-60)*.012f,.65f,1.8f);
            mode(1,.74f,1.24f*k); mode(1.0027f,.26f,1.48f*k);
            mode(2.001f,.39f,2.4f*k); mode(3.003f,.23f,3.8f*k);
            mode(4.008f,.105f,3.6f*k); mode(5.017f,.07f,5.f*k);
            mode(6.03f,.05f,4.f*k); mode(8.07f,.064f,9.f*k);
            break;
        }
        case 9:
            mode(1,.70f,1.05f); mode(1.004f,.25f,1.1f); mode(2.69f,.46f,1.5f);
            mode(3.89f,.33f,2.1f); mode(5.93f,.18f,3.1f); mode(8.04f,.09f,4.f);
            mode(9.99f,.065f,6.f);
            break;
        case 10:
            mode(1,.97f,2.67f); mode(2.001f,.42f,3.9f); mode(3.002f,.16f,6.f);
            mode(4.006f,-.09f,7.2f); mode(5.01f,-.20f,9.1f); mode(7.03f,-.08f,11.f);
            break;
        case 11:
            mode(1,.79f,1.9f); mode(.996f,.18f,1.9f); mode(2.001f,.51f,2.8f);
            mode(2.005f,.17f,2.4f); mode(3.005f,.40f,3.1f); mode(4.016f,.28f,4.2f);
            mode(5.035f,.18f,4.4f); mode(7.08f,.13f,6.9f); mode(9.21f,-.11f,5.f);
            mode(11.38f,-.08f,7.5f);
            break;
        case 15:
            mode(1,.82f,0); mode(1.498f,.21f,0); mode(2,.51f,0); mode(3,.37f,0);
            mode(4,.19f,0); mode(6,.105f,0); mode(8,.09f,0);
            break;
        }
    }
    void tuneKit() {
        using namespace detail;
        const bool hot = preset == 19;
        float hz = 0, sweep = 0, rate = 0, pitchRate = 40.f;
        switch (key) {
        case 35: case 36:
            hit=Kick; hz=(hot ? 56.f:43.f)+(key==35 ? 0.f:4.f);
            sweep=hot?187.f:139.f; rate=hot?9.3f:5.4f; pitchRate=hot?58.f:43.f;
            break;
        case 37:
            hit=Rim; hz=hot?512.f:403.f; rate=38.f;
            break;
        case 38: case 40:
            hit=Snare; hz=(hot?212.f:170.f)+(key==40?26.f:0.f);
            sweep=77.f; rate=hot?17.f:13.f; pitchRate=37.f;
            break;
        case 39: hit=Clap; rate=hot?18.f:13.f; break;
        case 41: case 43: case 45: case 47: case 48: case 50:
            hit=Tom; hz=frequency(key)*(hot?1.35f:1.12f);
            sweep=hz*.59f; rate=hot?11.f:8.5f; pitchRate=35.f;
            break;
        case 42: case 44: case 46:
            hit=Hat; rate=key==46?(hot?11.f:8.f):(hot?58.f:47.f);
            break;
        case 49: case 51: case 52: case 55: case 57: case 59:
            hit=Cymbal; rate=hot?5.1f:3.9f;
            break;
        case 53: case 56:
            hit=Bell; hz=(hot?530.f:474.f)*(key==53?1.45f:1.f); rate=12.f;
            break;
        case 54: case 69: case 70: case 82: hit=Shaker; rate=36.f; break;
        default:
            hit=Other; hz=limit(frequency(key)*1.4f,95.f,1650.f);
            sweep=hz*.24f; rate=hot?26.f:20.f;
        }
        end=static_cast<unsigned>(minf(2.2f,9.f/rate)/dt);
        contourLoss=loss(rate,dt);
        accentLoss=loss(pitchRate,dt);
        filter.setup(dt*(hit==Clap ? 1420.f:hit==Snare ? 980.f:4100.f),1.3f);
        second.setup(dt*(hot?8300.f:6100.f),1.1f);
        step=hz*dt;
        bend=sweep*dt;
        modeCount=0;
        if (hit==Hat || hit==Cymbal) {
            step=(hot?3860.f:2890.f)*(hit==Cymbal?.62f:1.f)*dt;
            mode(1,.18f,6); mode(1.271f,.13f,5); mode(1.513f,.18f,4);
            mode(1.91f,.13f,3); mode(2.099f,.12f,4); mode(2.32f,.097f,4);
        }
        if (hit==Bell || hit==Rim) {
            mode(1,.53f,0); mode(hit==Bell?1.48f:1.73f,.37f,2);
            mode(3.72f,.21f,16); mode(6.43f,.13f,22);
        }
    }
    float kit() {
        using namespace detail;
        const float noise=random();
        const float high=noise-filter.pass(noise);
        if (hit==Hat || hit==Cymbal) {
            const float metal=bank();
            const float brightness=preset==19 ? .82f:.57f;
            return brightness*metal+(hit==Hat?.66f:.49f)*high;
        }
        if (hit==Shaker) return .64f*high;
        if (hit==Bell || hit==Rim) return bank()+.22f*high*accent;
        if (hit==Clap) {
            // Separated palms, followed by a noisy body.
            const float t=age*dt;
            const float gate=(t<.008f || (t>.012f && t<.020f) ||
                              (t>.024f && t<.031f) || t>.036f) ? 1.f:.15f;
            return gate*1.15f*second.pass(high,.20f);
        }
        a=wrap(a+step+accent*bend);
        const float tone=sine(a);
        if (hit==Snare)
            return .63f*tone*accent+.86f*second.pass(high,.42f);
        if (hit==Kick)
            return .91f*tone+.25f*noise*accent*accent*accent;
        return .75f*tone+.13f*sine(2.f*a)+.20f*noise*accent;
    }

    float instrument() {
        using namespace detail;
        const float mod=sine(lfo);
        lfo=wrap(lfo+lfoStep);
        if (preset>=6 && preset<=11) {
            const float hammer=filter.pass(random())*accent*velocity;
            const float tremolo=preset==7 ? 1.f+.08f*mod : 1.f;
            return (bank()+hammer*(preset==8?.56f:.26f))*tremolo;
        }
        if (preset==15)
            return bank()*(1.f+.093f*mod)+random()*.22f*accent;

        const float vibrato=mod*(1.f-accent);
        float d=step, spread=.004f;
        if (preset==5 || preset==16 || preset==17)
            d*=1.f+vibrato*.0036f-.009f*accent;
        if (preset==1) spread=.0051f;
        if (preset==13) spread=.0094f;
        if (preset==17) spread=.0062f+.0028f*mod;
        if (preset==12) spread=.0027f;
        const float d2=d*(1.f+spread),d3=d*(1.f-spread);
        a=wrap(a+d); b=wrap(b+d2); c=wrap(c+d3);

        if (preset==3)
            return .85f*sine(a)+.23f*sine(2*a)*band(2*d)+.2f*accent*pulse(a,d,.5f);
        if (preset==12) {
            const float phase=wrap(b+b);
            return .70f*sine(a)+.19f*sine(b)+.19f*sine(c)+
                   (.17f+.12f*mod)*sine(phase)*band(2*d)+
                   (.11f-.09f*mod)*sine(wrap(phase+b))*band(3*d);
        }
        if (preset==16)
            return (.77f*sine(a)+.15f*sine(2*a)*band(2*d))*(1.f+.07f*vibrato)+
                   (.10f+.32f*accent)*filter.pass(random(),1.9f);
        const float center=saw(a,d);
        if (preset==14) {
            const float air=.66f*center+.34f*saw(b,d2)+.018f*random();
            return .48f*center+.46f*filter.pass(air,.8f)+.31f*second.pass(air,1.3f);
        }
        if (preset==17) {
            const float bow=(.37f*center+.42f*saw(b,d2)+.47f*saw(c,d3));
            const float friction=(.046f+.090f*accent)*random();
            const float string=filter.pass(bow+friction,.38f);
            return .82f*string+.18f*second.pass(string,1.26f);
        }
        float x=0;
        switch (preset) {
        case 0:
            x=.7f*center+.44f*pulse(b,d2,.40f+.12f*mod);
            break;
        case 1:
            x=.49f*center+.37f*saw(b,d2)+.39f*saw(c,d3);
            break;
        case 2:
            x=.68f*pulse(a,d,.39f+.10f*mod)+.27f*pulse(wrap(2*b),2*d2,.52f);
            break;
        case 4:
            x=.76f*center-.33f*pulse(a,d,.5f);
            break;
        case 5:
            x=.7f*pulse(a,d,.50f)+.18f*center+.18f*random()*accent;
            break;
        case 13:
            x=.47f*center+.40f*saw(b,d2)+.41f*saw(c,d3)+
              (.18f+.09f*mod)*pulse(wrap(2*a),2*d,.42f);
            break;
        }
        const float out=filter.pass(x);
        // Compress only the resonant pluck. Its moving peak can coincide
        // with a low harmonic on the first cycles of a new note.
        return preset==4 ? out/(1.f+.14f*out*out) : out;
    }

    void retune() {
        using namespace detail;
        const float l=sine(lfo), weight=.35f+.65f*velocity;
        switch (preset) {
        case 0: filter.setup(1.4f*step+(880.f+3700.f*accent+310.f*l)*weight*dt,1.45f); break;
        case 1: filter.setup(1.9f*step+(760.f+3800.f*(1.f-accent))*weight*dt,1.18f); break;
        case 2: filter.setup(3.f*step+4100.f*dt*weight,1.5f); break;
        case 4: filter.setup(1.45f*step+(110.f+4900.f*accent)*weight*dt,.49f); break;
        case 5: filter.setup(3.8f*step+1020.f*dt,.97f); break;
        case 13: filter.setup(3.f*step+(4800.f+1800.f*l)*dt*weight,1.4f); break;
        case 14:
            filter.setup((780.f+210.f*l)*dt,.48f);
            second.setup((1560.f-320.f*l)*dt,.38f);
            break;
        case 16: filter.setup(2.6f*step+910.f*dt,.91f); break;
        case 17:
            filter.setup(3.f*step+(2200.f+1400.f*accent)*weight*dt,1.4f);
            second.setup(1080.f*dt,.72f);
            break;
        }
    }

public:
    void start(int instrument, int note, float pressure, float rate) {
        using namespace detail;
        end=0;
        if (instrument<0 || instrument>=20 || note<0 || note>=128 ||
            !(rate>=8000.f && rate<=768000.f) || !(pressure>0)) return;
        preset=instrument; key=note; velocity=unit(pressure); dt=1.f/rate;
        const auto& spec=patch[preset];
        step=frequency(key)*dt;
        if (preset<18 && step>=.465f) return;
        age=0;
        seed=0x9e3779b9u ^ (unsigned(key+1)*72371u + unsigned(preset)*139u);
        releaseFrames=static_cast<unsigned>(rate*releaseSeconds[preset]+.5f);
        remaining=0;
        tailStep=1.f/releaseFrames;
        attackStep=1.f/(rate*attackSeconds[preset]);
        rise=0;
        level=spec.gain*velocity*(preset<18?band(step):1.f);
        sustain=spec.sustain;
        contour=accent=1;
        contourLoss=loss(spec.decay,dt);
        accentLoss=loss(spec.accent,dt);
        lfoStep=spec.vibrato*dt;
        lfo=0;
        a=0;
        b=preset==0?.53f:preset==12?.04f:.081f;
        c=.86f;
        modeCount=0;
        end=spec.life>0 ? static_cast<unsigned>(spec.life*rate) : 0xffffffffu;
        filter={}; second={};
        if (preset>=18) tuneKit();
        else if ((preset>=6 && preset<=11) || preset==15) tuneModes();
    }
    void release() {
        if (active() && !remaining && preset<18) remaining=releaseFrames;
    }
    bool active() const { return end!=0; }
    float tick() {
        using namespace detail;
        if (!active()) return 0;
        if (!(age&7u) && preset<18) retune();
        if (!remaining) rise=minf(1.f,rise+attackStep);
        const float signal=preset>=18 ? kit():instrument();
        float gain=rise*level*(sustain+(1.f-sustain)*contour);
        if (remaining) {
            const float tail=remaining*tailStep;
            gain*=tail*tail*tail;
            if (--remaining==0) end=0;
        }
        contour=damp(contour,contourLoss);
        accent=damp(accent,accentLoss);
        // Feather the last 64 frames of a naturally decaying one-shot.
        if (end && end-age<64u) gain*=float(end-age)*(1.f/64.f);
        if (++age>=end) end=0;
        return signal*gain;
    }
};
} // namespace atelier
