// SPDX-License-Identifier: GPL-3.0-or-later
#include "DistrhoPlugin.hpp"
#include "../dsp/engine.h"
#include <atomic>
#include <cmath>
#include <cstdint>

START_NAMESPACE_DISTRHO

namespace {
constexpr unsigned kSounds = 20, kPolyphony = 48;
static_assert(sizeof(atelier::names)/sizeof(*atelier::names) == kSounds, "Review the preset ABI");
static_assert(std::atomic<float>::is_always_lock_free, "Parameters must be lock-free");
enum Control : uint32_t { Sound, Output, Tone, Spread, Count };
constexpr float defaults[] = {0, 80, 100, 32};
constexpr const char* controls[] = {"Sound", "Output", "Tone", "Spread"};
constexpr const char* symbols[] = {"sound", "output", "tone", "spread"};

struct Slot {
    atelier::Voice voice{};
    uint64_t age = 0;
    uint8_t channel = 0, key = 0;
    bool down = false, deferred = false;
    float pan = 0, last = 0;
    void lift() noexcept {
        down = deferred = false;
        voice.release();
    }
};

class Atelier final : public Plugin {
    Slot slots[kPolyphony]{};
    std::atomic<float> values[Count]{};
    bool pedal[16]{};
    uint64_t serial = 0;
    unsigned used = 0;
    float rate = 48000, smooth = 0, gain = 0, width = 0, tone = 0;
    float lowL = 0, lowR = 0, tailL = 0, tailR = 0, fade = 0;

    float param(Control i) const noexcept { return values[i].load(std::memory_order_relaxed); }

    void reset(double hz) noexcept {
        rate = (hz >= 8000 && hz <= 768000) ? float(hz) : 48000.f;
        used = 0;
        serial = 0;
        for (auto& x : pedal) x = false;
        gain = param(Output) * .01f;
        width = param(Spread) * .01f;
        tone = coefficient();
        lowL = lowR = tailL = tailR = 0;
        smooth = 1.f - std::exp(-240.f / rate);
        fade = std::exp(-800.f / rate);
    }

    float coefficient() const noexcept {
        // At maximum the low pass becomes a transparent wire.
        const float t = param(Tone) * .01f;
        return (.012f + t*t*t) / 1.012f;
    }

    void trigger(uint8_t channel, uint8_t key, uint8_t velocity, unsigned patch) noexcept {
        unsigned i = used;
        if (used < kPolyphony) {
            ++used;
        } else {
            // Prefer released notes, then sustained, then oldest sounding key.
            auto priority = [](const Slot& s) { return s.down ? 2 : (s.deferred ? 1 : 0); };
            i = 0;
            for (unsigned j = 1; j < used; ++j) {
                const int d = priority(slots[j]) - priority(slots[i]);
                if (d < 0 || (!d && slots[j].age < slots[i].age)) i = j;
            }
            const Slot& old = slots[i];
            tailL += old.last * (1 - old.pan * width);
            tailR += old.last * (1 + old.pan * width);
        }
        Slot& s = slots[i];
        s.age = ++serial;
        s.channel = channel;
        s.key = key;
        s.down = true;
        s.deferred = false;
        s.last = 0;
        // Balance pitch classes around a centred bass and kick drum.
        s.pan = key < 42 ? 0.f : float((int(key) * 7 + 6) % 12 - 6) / 8.f;
        s.voice.start(int(patch), key, velocity / 127.f, rate);
    }

    void event(const MidiEvent& e, unsigned patch) noexcept {
        if (e.size != 3 || e.data[1] > 127 || e.data[2] > 127) return;
        const uint8_t status = e.data[0] & 240, channel = e.data[0] & 15;
        const uint8_t key = e.data[1], v = e.data[2];
        if (status == 0x90 && v) return trigger(channel, key, v, patch);
        if (status == 0x80 || status == 0x90) {
            Slot* first = nullptr;
            for (unsigned i = 0; i < used; ++i) {
                Slot& s = slots[i];
                if (s.down && s.key == key && s.channel == channel && (!first || s.age < first->age))
                    first = &s;
            }
            if (first) {
                first->down = false;
                if (pedal[channel]) first->deferred = true;
                else first->lift();
            }
        } else if (status == 0xb0 && (key == 64 || key == 121 || key == 123 || key == 120)) {
            pedal[channel] = key == 64 && v >= 64;
            for (unsigned i = used; i > 0; --i) {
                Slot& s = slots[i-1];
                if (s.channel != channel) continue;
                if (key == 120) s = slots[--used];
                else if ((key == 123 && s.down) || (!pedal[channel] && s.deferred)) s.lift();
            }
            if (key == 120 && !used) lowL = lowR = tailL = tailR = 0;
        }
    }

