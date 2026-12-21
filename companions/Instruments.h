// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once
#include "Controls.h"
#include "../atelier/dsp/engine.h"

namespace companions {
// Events are expressed in beats, so changing tempo never requires rewriting
// queued timestamps. Gate lengths are latched in seconds at each articulation.
template<Kind K>
class Instrument {
    static constexpr int polyphony=32, capacity=64;
    struct Voice {
        atelier::Voice wave{};
        int gate=0;
        float pan=0, last=0;
        uint64_t serial=0;
    } voices[polyphony]{};
    struct Event { double at; int key, channel; float velocity; };
    Event phrase[capacity]{}, queue[capacity]{};
    int used=0, recorded=0, queued=0;
    uint64_t serial=0;
    uint32_t seed=1;
    Settings p{K};
    double clock=0, grid=0, start=0, end=0, next=0, delta=0;
    float rate=48000, seconds=.5f, velocity=0, drum=0, bass=0, fade=0;
    Stereo tail{};
    int root=0, channel=0, step=0;

    float random() {
        seed=1664525u*seed+1013904223u;
        return float(seed>>8)*(1.f/16777216.f);
    }

    void note(int patch,int key,float v,float gate,float pan=0) {
        if (v<=0) return;
        int i=used;
        if (used<polyphony) ++used;
        else {
            i=0;
            // Prefer a release tail. Smooth steals over about a millisecond.
            for (int j=1;j<used;++j) {
                const auto& a=voices[j];
                const auto& b=voices[i];
                if ((a.gate<=0 && b.gate>0) ||
                    ((a.gate<=0)==(b.gate<=0) && a.serial<b.serial)) i=j;
            }
            tail.l+=voices[i].last*(1-voices[i].pan);
            tail.r+=voices[i].last*(1+voices[i].pan);
        }
        auto& s=voices[i];
        s.wave.start(patch,std::clamp(key,0,127),v,rate);
        s.gate=std::max(1,int(rate*gate+.5f));
        s.pan=pan;
        s.serial=++serial;
        s.last=0;
    }

    void schedule(Event e) {
        if (queued==capacity) return;
        int i=queued++;
        while (i>0 && queue[i-1].at<e.at) {
            queue[i]=queue[i-1];
            --i;
        }
        queue[i]=e;
    }

    void answer(int key,int chan,float v) {
        if (recorded && clock+delta*.5>=end) pending();
        note(7,key,v,.32f*seconds,-.12f);
        if (!recorded) {
            start=clock;
            end=start+p.a;
        }
        if (recorded<capacity) phrase[recorded++]={clock,key,chan,v};
    }

    void hit(int key,int chan,float v) {
        // Never predict the future or advance a hit. Snap forward, then
        // delay offbeats by the swing proportion and add up to 12 ms.
        const double sixteenth=std::ceil(grid*4-1.e-6);
        const bool offbeat=std::fmod(sixteenth,2.)!=0.;
        const double wait=std::max(0.,sixteenth*.25-grid);
        const double feel=(offbeat ? .00125*p.a : 0.) + .00012*p.b*random()/seconds;
        schedule({clock+wait+feel,key,chan,v*(1+.003f*p.b*(random()-.5f))});
    }

    void pending() {
        if constexpr (K==Answer) {
            if (recorded && clock+delta*.5>=end) {
                const double last=phrase[recorded-1].at;
                for (int i=recorded-1;i>=0;--i) {
                    auto e=phrase[i];
                    e.at=end+(last-e.at);
                    e.key+=int(p.b);
                    e.velocity*=p.c*.01f;
                    schedule(e);
                }
                recorded=0;
            }
        }
        while (queued && clock+delta*.5>=queue[queued-1].at) {
            const auto e=queue[--queued];
            if constexpr (K==Answer) note(7,e.key,e.velocity,.32f*seconds,.20f);
            else note(17+int(p.c),e.key,e.velocity,.1f);
        }
    }

    static int degree(int position,bool minor) {
        constexpr int offsets[2][7]={{0,2,4,5,7,9,11},{0,2,3,5,7,8,10}};
        return (position/7)*12+offsets[minor][position%7];
    }

