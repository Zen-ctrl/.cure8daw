// SPDX-License-Identifier: GPL-3.0-or-later
// Minimal gated test signal or gain processor. The instrument includes a
// self-closing editor. It never sends audio to the preview device.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include "aeffectx.h"
#include <cstring>
static AEffect effect{};
static float gain=.5f, gate=0;
static int n=0, positions[256];
static float values[256];
static audioMasterCallback callback;
static HWND pane=nullptr, view=nullptr;
static bool opened=false, closed=false, valid=true;
static bool monitoring=false, heardNote=false, released=false;
static int steps=0, idle=0;
static int16_t bounds[]={0,0,160,600};

// A patch at 127:0:39 only responds to channel 16. Fail closed if the address
// is partial, out of order, at a nonzero offset, or sent on the wrong channel.
static float eventValue(const VstMidiEvent& event) {
    auto data=reinterpret_cast<const unsigned char*>(event.midiData);
    auto status=data[0];
    if(status==0xbf || status==0xcf) {
        valid &= event.deltaFrames==0;
        if(steps==0) valid &= status==0xbf && data[1]==0 && data[2]==127;
        else if(steps==1) valid &= status==0xbf && data[1]==32 && data[2]==0;
        else if(steps==2) valid &= status==0xcf && data[1]==39 && data[2]==0;
        else valid=false;
        ++steps;
        return 0;
    }
    if(status==0x9f && steps==3 && valid) return data[2]/127.f;
    if(status==0x90 && !steps) return data[2]/127.f;
    if(status==0x99) return .25f;
    if((status&0xf0)==0x80 && steps==3 && status!=0x8f) return 1;
    return 0;
}

static intptr_t VST_CALL_CONV dispatch(AEffect*,int32_t op,int32_t i,intptr_t p,void* ptr,float) {
    switch(op) {
    case effGetEffectName: std::strcpy((char*)ptr,"Cure Test Two"); break;
    case effGetProgramNameIndexed: std::strcpy((char*)ptr,i?"Full":"Half"); break;
    case effGetParamName: std::strcpy((char*)ptr,"Level"); break;
    case effSetProgram: gain=p?1:.5f; break;
    case effEditGetRect:
        *static_cast<int16_t**>(ptr)=bounds;
        break;
    case effEditOpen:
        pane=static_cast<HWND>(ptr);
        opened=true;
        view=CreateWindowExW(0,L"STATIC",L"cure8daw editor self-test",WS_VISIBLE|WS_CHILD,
                             10,10,400,40,pane,nullptr,GetModuleHandleW(nullptr),nullptr);
        valid=IsWindow(pane) && callback(&effect,audioMasterSizeWindow,650,180,nullptr,0);
        return 0; // A few VST2 plug-ins return zero after attaching a view.
    case effEditIdle: {
        HWND root=GetAncestor(pane,GA_ROOT);
        RECT rect{};
        GetClientRect(pane,&rect);
        valid &= IsWindowVisible(view) && rect.right==650 && rect.bottom==180;
        if(++idle==1) {
            // Request a preview whenever an output device is available.
            monitoring=IsWindowEnabled(GetDlgItem(root,101));
            if(monitoring) SendDlgItemMessageW(root,101,BM_CLICK,0,0);
        } else if(idle==5) {
            if(gain==0) SendDlgItemMessageW(root,IDCANCEL,BM_CLICK,0,0);
            else {
                // The new value exists only in this editor instance.
                gain=gain==.125f?0:.75f;
                SendDlgItemMessageW(root,IDOK,BM_CLICK,0,0);
            }
        } else if(idle>25) PostMessageW(root,WM_CLOSE,0,0);
        break;
    }
    case effEditClose:
        closed=IsWindow(pane) && idle>=5 && DestroyWindow(view);
        valid &= !monitoring || (heardNote && released);
        pane=nullptr;
        break;
    case effProcessEvents: {
        auto events=static_cast<VstEvents*>(ptr);
        auto list=reinterpret_cast<VstMidiEvent**>(events->events);
        if(pane) {
            // Assert the preview note and release actually reach the processor
            // before the offline render, without sounding an audible test tone.
            valid &= callback(&effect,audioMasterGetCurrentProcessLevel,0,0,nullptr,0)==2;
            for(int j=0;j<events->numEvents;++j) {
                auto data=reinterpret_cast<const unsigned char*>(list[j]->midiData);
                if((data[0]&0xf0)==0x90 && data[1]==64 && data[2]==88) heardNote=true;
                if((data[0]&0xf0)==0x80 && data[1]==64 && heardNote) released=true;
            }
            break;
        }
        n=events->numEvents;
        if(n>256) n=256;
        for(int j=0;j<n;++j) {
            positions[j]=list[j]->deltaFrames;
            values[j]=eventValue(*list[j]);
        }
        break;
    }
    }
    return 1;
}
extern "C" __declspec(dllexport) AEffect* VST_CALL_CONV VSTPluginMain(audioMasterCallback host) {
    if(host(nullptr,audioMasterVersion,0,0,nullptr,0)<2400) return nullptr;
    callback=host;
    effect.magic=kEffectMagic;
    effect.dispatcher=dispatch;
    effect.flags=effFlagsCanReplacing|(SYNTH?effFlagsIsSynth|effFlagsHasEditor:0);
    effect.numInputs=SYNTH?0:2;
    effect.numOutputs=effect.numPrograms=2;
    effect.numParams=1;
    effect.setParameter=[](AEffect*,int,float v){gain=v;};
    effect.getParameter=[](AEffect*,int){return gain;};
    effect.processReplacing=[](AEffect*,float** in,float** out,int size){
        if(pane || (opened && (!valid || !closed))) return;
        int j=0;
        for(int i=0;i<size;++i) {
            while(j<n && positions[j]==i) gate=values[j++];
            for(int c=0;c<2;++c) out[c][i]=gain*(SYNTH?gate:in[c][i]);
        }
        n=0;
    };
    return &effect;
}
