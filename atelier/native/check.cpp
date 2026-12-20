// SPDX-License-Identifier: GPL-3.0-or-later
// Load only the freshly built modules. All audio goes to a local test file.
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#else
#include <dlfcn.h>
#endif
#include <cstdlib>
#include <set>
#include "../../src/plugins/native/offline.h"
#include "../../src/plugins/native/aeffectx.h"

[[noreturn]] void fail(const char* msg) {
    std::fprintf(stderr, "Atelier test: %s\n", msg);
    std::exit(1);
}
template<size_t N> string ansi(const char (&name)[N]) {
    return string(name, std::find(name, name + N, '\0'));
}
template<class T> string utf(const T* p, int n) {
    return string(p, p+n); // Parameter names use ASCII.
}
#include "../../src/plugins/native/vst3.h"

#ifdef _WIN32
static HMODULE lib;
template<class Fn> Fn lookup(const char* symbol) {
    auto fn = GetProcAddress(lib, symbol);
#else
static void* lib;
template<class Fn> Fn lookup(const char* symbol) {
    auto fn = dlsym(lib, symbol);
#endif
    check(fn != nullptr, symbol);
    return reinterpret_cast<Fn>(fn);
}

static intptr_t VST_CALL_CONV host(AEffect*, int32_t op, int32_t, intptr_t, void*, float) {
    if (op == audioMasterVersion) return 2400;
    if (op == audioMasterGetSampleRate) return request.rate;
    if (op == audioMasterGetBlockSize) return block;
    if (op == audioMasterWillReplaceOrAccumulate || op == audioMasterWantMidi) return 1;
    return 0;
}

static void v2(int patch) {
    auto create = lookup<AEffect* (VST_CALL_CONV*)(audioMasterCallback)>("VSTPluginMain");
    AEffect* fx = create(host);
    check(fx && fx->magic == kEffectMagic && fx->dispatcher, "VST2 entry");
    auto call = [fx](int op, int i=0, intptr_t v=0, void* data=nullptr, float f=0) {
        return fx->dispatcher(fx,op,i,v,data,f);
    };
    call(effOpen);
    call(effSetSampleRate,0,0,nullptr,float(request.rate));
    call(effSetBlockSize,0,block);
    check(fx->processReplacing && !fx->numInputs && fx->numOutputs == 2, "stereo synth");
    check(fx->numParams == 4, "VST2 parameter count");
    char label[128]{};
    call(effGetParamName,0,0,label);
    check(!std::strcmp(label,"Sound"), "VST2 Sound control");
    fx->setParameter(fx,0,patch/19.f);
    check(std::fabs(fx->getParameter(fx,0)-patch/19.f) < .001f, "VST2 patch readback");
    call(effMainsChanged,0,1);
    call(71);
    Audio in, out;
    in.allocate(0);
    out.allocate(2);
    stream(in,out,0,2,[]{return 0;},[&](int frame,int n,int first,int last) {
        vector<VstMidiEvent> notes(last-first);
        vector<void*> packet(2 + std::max(last-first,2));
        int count=last-first;
        std::memcpy(packet.data(),&count,sizeof(count));
        for(int i=first;i<last;i++) {
            const Note& note=request.events[i];
            auto& midi=notes[i-first];
            midi.type=kVstMidiType;
            midi.byteSize=sizeof(midi);
            midi.deltaFrames=note.frame-frame;
            midi.midiData[0]=char(note.velocity ? 0x90 : 0x80);
            midi.midiData[1]=char(note.pitch);
            midi.midiData[2]=char(std::round(note.velocity*127.f));
            packet[2+i-first]=&midi;
        }
        if (count) call(effProcessEvents,0,0,packet.data());
        fx->processReplacing(fx,nullptr,out.pointers.data(),n);
    });
    call(72);
    call(effMainsChanged,0,0);
    call(effClose);
}

using V3Factory = Steinberg::IPluginFactory* (PLUGIN_API*)();
static void v3render(bool render) {
    v3::Handler handler;
    processV3Factory(lookup<V3Factory>("GetPluginFactory")(),render,handler);
}
static void startV3() {
#ifdef _WIN32
    check(lookup<bool (*)()>("InitDll")(), "InitDll");
#elif defined(__APPLE__)
    check(lookup<bool (*)(void*)>("bundleEntry")(nullptr), "bundleEntry");
#else
    check(lookup<bool (*)(void*)>("ModuleEntry")(lib), "ModuleEntry");
#endif
    v3render(false);
    check(report.instrument, "VST3 instrument flag");
    for(const auto& item:report.parameters) {
        if (item.find("\"name\":\"Sound\"") == string::npos) continue;
        unsigned id=0;
        check(std::sscanf(item.c_str(),"{\"id\":%u",&id)==1,"VST3 parameter ID");
        request.changes.push_back({id,0});
    }
    check(request.changes.size()==1, "VST3 Sound control");
}

#ifdef _WIN32
int wmain(int argc,wchar_t** argv) {
    check(argc==3, "format and path expected");
    const bool third = !std::wcscmp(argv[1],L"vst3");
    lib = LoadLibraryW(argv[2]);
#else
int main(int argc,char** argv) {
    check(argc==3, "format and path expected");
    const bool third = !std::strcmp(argv[1],"vst3");
    lib = dlopen(argv[2],RTLD_NOW|RTLD_LOCAL);
    if (!lib) fail(dlerror());
#endif
    check(lib != nullptr,"open plug-in");
    if (third) startV3();
    std::set<vector<int16_t>> renders;
    request.frames = 48000 * 3 + 91;
    request.rate = 48000;
    for (int patch=0;patch<20;patch++) {
        const int key = patch < 18 ? 60 : 36;
        request.events = {{79,key,1,1.f}, {7600,key,1,0.f}};
        request.output = std::fopen("offline-test.pcm","w+b");
        check(request.output, "open test output");
        if (third) {
            request.changes[0].value=patch/19.f;
            v3render(true);
        } else v2(patch);
        std::rewind(request.output);
        vector<int16_t> pcm(request.frames*2);
        check(fread(pcm.data(),2,pcm.size(),request.output)==pcm.size(),"render length");
        std::fclose(request.output);
        check(std::all_of(pcm.begin(),pcm.begin()+2*79,[](int a){return !a;}),"MIDI offset");
        check(std::any_of(pcm.begin(),pcm.begin()+2*7600,[](int a){return std::abs(a)>60;}),"audible attack");
        check(std::all_of(pcm.end()-600,pcm.end(),[](int a){return !a;}),"note released");
        check(renders.emplace(pcm.begin(),pcm.begin()+2*7600).second,"distinct patch");
    }
    if (third) {
#ifdef _WIN32
        check(lookup<bool (*)()>("ExitDll")(),"ExitDll");
#elif defined(__APPLE__)
        check(lookup<bool (*)()>("bundleExit")(),"bundleExit");
#else
        check(lookup<bool (*)()>("ModuleExit")(),"ModuleExit");
#endif
    }
#ifdef _WIN32
    FreeLibrary(lib);
#else
    dlclose(lib);
#endif
    std::printf("%s passed all 20 sounds\n",third ? "VST3" : "VST2");
}
