// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once
#include "interfaces.h"

namespace v3 {
template<size_t N> string text(const TChar (&name)[N]) {
    size_t n=0;
    while(n<N && name[n]) ++n;
    static_assert(sizeof(TChar)==sizeof(wchar_t));
    return utf(reinterpret_cast<const wchar_t*>(name),int(n));
}

struct Buses {
    Audio audio;
    vector<AudioBusBuffers> buses;
    void setup(IComponent* component,BusDirection direction) {
        int count=component->getBusCount(kAudio,direction);
        check(count>=0 && count<=64,"Unsupported number of buses.");
        buses.resize(count);
        int total=0;
        for(int i=0;i<count;++i) {
            BusInfo info{};
            check(component->getBusInfo(kAudio,direction,i,info)==kResultOk &&
                  info.channelCount>=0 && info.channelCount<=maxChannels,
                  "Unsupported VST3 audio bus.");
            buses[i].numChannels=info.channelCount;
            total+=info.channelCount;
            component->activateBus(kAudio,direction,i,i==0);
        }
        audio.allocate(total);
        int offset=0;
        for(auto& bus:buses) {
            bus.channelBuffers32=total?audio.pointers.data()+offset:nullptr;
            offset+=bus.numChannels;
        }
    }
    int channels() const { return buses.empty()?0:buses.front().numChannels; }
};
void automate(IEditController* ctrl,Changes& changes,bool render) {
    if(!ctrl) {
        check(request.preset<0 && request.changes.empty(),"This component exposes no VST3 parameters.");
        return;
    }
    bool hasPreset=false;
    int count=std::min(ctrl->getParameterCount(),8192);
    std::map<ParamID,bool> adjustable;
    for(int i=0;i<count;++i) {
        ParameterInfo p{};
        if(ctrl->getParameterInfo(i,p)!=kResultOk) continue;
        if((p.flags&ParameterInfo::kIsProgramChange) && p.stepCount>0 && !hasPreset) {
            hasPreset=true;
            if(!render) {
                for(int k=0;k<=std::min(1023,p.stepCount);++k) {
                    String128 label{};
                    ctrl->getParamStringByValue(p.id,double(k)/p.stepCount,label);
                    report.preset(text(label));
                }
            } else if(request.preset>=0) {
                check(request.preset<=p.stepCount,"Unavailable VST3 program.");
                const auto v=double(request.preset)/p.stepCount;
                ctrl->setParamNormalized(p.id,v);
                changes.send(p.id,v);
            }
            continue;
        }
        if(p.flags&(ParameterInfo::kIsReadOnly|ParameterInfo::kIsHidden|ParameterInfo::kIsProgramChange)) continue;
        adjustable[p.id]=true;
        if(!render) report.param(p.id,text(p.title),float(ctrl->getParamNormalized(p.id)),text(p.units));
    }
    check(hasPreset || request.preset<0,"The VST3 has no factory program selector.");
    for(auto& p:request.changes) {
        check(adjustable[p.id],"Unknown or read-only VST3 control.");
        ctrl->setParamNormalized(p.id,p.value);
        changes.send(p.id,p.value);
    }
}

void freeze(IComponent* component, IAudioProcessor* processor, Changes& changes) {
    check(processor->canProcessSampleSize(kSample32)==kResultOk,"Single-precision processing required.");
    ProcessSetup setup{kOffline,kSample32,block,double(request.rate)};
    if(processor->setupProcessing(setup)!=kResultOk) {
        setup.processMode=kRealtime;
        check(processor->setupProcessing(setup)==kResultOk,"Unsupported processing setup.");
    }
    Buses input,output;
    input.setup(component,kInput);
    output.setup(component,kOutput);
    const bool hasEvents=component->getBusCount(kEvent,kInput)>0;
    if(hasEvents) component->activateBus(kEvent,kInput,0,true);
    check(component->setActive(true)==kResultOk,"The plug-in could not be activated.");
    processor->setProcessing(true);
    ProcessContext ctx{};
    ctx.state=ProcessContext::kPlaying|ProcessContext::kTempoValid|ProcessContext::kTimeSigValid|
        ProcessContext::kProjectTimeMusicValid|ProcessContext::kBarPositionValid|ProcessContext::kContTimeValid;
    ctx.sampleRate=request.rate;
    ctx.tempo=request.bpm;
    ctx.timeSigNumerator=ctx.timeSigDenominator=4;
    Events events;
    ProcessData data;
    data.processContext=&ctx;
    data.processMode=setup.processMode;
    data.symbolicSampleSize=kSample32;
    data.numInputs=int(input.buses.size());
    data.numOutputs=int(output.buses.size());
    data.inputs=input.buses.data();
    data.outputs=output.buses.data();
    data.inputParameterChanges=&changes;
    if(hasEvents) data.inputEvents=&events;
    stream(input.audio,output.audio,input.channels(),output.channels(),[&]{return int(processor->getLatencySamples());},
        [&](int frame,int n,int first,int last){
        data.numSamples=n;
        ctx.projectTimeSamples=ctx.continousTimeSamples=frame;
        ctx.projectTimeMusic=frame*request.bpm/(60*request.rate);
        ctx.barPositionMusic=4*floor(ctx.projectTimeMusic/4);
        for(auto& bus:output.buses) bus.silenceFlags=0;
        events.items.clear();
        for(int i=first;i<last;++i) {
            const auto& note=request.events[i];
            Event event{};
            event.sampleOffset=note.frame-frame;
            event.ppqPosition=note.frame*request.bpm/(60*request.rate);
            if(note.velocity) {
                event.type=Event::kNoteOnEvent;
                event.noteOn={0,int16(note.pitch),0,note.velocity,0,note.number};
            } else {
                event.type=Event::kNoteOffEvent;
                event.noteOff={0,int16(note.pitch),0,note.number,0};
            }
            events.items.push_back(event);
        }
        check(processor->process(data)==kResultOk,"The VST3 processor returned an error.");
        changes.queues.clear();
    });
    processor->setProcessing(false);
    component->setActive(false);
}
} // namespace v3

