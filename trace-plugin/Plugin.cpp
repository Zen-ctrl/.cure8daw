// SPDX-License-Identifier: GPL-3.0-or-later
#include "DistrhoPlugin.hpp"
#include "Tracker.h"
#include <atomic>

START_NAMESPACE_DISTRHO
namespace {

static_assert(std::atomic<float>::is_always_lock_free);
struct Control {
    const char* name;
    const char* symbol;
    const char* unit;
    float min, max, initial;
    bool integer;
};
constexpr trace::Settings defaults{};
constexpr Control controls[] = {
    {"Gate", "gate", "dB", -72, -18, defaults.gate, false},
    {"A4", "reference", "Hz", 400, 480, defaults.reference, false},
    {"Stability", "stability", "ms", 6, 90, defaults.stability, true},
    {"Transpose", "transpose", "st", -24, 24, defaults.transpose, true},
};
constexpr uint32_t count = sizeof(controls) / sizeof(controls[0]);

class Trace final : public Plugin {
    std::atomic<float> values[count]{};
    trace::Tracker tracker;
    bool playing = false, pendingReset = false;
    uint64_t previousFrame = 0, expectedFrame = 0;

public:
    Trace() : Plugin(count, 0, 0) {
        for (uint32_t i = 0; i < count; ++i) values[i].store(controls[i].initial);
        tracker.reset(getSampleRate());
    }

    uint32_t getVersion() const override { return d_version(0, 1, 0); }

    void initParameter(uint32_t i, Parameter& p) override {
        if (i >= count) return;
        const auto& c = controls[i];
        p.name = c.name;
        p.symbol = c.symbol;
        p.unit = c.unit;
        p.hints = kParameterIsAutomatable;
        if (c.integer) p.hints |= kParameterIsInteger;
        p.ranges.min = c.min;
        p.ranges.max = c.max;
        p.ranges.def = c.initial;
    }

    float getParameterValue(uint32_t i) const override {
        return i < count ? values[i].load(std::memory_order_relaxed) : 0;
    }

    void setParameterValue(uint32_t i, float x) override {
        if (i >= count || !std::isfinite(x)) return;
        const auto& c = controls[i];
        x = std::clamp(x, c.min, c.max);
        values[i].store(c.integer ? std::round(x) : x, std::memory_order_relaxed);
    }

    void activate() override {
        tracker.reset(getSampleRate());
        pendingReset = playing = false;
        previousFrame = expectedFrame = 0;
    }

    void sampleRateChanged(double) override { pendingReset = true; }

    void run(const float** inputs, float** outputs, uint32_t frames) override {
        if (!frames) return;
        const trace::Settings settings{
            getParameterValue(0), getParameterValue(1), getParameterValue(2), getParameterValue(3)
        };
        MidiEvent e{};
        e.size = 3;
        auto send = [&](int note, int velocity) noexcept {
            e.data[0] = velocity ? 0x90 : 0x80;
            e.data[1] = static_cast<uint8_t>(note);
            e.data[2] = static_cast<uint8_t>(velocity);
            return writeMidiEvent(e);
        };
        const auto& transport = getTimePosition();
        // Some hosts always report frame 0 while monitoring. Leave that case alone.
        if (playing != transport.playing ||
            (playing && transport.frame != expectedFrame && (transport.frame || previousFrame)))
            pendingReset = true;
        playing = transport.playing;
        previousFrame = transport.frame;
        expectedFrame = transport.frame + frames;
        if (pendingReset && tracker.release(send)) {
            tracker.reset(getSampleRate());
            pendingReset = false;
        }
        for (uint32_t i = 0; i < frames; ++i) {
            const float l = inputs[0][i], r = inputs[1][i];
            outputs[0][i] = l;
            outputs[1][i] = r;
            e.frame = i;
            if (!pendingReset) tracker.tick(l, r, settings, send);
        }
    }
};
} // namespace

Plugin* createPlugin() { return new Trace(); }
END_NAMESPACE_DISTRHO
