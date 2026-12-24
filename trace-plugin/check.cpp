// SPDX-License-Identifier: GPL-3.0-or-later
// Test the compiled plug-in through VST3, including event routing and automation.
// The synthetic, single-frequency probes never open a playback device.
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#else
#include <dlfcn.h>
#endif
#include <chrono>
#include <cstdlib>
#include <limits>
#include "Tracker.h"
#include "offline.h"

[[noreturn]] void fail(const char* message) {
    std::fprintf(stderr, "Trace test: %s\n", message);
    std::exit(1);
}
template<size_t N> string ansi(const char (&name)[N]) {
    return string(name, std::find(name, name + N, '\0'));
}
template<class T> string utf(const T* p, int n) { return string(p, p + n); }
#include "vst3.h"

#ifdef _WIN32
static HMODULE lib;
template<class Fn> Fn lookup(const char* name) {
    auto fn = GetProcAddress(lib, name);
#else
static void* lib;
template<class Fn> Fn lookup(const char* name) {
    auto fn = dlsym(lib, name);
#endif
    check(fn != nullptr, name);
    return reinterpret_cast<Fn>(fn);
}

using Factory = Steinberg::IPluginFactory* (PLUGIN_API*)();
constexpr double tau = 6.283185307179586;
static_assert(sizeof(trace::Tracker) < 12 * 1024);

static unsigned control(const char* name) {
    for (const auto& item : report.parameters) {
        if (item.find("\"name\":\"" + string(name) + "\"") == string::npos) continue;
        unsigned id = 0;
        check(std::sscanf(item.c_str(), "{\"id\":%u", &id) == 1, "VST3 parameter ID");
        return id;
    }
    fail(name);
}

static void testModule() {
    using namespace v3;
    auto factoryFn = lookup<Factory>("GetPluginFactory");
    Handler handler;
    processV3Factory(factoryFn(), false, handler);
    check(report.name == "CURE8 Trace" && !report.instrument, "Expected Trace effect");
    for (auto name : {"Gate", "A4", "Stability", "Transpose"}) control(name);

    Application app;
    auto factory = factoryFn();
    auto factory3 = get<IPluginFactory3>(factory, IPluginFactory3_iid);
    if (factory3) factory3->setHostContext(&app);
    IComponent* component = nullptr;
    for (int i = 0; i < factory->countClasses(); ++i) {
        PClassInfo info{};
        if (factory->getClassInfo(i, &info) != kResultOk || ansi(info.category) != kVstAudioEffectClass)
            continue;
        void* p = nullptr;
        check(factory->createInstance(info.cid, IComponent_iid, &p) == kResultOk, "Open processor");
        component = static_cast<IComponent*>(p);
        break;
    }
    check(component && component->initialize(&app) == kResultOk, "Initialize VST3");
    auto processor = get<IAudioProcessor>(component, IAudioProcessor_iid);
    check(processor && processor->getLatencySamples() == 0, "No audio path delay");
    ProcessSetup setup{kRealtime, kSample32, block, 48000};
    check(processor->setupProcessing(setup) == kResultOk, "Real-time processing");
    Buses input, output;
    input.setup(component, kInput);
    output.setup(component, kOutput);
    check(input.channels() == 2 && output.channels() == 2, "Stereo audio buses");
    BusInfo notes{};
    check(component->getBusCount(kEvent, kOutput) == 1 &&
          component->getBusInfo(kEvent, kOutput, 0, notes) == kResultOk &&
          notes.channelCount == 1, "VST3 event output");
    component->activateBus(kEvent, kOutput, 0, true);
    check(component->setActive(true) == kResultOk, "Activate VST3");
    processor->setProcessing(true);
    Events events;
    Changes changes;
    ProcessContext ctx{};
    ctx.state = ProcessContext::kPlaying | ProcessContext::kProjectTimeMusicValid |
                ProcessContext::kTimeSigValid | ProcessContext::kTempoValid;
    ctx.sampleRate = 48000;
    ctx.timeSigNumerator = ctx.timeSigDenominator = 4;
    ctx.tempo = 120;
    ProcessData data;
    data.processMode = kRealtime;
    data.processContext = &ctx;
    data.numInputs = data.numOutputs = 1;
    data.inputs = input.buses.data();
    data.outputs = output.buses.data();
    data.inputParameterChanges = &changes;
    data.outputEvents = &events;
    int frame = 0;
    auto probe = [&](int samples, double hz, int expected, bool inPlace = false) {
        int ons = 0, offs = 0;
        for (int i = 0; i < samples;) {
            const int n = std::min(257, samples - i);
            data.numSamples = n;
            data.outputs = inPlace ? input.buses.data() : output.buses.data();
            for (int j = 0; j < n; ++j) {
                input.audio[0][j] = 0;
                input.audio[1][j] = .1f * std::sin((i + j) * tau * hz / 48000);
            }
            auto original = input.audio.data;
            ctx.projectTimeSamples = frame;
            ctx.projectTimeMusic = frame / 24000.;
            check(processor->process(data) == kResultOk, "Process VST3 block");
            for (int ch = 0; ch < 2; ++ch)
                check(!std::memcmp(original.data() + ch * block, data.outputs[0].channelBuffers32[ch],
                                   n * sizeof(float)), "Audio pass-through");
            int offset = -1;
            for (const auto& e : events.items) {
                check(e.busIndex == 0 && e.sampleOffset >= 0 && e.sampleOffset < n &&
                      e.sampleOffset >= offset, "Event bus and sample offset");
                offset = e.sampleOffset;
                if (e.type == Event::kNoteOnEvent) {
                    check(e.noteOn.channel == 0 && e.noteOn.pitch == expected &&
                          e.noteOn.velocity > 0 && e.noteOn.velocity <= 1 &&
                          e.noteOn.noteId == -1, "Note-on pitch and velocity");
                    ++ons;
                } else {
                    check(e.type == Event::kNoteOffEvent && e.noteOff.channel == 0 &&
                          e.noteOff.pitch == -expected && e.noteOff.noteId == -1, "Note-off");
                    ++offs;
                }
            }
            events.items.clear();
            changes.queues.clear();
            i += n;
            frame += n;
        }
        check(ons == int(expected > 0) && offs == int(expected < 0), "Note event count");
    };
    data.outputEvents = nullptr;
    probe(4800, 440, 0);
    data.outputEvents = &events;
    probe(9600, 440, 69);
    probe(6400, 0, -69);
    changes.send(control("Transpose"), .75);
    probe(9600, 440, 81, true);
    frame = 0;
    probe(257, 0, -81);
    changes.send(control("Gate"), 1);
    probe(8000, 440, 0);

    processor->setProcessing(false);
    component->setActive(false);
    processor->release();
    component->terminate();
    component->release();
    if (factory3) factory3->release();
    factory->release();
}

static void testTracker() {
    trace::Tracker tracker;
    trace::Settings knobs;
    for (const int rate : {8000, 32000, 44100, 48000, 88200, 96000, 192000, 384000}) {
        for (const int midi : {36, 48, 57, 69, 81, 84}) {
            tracker.reset(rate);
            const double hz = knobs.reference * std::exp2((midi - 69) / 12.);
            int ons = 0, offs = 0, start = -1;
            int sample = 0;
            auto send = [&](int key, int velocity) {
                check(key == midi, "Pitch across sample rates");
                if (velocity) { ++ons; start = sample; } else ++offs;
                return true;
            };
            for (; sample < rate / 4; ++sample) {
                const float s = float(.15 * std::sin(tau * sample * hz / rate) +
                                      .04 * std::sin(2 * tau * sample * hz / rate));
                tracker.tick(s, -s, knobs, send);
            }
            for (int i = 0; i < rate / 8; ++i) tracker.tick(0, 0, knobs, send);
            check(ons == 1 && offs == 1 && start <= .06 * rate, "Stable note and bounded onset");
        }
    }
    tracker.reset(48000);
    auto never = [](int, int) { fail("Unexpected note from silence, noise or DC"); return false; };
    uint32_t seed = 12345;
    for (int i = 0; i < 48000; ++i) {
        seed = 1664525 * seed + 1013904223;
        tracker.tick(float(seed) / 4294967296.f - .5f, .03f, knobs, never);
    }
    tracker.reset(48000);
    for (int i = 0; i < 48000; ++i)
        tracker.tick(std::numeric_limits<float>::infinity(), NAN, knobs, never);
    knobs.reference = 420;
    knobs.stability = 90;
    int accepted = 0, retries = 0;
    auto send = [&](int key, int velocity) {
        check(key == 69, "A4 reference");
        if (velocity) ++accepted;
        else ++retries;
        return velocity || retries > 1;
    };
    for (int i = 0; i < 2400; ++i) tracker.tick(.2f * std::sin(tau * 420 * i / 48000), 0, knobs, send);
    check(!accepted, "Reject short note");
    for (int i = 0; i < 9600; ++i) tracker.tick(.2f * std::sin(tau * 420 * i / 48000), 0, knobs, send);
    for (int i = 0; i < 6000; ++i) tracker.tick(0, 0, knobs, send);
    check(accepted == 1 && retries == 2, "Retry a refused note-off exactly once");
}

static void benchmark() {
    // Deliberately aperiodic to exercise the full lag search on every hop.
    trace::Tracker tracker;
    tracker.reset(48000);
    trace::Settings settings;
    unsigned count = 0;
    auto save = [&](int, int) { ++count; return true; };
    uint32_t state = 1;
    constexpr int seconds = 12;
    const auto begin = std::chrono::steady_clock::now();
    for (int i = 0; i < 48000 * seconds; ++i) {
        state = state * 1664525 + 1013904223;
        const float x = float(state) / 4294967296.f - .5f;
        tracker.tick(x, -x, settings, save);
    }
    const auto time = std::chrono::steady_clock::now() - begin;
    const double ms = std::chrono::duration<double, std::milli>(time).count();
    std::printf("48 kHz stereo noise: %.2f ms per second, %u events\n", ms / seconds, count);
    check(count == 0, "Unvoiced noise produced notes");
}

#ifdef _WIN32
int wmain(int argc, wchar_t** argv) {
    check(argc == 2, "VST3 path required");
    lib = LoadLibraryW(argv[1]);
    check(lib != nullptr, "Load VST3");
    check(lookup<bool (*)()>("InitDll")(), "InitDll");
#else
int main(int argc, char** argv) {
    check(argc == 2, "VST3 path required");
    lib = dlopen(argv[1], RTLD_NOW | RTLD_LOCAL);
    if (!lib) fail(dlerror());
#ifdef __APPLE__
    check(lookup<bool (*)(void*)>("bundleEntry")(nullptr), "bundleEntry");
#else
    check(lookup<bool (*)(void*)>("ModuleEntry")(lib), "ModuleEntry");
#endif
#endif
    testModule();
    testTracker();
    benchmark();
#ifdef _WIN32
    check(lookup<bool (*)()>("ExitDll")(), "ExitDll");
    FreeLibrary(lib);
#elif defined(__APPLE__)
    check(lookup<bool (*)()>("bundleExit")(), "bundleExit");
    dlclose(lib);
#else
    check(lookup<bool (*)(void*)>("ModuleExit")(), "ModuleExit");
    dlclose(lib);
#endif
    std::printf("Trace VST3 passed event, audio, transport, automation and pitch checks. Tracker bytes: %zu\n",
                sizeof(trace::Tracker));
}
