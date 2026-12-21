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
#include "Controls.h"
#include "../src/plugins/native/offline.h"
#include "../src/plugins/native/aeffectx.h"

[[noreturn]] void fail(const char* msg) {
    std::fprintf(stderr, "Companions test: %s\n", msg);
    std::exit(1);
}
template<size_t N> string ansi(const char (&name)[N]) {
    return string(name, std::find(name, name + N, '\0'));
}
template<class T> string utf(const T* p, int n) {
    return string(p, p+n); // Parameter names use ASCII.
}
#include "../src/plugins/native/vst3.h"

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

static VstTimeInfo timing{};
static companions::Kind tool;
static intptr_t VST_CALL_CONV host(AEffect*, int32_t op, int32_t, intptr_t, void*, float) {
    if (op == audioMasterGetTime) return reinterpret_cast<intptr_t>(&timing);
    if (op == audioMasterVersion) return 2400;
    if (op == audioMasterGetSampleRate) return request.rate;
    if (op == audioMasterGetBlockSize) return block;
    if (op == audioMasterWillReplaceOrAccumulate || op == audioMasterWantMidi) return 1;
    return 0;
}

static void v2(float value) {
    auto create = lookup<AEffect* (VST_CALL_CONV*)(audioMasterCallback)>("VSTPluginMain");
    AEffect* fx = create(host);
    check(fx && fx->magic == kEffectMagic && fx->dispatcher, "VST2 entry");
    auto call = [fx](int op, int i=0, intptr_t v=0, void* data=nullptr, float f=0) {
        return fx->dispatcher(fx,op,i,v,data,f);
    };
    call(effOpen);
    call(effSetSampleRate,0,0,nullptr,float(request.rate));
    call(effSetBlockSize,0,block);
    const int channels=tool<companions::Echo ? 0:2;
    check(fx->processReplacing && fx->numInputs==channels && fx->numOutputs==2, "VST2 buses");
    check(fx->numParams == 3, "VST2 parameter count");
    for (int i=0;i<3;++i) {
        char label[128]{};
        call(effGetParamName,i,0,label);
        check(!std::strcmp(label,companions::specs[tool][i].name), "VST2 controls");
    }
    fx->setParameter(fx,0,value);
    check(std::fabs(fx->getParameter(fx,0)-value)<.001f,"VST2 control readback");
    timing.sampleRate=request.rate;
    timing.tempo=request.bpm;
    timing.timeSigNumerator=timing.timeSigDenominator=4;
    timing.flags=0x2602;
    call(effMainsChanged,0,1);
    call(71);
    Audio in, out;
    in.allocate(channels);
    out.allocate(2);
    stream(in,out,channels,2,[]{return 0;},[&](int frame,int n,int first,int last) {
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
        timing.samplePos=frame;
        timing.ppqPos=frame*request.bpm/(60*request.rate);
        fx->processReplacing(fx,in.pointers.data(),out.pointers.data(),n);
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
    check(report.instrument==(tool<companions::Echo),"VST3 bus layout");
    for (const auto& c:companions::specs[tool]) {
        bool found=false;
        for (const auto& item:report.parameters) {
            if (item.find("\"name\":\""+string(c.name)+"\"")==string::npos) continue;
            unsigned id=0;
            check(std::sscanf(item.c_str(),"{\"id\":%u",&id)==1,"VST3 parameter ID");
            if (&c==companions::specs[tool]) request.changes.push_back({id,0});
            found=true;
        }
        check(found,"Missing VST3 parameter");
    }
    check(request.changes.size()==1,"VST3 controls");
}

#ifdef _WIN32
int wmain(int argc,wchar_t** argv) {
    check(argc==4 && argv[3][0]>='0' && argv[3][0]<'8', "format, path and index expected");
    tool=companions::Kind(argv[3][0]-'0');
    const bool third = !std::wcscmp(argv[1],L"vst3");
    lib = LoadLibraryW(argv[2]);
#else
int main(int argc,char** argv) {
    check(argc==4 && argv[3][0]>='0' && argv[3][0]<'8', "format, path and index expected");
    tool=companions::Kind(argv[3][0]-'0');
    const bool third = !std::strcmp(argv[1],"vst3");
    lib = dlopen(argv[2],RTLD_NOW|RTLD_LOCAL);
    if (!lib) fail(dlerror());
#endif
    check(lib != nullptr,"open plug-in");
    if (third) startV3();
    request.frames=48000*4+91;
    request.bpm=120;
    request.rate=48000;
    vector<int16_t> previous;
    for (float value:{0.f,1.f}) {
        if (tool<companions::Echo) {
            const int key=tool==companions::Pocket ? 36:60;
            request.events={{79,key,1,.8f},{9200,key,1,0},{18800,key+2,2,.7f},{52000,key+2,2,0}};
        } else {
            request.channels=2;
            request.bytes=4;
            request.samples=std::fopen("input.pcm","w+b");
            check(request.samples,"open input");
            request.inFrames=8192;
            for (int j=0;j<request.inFrames;++j) {
                const float a=j==79 ? .5f : 0;
                const float b=j==84 ? .45f : 0;
                std::fwrite(&a,4,1,request.samples);
                std::fwrite(&b,4,1,request.samples);
            }
            std::rewind(request.samples);
        }
        request.output=std::fopen("offline-test.pcm","w+b");
        check(request.output, "open test output");
        if (third) {
            request.changes[0].value=value;
            v3render(true);
        } else v2(value);
        if (request.samples) std::fclose(request.samples);
        std::rewind(request.output);
        vector<int16_t> pcm(request.frames*2);
        check(fread(pcm.data(),2,pcm.size(),request.output)==pcm.size(),"render length");
        std::fclose(request.output);
        check(std::all_of(pcm.begin(),pcm.begin()+2*79,[](int a){return !a;}),"event offset");
        check(std::any_of(pcm.begin(),pcm.begin()+2*13000,[](int a){return std::abs(a)>60;}),"audible output");
        check(std::none_of(pcm.begin(),pcm.end(),[](int a){return std::abs(a)>=32767;}),"unexpected clipping");
        if (tool==companions::Echo) {
            const int delay=value==0 ? 6000:192000;
            check(pcm[(79+delay)*2]>100,"repeat on sixteenth grid");
        }
        check(pcm!=previous,"first control must change the sound");
        previous=std::move(pcm);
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
    std::printf("%s passed plug-in %d audio and controls\n",third ? "VST3" : "VST2",int(tool));
}
