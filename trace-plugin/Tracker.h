// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>

namespace trace {

struct Settings {
    float gate = -48;
    float reference = 440;
    float stability = 18;
    float transpose = 0;
};

// Keep two mirrored, decimated windows. Choose the stronger side at each
// analysis hop so a single mic or inverted stereo copy won't cancel out.
class Tracker {
    static constexpr int capacity = 512;
    static constexpr float pi = 3.141592653589793f;
    struct Channel {
        float low = 0, sum = 0, dc = 0;
        float samples[capacity * 2]{};

        void push(float sample, float filter) noexcept {
            const float x = std::isfinite(sample) ? std::clamp(sample, -4.f, 4.f) : 0;
            low += filter * (x - low);
            if (std::abs(low) < 1e-20f) low = 0;
            sum += low;
        }

        void save(int i, float scale, float highPass) noexcept {
            const float x = sum * scale;
            sum = 0;
            dc += highPass * (x - dc);
            if (std::abs(dc) < 1e-20f) dc = 0;
            samples[i] = samples[i + capacity] = x - dc;
        }

        float power(int start, int size) const noexcept {
            float energy = 0;
            for (int i = start; i < start + size; ++i)
                energy += samples[i] * samples[i];
            return energy / size;
        }
    };
    Channel left, right;
    float rate = 0, filter = 0, highPass = 0;
    int divide = 0, window = 0, hop = 0, minLag = 0, maxLag = 0;
    int phase = 0, pos = 0, countdown = 0;
    int candidate = -1, streak = 0, current = -1, missed = 0;

    // Cumulative mean normalized difference. Take the first sufficiently
    // periodic trough, then refine its period by a parabola on raw distances.
    float frequency(const float* samples) const noexcept {
        float total = 0, previous = 0, older = 0, normalized = 1;
        for (int lag = 1; lag <= maxLag + 1; ++lag) {
            const float* past = samples - lag;
            float distance = 0;
            for (int i = 0; i < window; ++i) {
                const float d = samples[i] - past[i];
                distance += d * d;
            }
            if (lag > minLag && normalized < .17f && previous < older && previous <= distance) {
                const float curvature = older - 2 * previous + distance;
                const float offset = curvature > 1e-18f ? (older - distance) * .5f / curvature : 0;
                return rate / (lag - 1 + std::clamp(offset, -.5f, .5f));
            }
            total += distance;
            normalized = total > 1e-18f ? lag * distance / total : 1;
            older = previous;
            previous = distance;
        }
        return 0;
    }

public:
    void reset(double sampleRate) noexcept {
        *this = Tracker{};
        if (!std::isfinite(sampleRate) || sampleRate < 8000 || sampleRate > 384000) return;
        divide = static_cast<int>(std::ceil(sampleRate / 12000));
        rate = static_cast<float>(sampleRate / divide);
        filter = 1.f - std::exp(-2 * pi * 2900.f / static_cast<float>(sampleRate));
        highPass = 1.f - std::exp(-2 * pi * 32.f / rate);
        window = static_cast<int>(std::ceil(.018f * rate));
        hop = static_cast<int>(std::round(.006f * rate));
        minLag = static_cast<int>(rate / 1100);
        maxLag = static_cast<int>(std::ceil(rate / 63));
        // At 12 kHz this is at most 408 samples, below the 512 ring length.
        countdown = window + maxLag + 1;
    }

    // Retain the active note until the host accepts its matching note-off.
    template<typename Emit>
    bool release(Emit& emit) noexcept {
        if (current < 0) return true;
        if (!emit(current, 0)) return false;
        current = -1;
        return true;
    }

    template<typename Emit>
    void tick(float l, float r, const Settings& knobs, Emit& emit) noexcept {
        if (!divide) return;
        left.push(l, filter);
        right.push(r, filter);
        if (++phase != divide) return;
        phase = 0;
        left.save(pos, 1.f / divide, highPass);
        right.save(pos, 1.f / divide, highPass);
        pos = (pos + 1) % capacity;
        if (--countdown) return;
        countdown = hop;

        const int start = pos + capacity - window;
        const float a = left.power(start, window), b = right.power(start, window);
        const float power = std::max(a, b);
        const float gate = std::pow(10.f, knobs.gate / 10);
        const float hz = power >= gate ? frequency((b > a ? right : left).samples + start) : 0;
        if (hz < 64 || hz > 1110) {
            candidate = -1;
            streak = 0;
            if (missed < 2) ++missed;
            if (missed == 2) release(emit);
            return;
        }
        missed = 0;
        const float key = 69.f + 12.f * std::log2(hz / knobs.reference) + knobs.transpose;
        const int note = static_cast<int>(std::round(key));
        if (current >= 0 && std::abs(key - current) < .65f) {
            candidate = -1;
            streak = 0;
            return;
        }
        if (candidate != note) {
            candidate = note;
            streak = 0;
        }
        const int needed = std::max(1, static_cast<int>(std::round(knobs.stability * rate / (1000 * hop))));
        if (streak < needed) ++streak;
        if (streak < needed || !release(emit)) return;
        const float db = 10.f * std::log10(power);
        const int velocity = static_cast<int>(std::clamp(127.f + 1.8f * db, 1.f, 127.f));
        if (emit(note, velocity)) current = note;
    }
};

} // namespace trace
