// SPDX-License-Identifier: GPL-3.0-or-later
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include <cstring>
#ifdef __APPLE__
#include <CoreFoundation/CoreFoundation.h>
static bool entered=false;
extern "C" SMTG_EXPORT_SYMBOL bool bundleEntry(CFBundleRef bundle) {
    if(entered || !bundle) return false;
    entered=true;
    return true;
}
extern "C" SMTG_EXPORT_SYMBOL bool bundleExit() {
    if(!entered) return false;
    entered=false;
    return true;
}
Steinberg::IPlugView* fixtureEditor(Steinberg::Vst::IComponentHandler*,double);
#endif
using namespace Steinberg;
using namespace Steinberg::Vst;
#define REFCOUNT \
    uint32 PLUGIN_API addRef() override {return 1;} \
    uint32 PLUGIN_API release() override {return 1;}
constexpr TUID cid=INLINE_UID(0x43757265,0x54657374,0x506c7567,0x696e3033);
struct Processor: IComponent, IAudioProcessor, IEditController {
    double gain=.5, gate=0;
    REFCOUNT
    tresult PLUGIN_API queryInterface(const TUID iid,void** out) override {
        *out=nullptr;
        if(!memcmp(iid,IComponent_iid,16) || !memcmp(iid,FUnknown_iid,16)) *out=static_cast<IComponent*>(this);
        if(!memcmp(iid,IAudioProcessor_iid,16)) *out=static_cast<IAudioProcessor*>(this);
        if(!memcmp(iid,IEditController_iid,16)) *out=static_cast<IEditController*>(this);
        return *out?kResultOk:kNoInterface;
    }
    tresult PLUGIN_API initialize(FUnknown*) override {return kResultOk;}
    tresult PLUGIN_API terminate() override {return kResultOk;}
    tresult PLUGIN_API getControllerClassId(TUID) override {return kResultFalse;}
    tresult PLUGIN_API setIoMode(IoMode) override {return kResultOk;}
    int32 PLUGIN_API getBusCount(MediaType type, BusDirection d) override {
        if(type==kEvent) return SYNTH && d==kInput;
        return !SYNTH || d==kOutput;
    }
    tresult PLUGIN_API getBusInfo(MediaType type,BusDirection d,int32,BusInfo& b) override {
        b.channelCount=2; b.mediaType=type; b.direction=d; return kResultOk;
    }
    tresult PLUGIN_API activateBus(MediaType,BusDirection,int32,TBool) override {return kResultOk;}
    tresult PLUGIN_API getRoutingInfo(RoutingInfo&,RoutingInfo&) override {return kNotImplemented;}
    tresult PLUGIN_API setActive(TBool) override {return kResultOk;}
    tresult PLUGIN_API setState(IBStream*) override {return kNotImplemented;}
    tresult PLUGIN_API getState(IBStream*) override {return kNotImplemented;}
    tresult PLUGIN_API setComponentState(IBStream*) override {return kNotImplemented;}
    int32 PLUGIN_API getParameterCount() override {return 2;}
    tresult PLUGIN_API getParameterInfo(int32 i,ParameterInfo& info) override {
        info.id=i?43:42;
        info.flags=i?ParameterInfo::kIsProgramChange:ParameterInfo::kCanAutomate;
        info.stepCount=i?1:0;
        std::memcpy(info.title,u"Lével",sizeof(u"Lével"));
        return kResultOk;
    }
    tresult PLUGIN_API getParamStringByValue(ParamID,ParamValue v,TChar* dst) override {
        std::memcpy(dst,v?u"Full":u"Half",sizeof(u"Half")); return kResultOk;
    }
    tresult PLUGIN_API getParamValueByString(ParamID,TChar*,ParamValue&) override {return kNotImplemented;}
    ParamValue PLUGIN_API normalizedParamToPlain(ParamID,ParamValue v) override {return v;}
    ParamValue PLUGIN_API plainParamToNormalized(ParamID,ParamValue v) override {return v;}
    ParamValue PLUGIN_API getParamNormalized(ParamID) override {return gain;}
    IComponentHandler* handler=nullptr;
    double level=.5;
    tresult PLUGIN_API setParamNormalized(ParamID id,ParamValue v) override {
        if(id==42) level=v;
        return kResultOk;
    }
    tresult PLUGIN_API setComponentHandler(IComponentHandler* h) override {handler=h; return kResultOk;}
    IPlugView* PLUGIN_API createView(FIDString name) override {
#if defined(__APPLE__) && SYNTH
        if(!strcmp(name,ViewType::kEditor)) return fixtureEditor(handler,level);
#endif
        return nullptr;
    }
    tresult PLUGIN_API setBusArrangements(SpeakerArrangement*,int32,SpeakerArrangement*,int32) override {return kResultOk;}
    tresult PLUGIN_API getBusArrangement(BusDirection,int32,SpeakerArrangement&) override {return kNotImplemented;}
    tresult PLUGIN_API canProcessSampleSize(int32 s) override {return s==kSample32?kResultOk:kResultFalse;}
    uint32 PLUGIN_API getLatencySamples() override {return 0;}
    uint32 PLUGIN_API getTailSamples() override {return 0;}
    tresult PLUGIN_API setupProcessing(ProcessSetup&) override {return kResultOk;}
    tresult PLUGIN_API setProcessing(TBool) override {return kResultOk;}
    tresult PLUGIN_API process(ProcessData& data) override {
        auto params=data.inputParameterChanges;
        if(!data.processContext || !params) return kResultFalse;
        for(int i=0;i<params->getParameterCount();++i) {
            auto q=params->getParameterData(i);
            int32 offset;
            double value;
            q->getPoint(0,offset,value);
            gain=q->getParameterId()==42?value:(value?1:.5);
        }
        auto events=data.inputEvents;
        int j=0;
        for(int i=0;i<data.numSamples;++i) {
            Event e{};
            while(events && j<events->getEventCount() &&
                events->getEvent(j,e)==kResultOk && e.sampleOffset==i) {
                gate=e.type==Event::kNoteOnEvent?e.noteOn.velocity:0;
                ++j;
            }
            for(int c=0;c<2;++c)
                data.outputs[0].channelBuffers32[c][i]=float(gain*(SYNTH?gate:data.inputs[0].channelBuffers32[c][i]));
        }
        return kResultOk;
    }
} processor;
struct Factory: IPluginFactory {
    REFCOUNT
    tresult PLUGIN_API queryInterface(const TUID,void** obj) override {*obj=nullptr;return kNoInterface;}
    int32 PLUGIN_API countClasses() override {return 1;}
    tresult PLUGIN_API getFactoryInfo(PFactoryInfo*) override {return kNotImplemented;}
    tresult PLUGIN_API getClassInfo(int32,PClassInfo* info) override {
        *info=PClassInfo(cid,1,kVstAudioEffectClass,"Cure Test Three");
        return kResultOk;
    }
    tresult PLUGIN_API createInstance(FIDString classID,FIDString iid,void** obj) override {
        if(memcmp(classID,cid,16)) return kInvalidArgument;
        return processor.queryInterface(iid,obj);
    }
} factory;
extern "C" SMTG_EXPORT_SYMBOL IPluginFactory* PLUGIN_API GetPluginFactory() {
#ifdef __APPLE__
    if(!entered) return nullptr;
#endif
    return &factory;
}
