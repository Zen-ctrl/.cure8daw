// SPDX-License-Identifier: GPL-3.0-or-later
// cure8daw offline host. One native plug-in and one request per process.
// Never load modules during discovery. An explicit inspection does load code.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <objbase.h>
#include "offline.h"
#include "aeffectx.h"

[[noreturn]] void fail(const char* reason) {
    fprintf(stderr,"CURE8: %s\n",reason);
    fflush(stderr);
    ExitProcess(2);
}

string utf(const wchar_t* txt,int n) {
    int size=WideCharToMultiByte(CP_UTF8,0,txt,n,nullptr,0,nullptr,nullptr);
    string out(size,0);
    if(size) WideCharToMultiByte(CP_UTF8,0,txt,n,out.data(),size,nullptr,nullptr);
    return out;
}
string utf(const char16_t* txt,int n) {
    static_assert(sizeof(char16_t)==sizeof(wchar_t));
    return utf(reinterpret_cast<const wchar_t*>(txt),n);
}
template<size_t N> string ansi(const char (&txt)[N]) {
    int count=int(strnlen(txt,N));
    if(!count) return {};
    if(MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,txt,count,nullptr,0))
        return string(txt,count);
    wchar_t wide[N];
    return utf(wide,MultiByteToWideChar(CP_ACP,0,txt,count,wide,int(N)));
}

#include "vst2.h"
#include "vst3.h"

static void processV3(HMODULE module,bool render) {
    using namespace v3;
    using Hook=bool (PLUGIN_API*)();
    using Factory=IPluginFactory* (PLUGIN_API*)();
    auto make=reinterpret_cast<Factory>(GetProcAddress(module,"GetPluginFactory"));
    auto init=reinterpret_cast<Hook>(GetProcAddress(module,"InitDll"));
    auto exitDll=reinterpret_cast<Hook>(GetProcAddress(module,"ExitDll"));
    check(make && (!init || init()),"Invalid VST3 module.");
    Handler handler;
    processV3Factory(make(),render,handler);
    if(exitDll) exitDll();
}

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
