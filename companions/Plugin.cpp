// SPDX-License-Identifier: GPL-3.0-or-later
#include "DistrhoPlugin.hpp"
#include <atomic>
#if DISTRHO_PLUGIN_IS_SYNTH
#include "Instruments.h"
#else
#include "Effects.h"
#endif

START_NAMESPACE_DISTRHO
namespace {
using namespace companions;
constexpr Kind tool=static_cast<Kind>(C8_INDEX);
static_assert((tool<Echo)==DISTRHO_PLUGIN_IS_SYNTH,"Check plug-in buses");
static_assert(std::atomic<float>::is_always_lock_free,"Parameters must be lock-free");

class Companion final : public Plugin {
    std::atomic<float> parameters[companions::count]{};
#if DISTRHO_PLUGIN_IS_SYNTH
    Instrument<tool> dsp;
    bool playing=false;
    uint64_t expected=0;
#else
    Effect<tool> dsp;
#endif
    void reset(double hz) {
        dsp.reset(hz);
#if DISTRHO_PLUGIN_IS_SYNTH
        playing=false;
#endif
    }

public:
    Companion(): Plugin(companions::count,0,0) {
        for (unsigned i=0;i<companions::count;++i) parameters[i].store(specs[tool][i].initial);
        reset(getSampleRate());
    }
    uint32_t getVersion() const override { return d_version(0,1,0); }
    void initParameter(uint32_t i, Parameter& p) override {
        if (i>=companions::count) return;
        const auto& c=specs[tool][i];
        p.name=c.name;
        p.symbol=c.symbol;
        p.unit=c.unit;
        p.hints=kParameterIsAutomatable;
        if (c.integer) p.hints|=kParameterIsInteger;
        if (c.integer && c.minimum==0 && c.maximum==1) p.hints|=kParameterIsBoolean;
        p.ranges.min=c.minimum;
        p.ranges.max=c.maximum;
        p.ranges.def=c.initial;
    }
    float getParameterValue(uint32_t i) const override {
        return i<companions::count ? parameters[i].load(std::memory_order_relaxed) : 0;
    }
    void setParameterValue(uint32_t i,float x) override {
        if (i>=companions::count || !std::isfinite(x)) return;
        const auto& c=specs[tool][i];
        x=std::clamp(x,c.minimum,c.maximum);
        parameters[i].store(c.integer ? std::round(x):x,std::memory_order_relaxed);
    }
    void activate() override { reset(getSampleRate()); }
    void sampleRateChanged(double hz) override { reset(hz); }

    void run(const float** inputs,float** outputs,uint32_t frames
#if DISTRHO_PLUGIN_IS_SYNTH
        ,const MidiEvent* events,uint32_t n
#endif
    ) override {
        const Settings p(getParameterValue(0),getParameterValue(1),getParameterValue(2));
#if DISTRHO_PLUGIN_WANT_TIMEPOS
        const auto& transport=getTimePosition();
        const auto& bbt=transport.bbt;
        const double bpm=tempoFor(bbt.beatsPerMinute);
#else
        constexpr double bpm=120.;
#endif
#if DISTRHO_PLUGIN_IS_SYNTH
        if (playing && (!transport.playing || (bbt.valid && transport.frame!=expected)))
            dsp.reset(getSampleRate());
        playing=transport.playing;
        expected=transport.frame+frames;
        const double phase=playing && bbt.valid && bbt.ticksPerBeat>0 && bbt.beatType==4
            ? bbt.tick/bbt.ticksPerBeat : -1.;
        dsp.block(p,bpm,phase);
        uint32_t next=0;
#else
        dsp.block(p,bpm);
#endif
        for (uint32_t f=0;f<frames;++f) {
#if DISTRHO_PLUGIN_IS_SYNTH
            while (next<n && events[next].frame<=f) {
                const auto& e=events[next++];
                if (e.size==3) dsp.midi(e.data[0],e.data[1],e.data[2]);
            }
            const auto s=dsp.tick();
#else
            const auto s=dsp.tick(inputs[0][f],inputs[1][f]);
#endif
            outputs[0][f]=s.l;
            outputs[1][f]=s.r;
        }
    }
};
} // namespace
Plugin* createPlugin() { return new Companion(); }
END_NAMESPACE_DISTRHO
