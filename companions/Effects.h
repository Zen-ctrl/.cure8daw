// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once
#include "Controls.h"
#include <vector>

namespace companions {
template<Kind K>
class Effect {
    float rate=0, smooth=0;
    Settings target{K}, cur{K};
    bool first=true;
    std::vector<Stereo> buffer;
    int pos=0, tap=0, old=0, desired=0;
    float fade=1;
    struct Line {
        std::vector<float> buf;
        int pos=0;
        float feedback=0, gain=0, lp=0;
        float get() const { return buf[pos]; }
        void write(float input,float reflected,float damping,float smooth) {
            gain+=smooth*(feedback-gain);
            lp=clean(lp+damping*(reflected-lp));
            buf[pos]=clean(input+gain*lp);
            if (++pos==int(buf.size())) pos=0;
        }
    } line[4];
    Stereo tone{};
    float damping=0;

    Stereo delay(Stereo x) {
        // Crossfade two fixed taps instead of retuning an audible echo.
        if (fade>=1 && desired!=tap) { old=tap; tap=desired; fade=0; }
        auto read=[&](int offset) {
            int i=pos-offset;
            return buffer[i<0 ? i+int(buffer.size()):i];
        };
        auto y=read(tap);
        if (fade<1) {
            auto z=read(old);
            y={z.l+fade*(y.l-z.l), z.r+fade*(y.r-z.r)};
            fade=std::min(1.f,fade+50.f/rate);
        }
        buffer[pos]={clean(x.l+cur.b*y.l),clean(x.r+cur.b*y.r)};
        if (++pos==int(buffer.size())) pos=0;
        return {x.l+cur.c*(y.l-x.l),x.r+cur.c*(y.r-x.r)};
    }

    Stereo room(Stereo x) {
        tone.l=clean(tone.l+cur.a*(x.l-tone.l));
        tone.r=clean(tone.r+cur.a*(x.r-tone.r));
        // Orthogonal Hadamard scattering. Each line's loop gain is
        // computed from its own delay in seconds for a shared decay time.
        const float a=line[0].get(), b=line[1].get(), c=line[2].get(), d=line[3].get();
        line[0].write(tone.l, .5f*(a+b+c+d),damping,smooth);
        line[1].write(tone.r, .5f*(a-b+c-d),damping,smooth);
        line[2].write(-tone.r,.5f*(a+b-c-d),damping,smooth);
        line[3].write(tone.l, .5f*(a-b-c+d),damping,smooth);
        return {(1-cur.b)*tone.l+cur.b*.38f*(a-c),(1-cur.b)*tone.r+cur.b*.38f*(b+d)};
    }

public:
    // Called only during activation and sample rate changes.
    void reset(double hz) {
        rate=rateFor(hz);
        first=true;
        smooth=1-std::exp(-200.f/rate);
        if constexpr (K==Echo) {
            buffer.assign(int(8*rate)+1,Stereo{});
            pos=0;
            fade=1;
        }
        if constexpr (K==Velvet) {
            constexpr float delays[]={.02387f,.02983f,.03517f,.04371f};
            for (int i=0;i<4;++i) {
                line[i].pos=0;
                line[i].lp=0;
                line[i].buf.assign(int(delays[i]*rate)|1,0);
            }
            damping=1-std::exp(-6.2831853f*4700.f/rate);
            tone={};
        }
    }

    void block(Settings v,double bpm) {
        if constexpr (K==Side) {
            float gain=db(v.b), pan=.01f*v.a;
            target={gain*std::min(1.f,1-pan),gain*std::min(1.f,1+pan),.01f*v.c};
        }
        if constexpr (K==Echo) {
            desired=std::clamp(int(v.a*15.*rate/tempoFor(bpm)+.5),1,int(buffer.size())-1);
            if (first) tap=old=desired;
            target={0,.01f*v.b,.01f*v.c};
        }
        if constexpr (K==Velvet) {
            for (auto& l:line) {
                l.feedback=std::exp(-6.9077553f*float(l.buf.size())/(rate*v.c));
                if (first) l.gain=l.feedback;
            }
            target={1-std::exp(-6.2831853f*v.a/rate),.01f*v.b,0};
        }
        if (first) { cur=target; first=false; }
    }

    Stereo tick(float left,float right) {
        cur.a+=smooth*(target.a-cur.a);
        cur.b+=smooth*(target.b-cur.b);
        cur.c+=smooth*(target.c-cur.c);
        const Stereo x={clean(left),clean(right)};
        if constexpr (K==Echo) return delay(x);
        if constexpr (K==Velvet) return room(x);
        const float mid=.5f*(x.l+x.r), side=.5f*cur.c*(x.l-x.r);
        return {(mid+side)*cur.a,(mid-side)*cur.b};
    }
};
} // namespace companions
