// SPDX-License-Identifier: GPL-3.0-or-later
// cure8daw offline host. One native plug-in and one request per process.
// Never load modules during discovery. An explicit inspection does load code.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <objbase.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <vector>
#include <string>
#include "aeffectx.h"

using std::string;
using std::vector;
constexpr int block = 512;
constexpr int maxChannels = 128;
constexpr unsigned maxFrames = 64 * 1024 * 1024;
[[noreturn]] void fail(const char* reason) {
    fprintf(stderr,"CURE8: %s\n",reason);
    fflush(stderr);
    ExitProcess(2);
}
void check(bool ok,const char* reason) { if(!ok) fail(reason); }
float clean(float v) { return std::isfinite(v)?v:0; }

struct Param { uint32_t id; float value; };
struct Note { int frame, pitch, number; float velocity; };
struct Request {
    int rate=44100, frames=0, inFrames=0, channels=0, bytes=0, preset=-1;
    bool editor=false, signal=false;
    int channel=1, msb=-1, lsb=-1, program=-1;
    double bpm=120;
    vector<Param> changes;
    vector<Note> events;
    FILE* samples=nullptr;
    FILE* output=nullptr;
    template<class T> static T field(FILE* file) {
        T val;
        check(fread(&val,sizeof(val),1,file)==1,"Incomplete host request.");
        return val;
    }
    void open(bool render) {
        output=fopen("result.bin","wb");
        check(output,"Cannot create temporary plug-in output.");
        if(!render) return;
        FILE* f=fopen("request.bin","rb");
        check(f && field<unsigned>(f)==0x31503843,"Unknown host request.");
        rate=field<int>(f); frames=field<int>(f); inFrames=field<int>(f);
        channels=field<int>(f); bytes=field<int>(f); preset=field<int>(f);
        unsigned params=field<unsigned>(f), notes=field<unsigned>(f);
        bpm=field<double>(f);
        check(rate>=8000 && rate<=192000 && frames>0 && unsigned(frames)<=maxFrames
            && unsigned(inFrames)<=maxFrames && params<=8192 && notes<=200000
            && bpm>=1 && bpm<=999,"Invalid request length, rate or tempo.");
        if(inFrames) {
            check((channels==1 || channels==2) && (bytes==2 || bytes==4),"Invalid channel format.");
            samples=fopen("samples.bin","rb");
            check(samples,"Cannot read temporary plug-in input.");
        }
        for(unsigned i=0;i<params;++i) {
            auto p=field<Param>(f);
            check(p.value>=0 && p.value<=1,"Invalid parameter value.");
            changes.push_back(p);
        }
        for(unsigned i=0;i<notes;++i) {
            int start=field<int>(f), end=field<int>(f), pitch=field<int>(f);
            float v=field<float>(f);
            check(start>=0 && end>start && pitch>=0 && pitch<128 && v>=0 && v<=1,
                  "Invalid note information.");
            if(start>=frames || !v) continue;
            events.push_back({start,pitch,int(i),v});
            events.push_back({std::min(end,frames),pitch,int(i),0});
        }
        // Terminate notes before retriggering the same pitch at a block boundary.
        std::stable_sort(events.begin(),events.end(),[](const Note& a,const Note& b) {
            return a.frame==b.frame ? !a.velocity && b.velocity : a.frame<b.frame;
        });
        fclose(f);
    }
} request;

string utf(const wchar_t* txt,int n) {
    int size=WideCharToMultiByte(CP_UTF8,0,txt,n,nullptr,0,nullptr,nullptr);
    string out(size,0);
    if(size) WideCharToMultiByte(CP_UTF8,0,txt,n,out.data(),size,nullptr,nullptr);
    return out;
}
template<size_t N> string ansi(const char (&txt)[N]) {
    int count=int(strnlen(txt,N));
    if(!count) return {};
    if(MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,txt,count,nullptr,0))
        return string(txt,count);
    wchar_t wide[N];
    return utf(wide,MultiByteToWideChar(CP_ACP,0,txt,count,wide,int(N)));
}
string quote(const string& input) {
    string out="\"";
    for(unsigned char ch:input) {
        if(ch=='"' || ch=='\\') out+='\\';
        out+=ch<32?' ':ch;
    }
    return out+"\"";
}
struct Report {
    string name;
    bool instrument=false, editor=false;
    vector<string> parameters, presets;
    void param(unsigned id,string title,float value,string unit) {
        if(title.empty()) title="Parameter "+std::to_string(id);
        parameters.push_back("{\"id\":"+std::to_string(id)+",\"name\":"+quote(title)
            +",\"value\":"+std::to_string(std::clamp(clean(value),0.f,1.f))
            +",\"unit\":"+quote(unit)+"}");
    }
    void preset(string label) {
        presets.push_back(quote(label.empty()?"Program "+std::to_string(presets.size()+1):label));
    }
    void write() {
        auto f=request.output;
        fprintf(f,"{\"name\":%s,\"instrument\":%s,\"editor\":%s,\"parameters\":[",
            quote(name).c_str(),instrument?"true":"false",editor?"true":"false");
        for(size_t i=0;i<parameters.size();++i) fprintf(f,"%s%s",i?",":"",parameters[i].c_str());
        fprintf(f,"],\"presets\":[");
        for(size_t i=0;i<presets.size();++i) fprintf(f,"%s%s",i?",":"",presets[i].c_str());
        fprintf(f,"]}");
    }
} report;

