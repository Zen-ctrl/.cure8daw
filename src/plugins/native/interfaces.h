// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once
#include <atomic>
#include <map>
#include "pluginterfaces/base/ibstream.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivsthostapplication.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "pluginterfaces/vst/ivstmessage.h"
#include "pluginterfaces/vst/ivstunits.h"

namespace v3 {
using namespace Steinberg;
using namespace Steinberg::Vst;

inline bool same(const TUID a,const TUID b) {return std::memcmp(a,b,sizeof(TUID))==0;}
template<class Interface> Interface* get(FUnknown* source,const TUID iid) {
    void* p=nullptr;
    if(!source || source->queryInterface(iid,&p)!=kResultOk) return nullptr;
    return static_cast<Interface*>(p);
}

// The host, streams, queues and event buffers are owned by this single processing call.
// Only outgoing message and attribute objects allow the plug-in to own their lifetime.
#define IDENTIFY(IFace) \
    tresult PLUGIN_API queryInterface(const TUID iid,void** out) override { \
        if(!out) return kInvalidArgument; *out=nullptr; \
        if(!same(iid,IFace##_iid) && !same(iid,FUnknown_iid)) return kNoInterface; \
        *out=static_cast<IFace*>(this); addRef(); return kResultOk; \
    }
#define BORROWED(IFace) \
    IDENTIFY(IFace) \
    uint32 PLUGIN_API addRef() override {return 100;} \
    uint32 PLUGIN_API release() override {return 100;}
#define OWNED(IFace) \
    IDENTIFY(IFace) \
    std::atomic<uint32> refs{1}; \
    uint32 PLUGIN_API addRef() override {return ++refs;} \
    uint32 PLUGIN_API release() override {auto n=--refs; if(!n) delete this; return n;}

struct Attributes final: IAttributeList {
    OWNED(IAttributeList)
    struct Value { char kind=0; int64 integer=0; double decimal=0; vector<char> bytes; };
    std::map<string,Value> values;
    tresult PLUGIN_API setInt(AttrID key,int64 value) override {
        values[key]={'i',value,0,{}}; return kResultOk;
    }
    tresult PLUGIN_API getInt(AttrID key,int64& value) override {
        auto& v=values[key]; if(v.kind!='i') return kResultFalse;
        value=v.integer; return kResultOk;
    }
    tresult PLUGIN_API setFloat(AttrID key,double value) override {
        values[key]={'f',0,value,{}}; return kResultOk;
    }
    tresult PLUGIN_API getFloat(AttrID key,double& value) override {
        auto& v=values[key]; if(v.kind!='f') return kResultFalse;
        value=v.decimal; return kResultOk;
    }
    tresult PLUGIN_API setBinary(AttrID key,const void* data,uint32 n) override {
        if(n>(64u<<20) || (n && !data)) return kInvalidArgument;
        auto& v=values[key]; v.kind='b'; v.bytes.resize(n);
        if(n) std::memcpy(v.bytes.data(),data,n);
        return kResultOk;
    }
    tresult PLUGIN_API getBinary(AttrID key,const void*& data,uint32& n) override {
        auto& v=values[key]; if(v.kind!='b') return kResultFalse;
        data=v.bytes.data(); n=uint32(v.bytes.size()); return kResultOk;
    }
    tresult PLUGIN_API setString(AttrID key,const TChar* text) override {
        if(!text) return kInvalidArgument;
        auto r=setBinary(key,text,uint32(2*(std::char_traits<TChar>::length(text)+1)));
        if(r==kResultOk) values[key].kind='s';
        return r;
    }
    tresult PLUGIN_API getString(AttrID key,TChar* text,uint32 n) override {
        auto& v=values[key]; if(v.kind!='s' || n<2 || !text) return kResultFalse;
        auto size=std::min(size_t(n),v.bytes.size());
        std::memcpy(text,v.bytes.data(),size); text[size/2-1]=0; return kResultOk;
    }
};
struct Message final: IMessage {
    OWNED(IMessage)
    string id;
    Attributes* attributes=new Attributes;
    ~Message(){ attributes->release(); }
    FIDString PLUGIN_API getMessageID() override {return id.c_str();}
    void PLUGIN_API setMessageID(FIDString name) override {id=name?name:"";}
    IAttributeList* PLUGIN_API getAttributes() override {return attributes;}
};

struct Application final: IHostApplication {
    BORROWED(IHostApplication)
    tresult PLUGIN_API getName(String128 name) override {
        std::memcpy(name,u"cure8daw",sizeof(u"cure8daw")); return kResultOk;
    }
    tresult PLUGIN_API createInstance(TUID cid,TUID iid,void** obj) override {
        if(!obj) return kInvalidArgument;
        *obj=nullptr;
        if(same(cid,IMessage_iid) && same(iid,IMessage_iid)) *obj=new Message;
        else if(same(cid,IAttributeList_iid) && same(iid,IAttributeList_iid)) *obj=new Attributes;
        return *obj?kResultOk:kNoInterface;
    }
};
struct Handler: IComponentHandler {
    BORROWED(IComponentHandler)
    tresult PLUGIN_API beginEdit(ParamID) override { return kResultOk; }
    tresult PLUGIN_API performEdit(ParamID,ParamValue) override { return kResultOk; }
    tresult PLUGIN_API endEdit(ParamID) override { return kResultOk; }
    tresult PLUGIN_API restartComponent(int32) override { return kNotImplemented; }
    void prepare(IEditController*,struct Changes&,bool) {}
};

struct State final: IBStream {
    BORROWED(IBStream)
    static constexpr int64 limit=64*1024*1024;
    vector<char> bytes;
    int64 pos=0;
    tresult PLUGIN_API read(void* data,int32 n,int32* read) override {
        if(n<0 || !data) return kInvalidArgument;
        auto size=std::clamp<int64>(int64(bytes.size())-pos,0,n);
        if(size>0) std::memcpy(data,bytes.data()+pos,size);
        pos+=size;
        if(read) *read=int32(size);
        return size==n?kResultOk:kResultFalse;
    }
    tresult PLUGIN_API write(void* data,int32 n,int32* written) override {
        if(n<0 || pos+n>limit || !data) return kInvalidArgument;
        if(pos+n>int64(bytes.size())) bytes.resize(pos+n);
        if(n) std::memcpy(bytes.data()+pos,data,n);
        pos+=n;
        if(written) *written=n;
        return kResultOk;
    }
    tresult PLUGIN_API seek(int64 where,int32 mode,int64* result) override {
        if(mode<0 || mode>2 || where>limit || where< -limit) return kInvalidArgument;
        auto next=(mode==2?int64(bytes.size()):mode==1?pos:0)+where;
        if(next<0 || next>limit) return kInvalidArgument;
        pos=next;
        if(result) *result=pos;
        return kResultOk;
    }
    tresult PLUGIN_API tell(int64* p) override {if(!p) return kInvalidArgument; *p=pos; return kResultOk;}
};

struct Events final: IEventList {
    BORROWED(IEventList)
    vector<Event> items;
    int32 PLUGIN_API getEventCount() override {return int32(items.size());}
    tresult PLUGIN_API getEvent(int32 i,Event& e) override {
        if(i<0 || i>=int32(items.size())) return kInvalidArgument;
        e=items[i]; return kResultOk;
    }
    tresult PLUGIN_API addEvent(Event& e) override {
        if(items.size()>=400000) return kResultFalse;
        items.push_back(e);return kResultOk;
    }
};
struct Queue final: IParamValueQueue {
    BORROWED(IParamValueQueue)
    ParamID id;
    ParamValue value;
    ParamID PLUGIN_API getParameterId() override {return id;}
    int32 PLUGIN_API getPointCount() override {return 1;}
    tresult PLUGIN_API getPoint(int32 i,int32& offset,ParamValue& v) override {
        if(i!=0) return kInvalidArgument;
        offset=0; v=value; return kResultOk;
    }
    tresult PLUGIN_API addPoint(int32,ParamValue,int32&) override {return kNotImplemented;}
};
struct Changes final: IParameterChanges {
    BORROWED(IParameterChanges)
    vector<Queue> queues;
    int32 PLUGIN_API getParameterCount() override {return int32(queues.size());}
    IParamValueQueue* PLUGIN_API getParameterData(int32 i) override {
        return (i>=0 && i<int32(queues.size()))?&queues[i]:nullptr;
    }
    IParamValueQueue* PLUGIN_API addParameterData(const ParamID&,int32&) override {return nullptr;}
    void send(ParamID id,double value) {auto& q=queues.emplace_back(); q.id=id; q.value=value;}
};
#undef OWNED
#undef BORROWED
#undef IDENTIFY
}
