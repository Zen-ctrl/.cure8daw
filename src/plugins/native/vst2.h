// SPDX-License-Identifier: GPL-3.0-or-later
// Uses LMMS's VeSTige declarations in aeffectx.h, unmodified.
#pragma once
static VstTimeInfo clockV2{};

// Bank and program select are channel messages, independent of effSetProgram.
// Pack changes and any first-frame note-ons in one ordered VstEvents batch.
struct MidiPacket {
    vector<VstMidiEvent> events;
    vector<void*> storage;
    void add(int status,int key,int value=0,int offset=0) {
        auto& e=events.emplace_back();
        e.type=kVstMidiType;
        e.byteSize=sizeof(VstMidiEvent);
        e.deltaFrames=offset;
        e.midiData[0]=char(status | (request.channel-1));
        e.midiData[1]=char(key);
        e.midiData[2]=char(value);
    }
    void selectProgram() {
        if(request.program<0) return;
        add(0xb0,0,request.msb);
        add(0xb0,32,request.lsb);
        add(0xc0,request.program);
    }
    void send(AEffect* fx) {
        int count=int(events.size());
        if(!count) return;
        storage.assign(2+std::max(count,2),nullptr);
        memcpy(storage.data(),&count,sizeof(int));
        for(int i=0;i<count;++i) storage[2+i]=&events[i];
        fx->dispatcher(fx,effProcessEvents,0,0,storage.data(),0);
    }
};

static void audioBlock(AEffect* fx,Audio& in,Audio& out,int n) {
    check(fx->numOutputs==out.count && fx->numInputs==in.count,
          "Audio outputs changed. Reopen the plug-in and render again.");
    if(fx->processReplacing && ((fx->flags&effFlagsCanReplacing) || !fx->process))
        fx->processReplacing(fx,in.pointers.data(),out.pointers.data(),n);
    else if(fx->process) fx->process(fx,in.pointers.data(),out.pointers.data(),n);
    else fail("Plug-in does not support single-precision audio.");
}

#include "editor.h"

static intptr_t VST_CALL_CONV master(AEffect*,int32_t op,int32_t index,intptr_t value,void* ptr,float) {
    switch(op) {
    case audioMasterVersion: return 2400;
    case audioMasterWantMidi: case audioMasterWillReplaceOrAccumulate: return 1;
    case audioMasterPinConnected: return index>1;
    case audioMasterGetSampleRate: return request.rate;
    case audioMasterGetBlockSize: return block;
    case audioMasterGetTime: return reinterpret_cast<intptr_t>(&clockV2);
    case audioMasterTempoAt: return intptr_t(request.bpm*10000);
    case audioMasterGetCurrentProcessLevel: return editorOpen ? (previewing?2:1) : (request.frames?4:1);
    case audioMasterSizeWindow: return resizeEditor(index,value);
    case audioMasterGetLanguage: return kVstLangEnglish;
    case audioMasterGetVendorVersion: return 100;
    case audioMasterGetVendorString: case audioMasterGetProductString:
        if(ptr) { strcpy(static_cast<char*>(ptr),"cure8daw"); return 1; }
        break;
    case audioMasterCanDo:
        if(ptr && request.editor && !strcmp(static_cast<char*>(ptr),"sizeWindow")) return 1;
        if(ptr) for(auto name:{"sendVstEvents","sendVstMidiEvent","sendVstTimeInfo"}) {
            if(!strcmp(static_cast<char*>(ptr),name)) return 1;
        }
    }
    return 0;
}

static void processV2(HMODULE module,bool render) {
    using Entry=AEffect* (VST_CALL_CONV*)(audioMasterCallback);
    auto entry=reinterpret_cast<Entry>(GetProcAddress(module,"VSTPluginMain"));
    if(!entry) entry=reinterpret_cast<Entry>(GetProcAddress(module,"main"));
    check(entry,"This DLL has no VST2 entry point.");
    clockV2.sampleRate=request.rate;
    clockV2.tempo=request.bpm;
    clockV2.timeSigNumerator=clockV2.timeSigDenominator=4;
    clockV2.flags=kVstTempoValid|kVstPpqPosValid|kVstBarsValid|kVstTimeSigValid;
    AEffect* fx=entry(master);
    check(fx && fx->magic==kEffectMagic && fx->dispatcher,"Invalid VST2 effect.");
    auto call=[fx](int op,int index=0,intptr_t value=0,void* data=nullptr,float f=0) {
        return fx->dispatcher(fx,op,index,value,data,f);
    };
    call(effOpen);
    call(effSetSampleRate,0,0,nullptr,float(request.rate));
    call(effSetBlockSize,0,block);
    if(!render) {
        char name[512]{};
        call(effGetEffectName,0,0,name);
        report.name=ansi(name);
        report.instrument=(fx->flags & effFlagsIsSynth) || !fx->numInputs;
        report.editor=fx->flags & effFlagsHasEditor;
        for(int i=0;i<std::min(fx->numParams,8192) && fx->getParameter;++i) {
            char label[512]{},unit[512]{};
            call(effGetParamName,i,0,label);
            call(effGetParamLabel,i,0,unit);
            report.param(i,ansi(label),fx->getParameter(fx,i),ansi(unit));
        }
        for(int i=0;i<std::min(fx->numPrograms,1024);++i) {
            char text[512]{};
            call(effGetProgramNameIndexed,i,0,text);
            if(!*text && i==call(effGetProgram)) call(effGetProgramName,0,0,text);
            report.preset(ansi(text));
        }
    } else {
        if(request.preset>=0) {
            check(request.preset<fx->numPrograms,"Unavailable VST2 program.");
            call(effSetProgram,0,request.preset);
        }
        for(const auto& p:request.changes) {
            check(fx->setParameter && fx->numParams>0 && p.id<uint32_t(fx->numParams),"Unknown VST2 parameter.");
            fx->setParameter(fx,p.id,p.value);
        }
        if(request.editor) {
            check(fx->flags & effFlagsHasEditor,"This VST2 does not provide an editor.");
            Editor editor(fx);
            if(!editor.open()) {
                call(effClose);
                fail("Plug-in render canceled.");
            }
        }
        Audio in,out;
        in.allocate(fx->numInputs);
        out.allocate(fx->numOutputs);
        call(effMainsChanged,0,1);
        call(71); // effStartProcess
        auto delay=[&] {
            int latency=0;
            memcpy(&latency,fx->empty3,sizeof(int));
            return latency;
        };
        clockV2.flags|=kVstTransportPlaying;
        MidiPacket midi;
        stream(in,out,in.count,out.count,delay,[&](int frame,int n,int begin,int end) {
            clockV2.samplePos=frame;
            clockV2.ppqPos=frame*request.bpm/(60*request.rate);
            clockV2.barStartPos=4*floor(clockV2.ppqPos/4);
            midi.events.clear();
            if(!frame) midi.selectProgram();
            for(int i=begin;i<end;++i) {
                const auto& note=request.events[i];
                auto velocity=note.velocity?std::max(1,int(roundf(127*note.velocity))):0;
                midi.add(note.velocity?0x90:0x80,note.pitch,velocity,note.frame-frame);
            }
            midi.send(fx);
            audioBlock(fx,in,out,n);
        });
        call(72); // effStopProcess
        call(effMainsChanged,0,0);
    }
    call(effClose);
}