// Planar samples. Allocate once. Some plug-ins write into the input buffers.
struct Audio {
    vector<float> data;
    vector<float*> pointers;
    int count=0;
    void allocate(int channels) {
        check(channels>=0 && channels<=maxChannels,"Too many audio channels.");
        count=channels;
        data.resize(block*channels);
        pointers.resize(channels);
        for(int c=0;c<count;++c) pointers[c]=data.data()+block*c;
    }
    void clear() { std::fill(data.begin(),data.end(),0); }
    float* operator[](int index) { return pointers[index]; }
};

template<class Delay,class Process>
void stream(Audio& input,Audio& output,int nIn,int nOut,Delay delay,Process process) {
    check(nOut>=1,"The plug-in needs an audio output.");
    int16_t pcm[block*2];
    float fp[block*2];
    int first=0, latency=0, n=0;
    for(int frame=0;frame<request.frames+latency;frame+=n) {
        n=std::min(block,request.frames+latency-frame);
        input.clear();
        output.clear();
        int remain=std::min(request.inFrames,request.frames)-frame;
        if(remain>0 && nIn>0) {
            int count=std::min(n,remain);
            int words=count*request.channels;
            void* data=request.bytes==2?static_cast<void*>(pcm):static_cast<void*>(fp);
            check(fread(data,request.bytes,words,request.samples)==size_t(words),"Truncated plug-in input.");
            auto sample=[&](int j) { return request.bytes==2?pcm[j]/32768.f:clean(fp[j]); };
            for(int i=0;i<count;++i) {
                float l=sample(i*request.channels);
                float r=request.channels==1?l:sample(2*i+1);
                if(nIn==1) input[0][i]=.5f*(l+r);
                else {input[0][i]=l; input[1][i]=r;}
            }
        }
        int last=first;
        while(last<int(request.events.size()) && request.events[last].frame<frame+n) ++last;
        process(frame,n,first,last);
        // Program selection and the initial parameter queue can change the
        // reported delay. Query it after processing those first changes.
        if(!frame) {
            latency=delay();
            check(latency>=0 && latency<=request.rate*30,"Unsupported plug-in delay.");
        }
        first=last;
        int skip=std::max(0,latency-frame);
        if(skip>=n) continue;
        for(int i=skip;i<n;++i) for(int c=0;c<2;++c) {
            float v=clean(output[nOut==1?0:c][i]);
            auto sample=int16_t(roundf(std::clamp(v*32768.f,-32768.f,32767.f)));
            pcm[2*(i-skip)+c]=sample;
            request.signal |= sample!=0;
        }
        check(fwrite(pcm,4,n-skip,request.output)==size_t(n-skip),"Disk full during plug-in render.");
    }
}

#include "vst2.h"
#include "vst3.h"

// Optional VST2 arguments leave the existing C8P1 binary request unchanged.
static int midiValue(const wchar_t* s) {
    if(!wcscmp(s,L"-1")) return -1;
    check(*s,"Missing MIDI setting.");
    int value=0;
    for(;*s;++s) {
        check(*s>=L'0' && *s<=L'9',"Invalid MIDI setting.");
        value=value*10+(*s-L'0');
        check(value<128,"MIDI values must be between 0 and 127.");
    }
    return value;
}

int wmain(int argc,wchar_t** argv) {
    SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX|SEM_NOOPENFILEERRORBOX);
    check(argc==4 || argc==8,"Expected plug-in format, DLL, operation and optional MIDI settings.");
    request.editor=!wcscmp(argv[3],L"edit-render");
    const bool render=request.editor || !wcscmp(argv[3],L"render");
    const bool v3=wcscmp(argv[1],L"VST3")==0;
    check((v3 || !wcscmp(argv[1],L"VST2")) && (render || !wcscmp(argv[3],L"inspect")),
          "Invalid plug-in command.");
    check((argc==4 && !request.editor) || (!v3 && render),"Editor and MIDI settings require VST2 rendering.");
    if(argc==8) {
        request.channel=midiValue(argv[4]);
        request.msb=midiValue(argv[5]);
        request.lsb=midiValue(argv[6]);
        request.program=midiValue(argv[7]);
        check(request.channel>=1 && request.channel<=16,"MIDI channel must be between 1 and 16.");
        check((request.msb<0)==(request.lsb<0) && (request.lsb<0)==(request.program<0),
              "Specify bank MSB, bank LSB and program together.");
    }
    request.open(render);
    HRESULT com=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
    HMODULE module=LoadLibraryExW(argv[2],nullptr,LOAD_LIBRARY_SEARCH_DEFAULT_DIRS|LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR);
    check(module,"Could not load this module. Check its architecture and dependency installation.");
    if(v3) processV3(module,render);
    else processV2(module,render);
    if(!render) report.write();
    if(request.samples) fclose(request.samples);
    check(fclose(request.output)==0,"Failed to write plug-in output.");
    FreeLibrary(module);
    if(SUCCEEDED(com)) CoUninitialize();
    if(request.editor || request.program>=0)
        check(request.signal,"Silent render. Check the loaded bank, preset, MIDI channel and main stereo output.");
    return 0;
}
