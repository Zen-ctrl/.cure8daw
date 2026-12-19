// SPDX-License-Identifier: GPL-3.0-or-later
// A test-only, self-closing editor. It verifies NSView attachment, host resizing
// and parameter handoff without playing audio or requiring a person at the Mac.
#import <AppKit/AppKit.h>
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include <cstring>
#include <cstdlib>

namespace {
using namespace Steinberg;
struct TestView final: IPlugView {
    Vst::IComponentHandler* handler;
    IPlugFrame* frame=nullptr;
    ViewRect rect{0,0,320,200};
    bool cancel;
    TestView(Vst::IComponentHandler* h,double value):handler(h),cancel(value==0) {}
    uint32 addRef() override { return 1; }
    uint32 release() override { delete this; return 0; }
    tresult queryInterface(const TUID iid,void** out) override {
        *out=nullptr;
        if(memcmp(iid,IPlugView_iid,sizeof(TUID)) && memcmp(iid,FUnknown_iid,sizeof(TUID))) return kNoInterface;
        *out=static_cast<IPlugView*>(this);
        return kResultOk;
    }
    tresult isPlatformTypeSupported(FIDString s) override {
        return strcmp(s,kPlatformTypeNSView) ? kResultFalse : kResultTrue;
    }
    tresult attached(void* p,FIDString s) override {
        NSView* host=(__bridge NSView*)p;
        if(!frame || !handler || !host.window || isPlatformTypeSupported(s)!=kResultTrue) return kResultFalse;
        ViewRect next(0,0,480,252);
        if(frame->resizeView(this,&next)!=kResultOk || rect.right!=480 || NSWidth(host.frame)!=480)
            return kResultFalse;
        handler->beginEdit(42);
        handler->performEdit(42,.625);
        handler->performEdit(42,.75);
        handler->endEdit(42);
        NSString* action=cancel ? @"Cancel" : @"Render";
        dispatch_async(dispatch_get_main_queue(),^{
            for(NSView* view in host.window.contentView.subviews) {
                if([view isKindOfClass:[NSButton class]] && [((NSButton*)view).title isEqualToString:action]) {
                    [(NSButton*)view performClick:nil];
                    return;
                }
            }
            std::abort();
        });
        return kResultOk;
    }
    tresult removed() override { return kResultOk; }
    tresult onWheel(float) override { return kResultFalse; }
    tresult onKeyDown(char16,int16,int16) override { return kResultFalse; }
    tresult onKeyUp(char16,int16,int16) override { return kResultFalse; }
    tresult getSize(ViewRect* dst) override { *dst=rect; return kResultOk; }
    tresult onSize(ViewRect* size) override { rect=*size; return kResultOk; }
    tresult onFocus(TBool) override { return kResultOk; }
    tresult setFrame(IPlugFrame* f) override { frame=f; return kResultOk; }
    tresult canResize() override { return kResultFalse; }
    tresult checkSizeConstraint(ViewRect*) override { return kResultOk; }
};
} // namespace

Steinberg::IPlugView* fixtureEditor(Steinberg::Vst::IComponentHandler* h,double v) {
    return new TestView(h,v);
}