static void processV3(HMODULE module,bool render) {
    using namespace v3;
    using Hook=bool (PLUGIN_API*)();
    using Factory=IPluginFactory* (PLUGIN_API*)();
    auto make=reinterpret_cast<Factory>(GetProcAddress(module,"GetPluginFactory"));
    auto init=reinterpret_cast<Hook>(GetProcAddress(module,"InitDll"));
    auto exitDll=reinterpret_cast<Hook>(GetProcAddress(module,"ExitDll"));
    check(make && (!init || init()),"Invalid VST3 module.");
    IPluginFactory* factory=make();
    check(factory,"No VST3 factory.");
    Application app;
    Handler handler;
    auto factory3=get<IPluginFactory3>(factory,IPluginFactory3_iid);
    if(factory3) factory3->setHostContext(&app);
    IComponent* component=nullptr;
    bool isInstrument=false;
    for(int i=0;i<std::min(4096,factory->countClasses());++i) {
        PClassInfo info{};
        if(factory->getClassInfo(i,&info)!=kResultOk || ansi(info.category)!=kVstAudioEffectClass) continue;
        void* handle=nullptr;
        if(factory->createInstance(info.cid,IComponent_iid,&handle)!=kResultOk || !handle) continue;
        component=static_cast<IComponent*>(handle);
        report.name=ansi(info.name);
        if(auto f2=get<IPluginFactory2>(factory,IPluginFactory2_iid)) {
            PClassInfo2 detail{};
            if(f2->getClassInfo2(i,&detail)==kResultOk)
                isInstrument=ansi(detail.subCategories).find("Instrument")!=string::npos;
            f2->release();
        }
        break;
    }
    check(component,"The VST3 has no available audio component.");
    component->setIoMode(kOfflineProcessing);
    check(component->initialize(&app)==kResultOk,"The VST3 failed initialization.");
    auto processor=get<IAudioProcessor>(component,IAudioProcessor_iid);
    check(processor,"This VST3 has no audio processor.");
    auto ctrl=get<IEditController>(component,IEditController_iid);
    const bool separate=!ctrl;
    TUID controllerID{};
    if(separate && component->getControllerClassId(controllerID)==kResultOk) {
        void* p=nullptr;
        if(factory->createInstance(controllerID,IEditController_iid,&p)==kResultOk && p) {
            ctrl=static_cast<IEditController*>(p);
            if(ctrl->initialize(&app)!=kResultOk) {ctrl->release(); ctrl=nullptr;}
        }
    }
    if(ctrl) ctrl->setComponentHandler(&handler);
    IConnectionPoint *a=nullptr,*b=nullptr;
    State state;
    if(ctrl && separate) {
        a=get<IConnectionPoint>(component,IConnectionPoint_iid);
        b=get<IConnectionPoint>(ctrl,IConnectionPoint_iid);
        if(a && b) {a->connect(b); b->connect(a);}
        if(component->getState(&state)==kResultOk) {
            state.pos=0;
            ctrl->setComponentState(&state);
        }
    }
    report.instrument=isInstrument || !component->getBusCount(kAudio,kInput);
    Changes changes;
    automate(ctrl,changes,render);
    if(render) freeze(component,processor,changes);
    if(a && b) {a->disconnect(b); b->disconnect(a);}
    if(a) a->release();
    if(b) b->release();
    if(ctrl) {
        ctrl->setComponentHandler(nullptr);
        if(separate) ctrl->terminate();
        ctrl->release();
    }
    processor->release();
    component->terminate();
    component->release();
    if(factory3) factory3->release();
    factory->release();
    if(exitDll) exitDll();
}