    void pattern() {
        if (!velocity || clock+delta*.5<next) return;
        if constexpr (K==Midnight) {
            constexpr int sequence[]={1,4,0,3};
            const int d=sequence[step];
            for (int i=0;i<4;++i) {
                int key=root+degree(d+2*i,p.b>0);
                // Drop the top extensions for close voice leading.
                if (key>root+14) key-=12;
                note(6,key,velocity*(.90f-.07f*i),p.a*seconds*.95f,(i-1.5f)*p.c*.003f);
            }
            step=(step+1)%4;
            next+=p.a;
        } else {
            if constexpr (K==Break) {
                const float v=velocity*drum;
                if (step==0 || step==6 || step==10) note(18,36,v,.1f);
                if (step==4 || step==12) note(18,38,v*.95f,.1f);
                if (!(step%2)) note(18,step==14 ? 46:42,v*(step%4 ? .44f:.30f),.1f,.21f);
                if (step==3 || step==15) note(18,42,v*.24f,.1f,-.27f);
                constexpr int line[]={0,-1,-1,12,-1,-1,7,-1,0,-1,0,-1,-1,10,-1,-1};
                if (line[step]>=0) note(2,36+root%12+line[step],velocity*bass,seconds*.34f);
            } else {
                constexpr int melody[]={0,-1,-1,2,4,-1,7,-1,-1,6,4,-1,2,-1,-1,1};
                if (melody[step]>=0) note(4,root+degree(melody[step],p.a>0),velocity,
                    .001f*p.b,(step%3-1)*.21f);
            }
            next+=.25+(step%2 ? -1:1)*.00125*p.c;
            step=(step+1)%16;
        }
    }

    static float limit(float v) {
        const float excess=std::fabs(v)-.75f;
        return excess<=0 ? v : std::copysign(.75f+.24f*excess/(.24f+excess),v);
    }

public:
    void reset(double hz) {
        rate=rateFor(hz);
        used=queued=recorded=0;
        clock=grid=0;
        seed=0x84c2105u;
        velocity=0;
        tail={};
        fade=std::exp(-850.f/rate);
    }

    void block(Settings values,double bpm,double beat=-1) {
        p=values;
        seconds=float(60./tempoFor(bpm));
        delta=1./(rate*double(seconds));
        if (beat>=0 && beat<1.e10) grid=beat;
        if constexpr (K==Break) {
            drum=db(p.a);
            bass=db(p.b);
        }
    }

    void midi(int status,int key,int value) {
        if (key<0 || key>127 || value<0 || value>127) return;
        const int cmd=status&240, chan=status&15;
        if (cmd==0xb0 && (key==120 || key==123)) {
            velocity=0;
            queued=recorded=0;
            if (key==120) { used=0; tail={}; }
            else for (int i=0;i<used;++i) voices[i].wave.release();
        } else if (cmd==0x90 && value) {
            const float v=value/127.f;
            if constexpr (K==Answer) answer(key,chan,v);
            else if constexpr (K==Pocket) hit(key,chan,v);
            else {
                velocity=v;
                root=key;
                channel=chan;
                step=0;
                next=clock;
            }
        } else if ((cmd==0x80 || cmd==0x90) && channel==chan && root==key) {
            velocity=0;
        }
    }

    Stereo tick() {
        if constexpr (K==Pocket || K==Answer) pending();
        else pattern();
        clock+=delta;
        grid+=delta;
        Stereo s=tail;
        tail.l=clean(tail.l*fade);
        tail.r=clean(tail.r*fade);
        for (int i=0;i<used;) {
            auto& v=voices[i];
            if (v.gate>0 && --v.gate==0) v.wave.release();
            v.last=v.wave.tick();
            s.l+=v.last*(1-v.pan);
            s.r+=v.last*(1+v.pan);
            if (!v.wave.active()) v=voices[--used];
            else ++i;
        }
        return {limit(s.l),limit(s.r)};
    }
};
} // namespace companions