    static float limit(float x) noexcept {
        // Unity slope through quiet material, soft ceiling for dense chords.
        const float over = std::fabs(x) - .72f;
        if (over <= 0.f) return x;
        return std::copysign(.72f + .27f * over / (.27f + over), x);
    }

public:
    Atelier() : Plugin(Count, 0, 0) {
        for (unsigned i = 0; i < Count; ++i) values[i].store(defaults[i]);
        reset(getSampleRate());
    }
    uint32_t getVersion() const override { return d_version(0, 1, 0); }

    void initParameter(uint32_t i, Parameter& p) override {
        if (i >= Count) return;
        p.name = controls[i];
        p.symbol = symbols[i];
        p.hints = kParameterIsAutomatable;
        p.ranges.min = 0;
        p.ranges.max = i == Sound ? kSounds - 1 : 100;
        p.ranges.def = defaults[i];
        if (i == Sound) {
            p.hints |= kParameterIsInteger;
            p.enumValues.count = kSounds;
            p.enumValues.restrictedMode = true;
            p.enumValues.values = new ParameterEnumerationValue[kSounds];
            for (unsigned j = 0; j < kSounds; ++j) {
                p.enumValues.values[j].value = float(j);
                p.enumValues.values[j].label = atelier::names[j];
            }
        } else p.unit = "%";
    }

    float getParameterValue(uint32_t i) const override {
        return i < Count ? param(Control(i)) : 0.f;
    }
    void setParameterValue(uint32_t i, float x) override {
        if (i >= Count || !std::isfinite(x)) return;
        const float hi = i == Sound ? kSounds - 1 : 100;
        x = x < 0.f ? 0.f : x > hi ? hi : x;
        values[i].store(i == Sound ? std::round(x) : x, std::memory_order_relaxed);
    }

    void activate() override { reset(getSampleRate()); }
    void sampleRateChanged(double hz) override { reset(hz); }

    void run(const float**, float** outputs, uint32_t frames,
             const MidiEvent* events, uint32_t count) override {
        const auto sound = static_cast<unsigned>(param(Sound));
        const float out = param(Output)*.01f, spread = param(Spread)*.01f, damp = coefficient();
        uint32_t next = 0;
        for (uint32_t f = 0; f < frames; ++f) {
            while (next < count && events[next].frame <= f) event(events[next++], sound);
            gain += smooth*(out-gain);
            width += smooth*(spread-width);
            tone += smooth*(damp-tone);
            float l = tailL, r = tailR;
            if (l || r) {
                tailL = std::fabs(l) < 1e-12f ? 0.f : l * fade;
                tailR = std::fabs(r) < 1e-12f ? 0.f : r * fade;
            }
            for (unsigned i = 0; i < used;) {
                Slot& s = slots[i];
                const float v = s.last = s.voice.tick();
                const float pan = s.pan * width;
                l += v * (1.f - pan);
                r += v * (1.f + pan);
                if (!s.voice.active()) s = slots[--used];
                else ++i;
            }
            lowL += tone * (l - lowL);
            lowR += tone * (r - lowR);
            if (std::fabs(lowL) < 1e-18f) lowL = 0;
            if (std::fabs(lowR) < 1e-18f) lowR = 0;
            outputs[0][f] = limit(lowL * gain);
            outputs[1][f] = limit(lowR * gain);
        }
    }
};
} // namespace

Plugin* createPlugin() { return new Atelier(); }
END_NAMESPACE_DISTRHO
