// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/base/keycodes.h"

// Keep plug-in file browsers, license windows and sheets usable while editing.
@interface C8EditorActions : NSObject <NSWindowDelegate>
@property(nonatomic) BOOL done;
@property(nonatomic) BOOL commit;
@end
@implementation C8EditorActions
- (void)freeze:(id)sender { self.commit=YES; self.done=YES; }
- (void)cancel:(id)sender { self.done=YES; }
- (BOOL)windowShouldClose:(NSWindow*)window { self.done=YES; return NO; }
@end

namespace v3 {
struct MacFrame final: IPlugFrame {
    IPlugView* view;
    NSWindow* window;
    NSScrollView* scroll;
    NSView* container;
    bool resizing=false;
    explicit MacFrame(IPlugView* plugin):view(plugin) {
        window=[[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,480,360)
             styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable
             backing:NSBackingStoreBuffered defer:NO];
        window.releasedWhenClosed=NO;
        window.title=@"CURE8 — VST3";
        scroll=[[NSScrollView alloc] initWithFrame:NSMakeRect(0,48,480,312)];
        scroll.hasVerticalScroller=YES;
        scroll.hasHorizontalScroller=YES;
        scroll.autohidesScrollers=YES;
        scroll.autoresizingMask=NSViewWidthSizable | NSViewHeightSizable;
        container=[[NSView alloc] initWithFrame:NSMakeRect(0,0,480,312)];
        scroll.documentView=container;
        [window.contentView addSubview:scroll];
    }
    tresult PLUGIN_API queryInterface(const TUID iid,void** out) override {
        if(!out) return kInvalidArgument;
        *out=nullptr;
        if(!same(iid,IPlugFrame_iid) && !same(iid,FUnknown_iid)) return kNoInterface;
        *out=static_cast<IPlugFrame*>(this);
        addRef();
        return kResultOk;
    }
    uint32 PLUGIN_API addRef() override {return 100;}
    uint32 PLUGIN_API release() override {return 100;}
    bool fit(const ViewRect& rect) {
        const auto w=int64(rect.right)-rect.left, h=int64(rect.bottom)-rect.top;
        if(w<1 || h<1 || w>16384 || h>16384) return false;
        const auto screen=(window.screen ?: [NSScreen mainScreen]).visibleFrame;
        // Keep the action strip reachable even for oversized instrument libraries.
        const CGFloat width=std::max<CGFloat>(320,std::min<CGFloat>(w,NSWidth(screen)-40));
        const CGFloat height=std::max<CGFloat>(48,std::min<CGFloat>(h,NSHeight(screen)-120));
        [window setContentSize:NSMakeSize(width,height+48)];
        [container setFrameSize:NSMakeSize(w,h)];
        [scroll.contentView scrollToPoint:NSMakePoint(0,std::max<CGFloat>(0,h-height))];
        [scroll reflectScrolledClipView:scroll.contentView];
        if(window.visible) [window center];
        return true;
    }
    tresult PLUGIN_API resizeView(IPlugView* sender,ViewRect* rect) override {
        if(sender!=view || !rect || ![NSThread isMainThread]) return kInvalidArgument;
        if(resizing) return kResultFalse;
        if(!fit(*rect)) return kInvalidArgument;
        resizing=true;
        auto result=view->onSize(rect);
        resizing=false;
        return result;
    }
    void button(C8EditorActions* actions, NSString* name, SEL action, CGFloat offset) {
        NSButton* b=[NSButton buttonWithTitle:name target:actions action:action];
        b.frame=NSMakeRect(NSWidth(window.contentView.bounds)-offset,8,112,32);
        b.autoresizingMask=NSViewMinXMargin | NSViewMaxYMargin;
        [window.contentView addSubview:b];
    }
    bool key(NSEvent* e) {
        if(e.type!=NSEventTypeKeyDown && e.type!=NSEventTypeKeyUp) return false;
        if(e.window!=window || !e.charactersIgnoringModifiers.length) return false;
        const auto flags=e.modifierFlags;
        const int16 mods=((flags & NSEventModifierFlagShift) ? kShiftKey : 0) |
            ((flags & NSEventModifierFlagOption) ? kAlternateKey : 0) |
            ((flags & NSEventModifierFlagCommand) ? kCommandKey : 0) |
            ((flags & NSEventModifierFlagControl) ? kControlKey : 0);
        char16 c=[e.charactersIgnoringModifiers characterAtIndex:0];
        int16 k=0;
        switch (c) {
            case NSLeftArrowFunctionKey: k=KEY_LEFT; break;
            case NSRightArrowFunctionKey: k=KEY_RIGHT; break;
            case NSUpArrowFunctionKey: k=KEY_UP; break;
            case NSDownArrowFunctionKey: k=KEY_DOWN; break;
            case NSDeleteFunctionKey: k=KEY_DELETE; break;
            case 127: k=KEY_BACK; break;
            case 27: k=KEY_ESCAPE; break;
            case 13: k=KEY_RETURN; break;
            case 9: k=KEY_TAB; break;
            case 32: k=KEY_SPACE; break;
        }
        const bool down=e.type==NSEventTypeKeyDown;
        return (down ? view->onKeyDown(c,k,mods) : view->onKeyUp(c,k,mods))==kResultTrue;
    }
    bool run() {
        C8EditorActions* actions=[C8EditorActions new];
        window.delegate=actions;
        button(actions,@"Cancel",@selector(cancel:),236);
        button(actions,@"Render",@selector(freeze:),122);
        ViewRect rect;
        if(view->getSize(&rect)!=kResultOk || !fit(rect)) fit(ViewRect(0,0,800,600));
        view->setFrame(this);
        check(view->attached((__bridge void*)container,kPlatformTypeNSView)==kResultOk,
              "Cannot attach the VST3 editor. Try rendering with the generic controls.");
        if(view->getSize(&rect)==kResultOk) fit(rect);
        [window center];
        [window makeKeyAndOrderFront:nil];
        if(@available(macOS 14.0,*)) [NSApp activate];
        else [NSApp activateIgnoringOtherApps:YES];
        view->onFocus(true);
        while(!actions.done) {
            @autoreleasepool {
                NSEvent* e=[NSApp nextEventMatchingMask:NSEventMaskAny
                    untilDate:[NSDate dateWithTimeIntervalSinceNow:0.05]
                    inMode:NSDefaultRunLoopMode dequeue:YES];
                if(e && !key(e)) [NSApp sendEvent:e];
                [NSApp updateWindows];
            }
        }
        view->onFocus(false);
        view->removed();
        view->setFrame(nullptr);
        window.delegate=nil;
        [window close];
        return actions.commit;
    }
};

// The controller and processor can be separate objects. Keep the last gesture per
// parameter and replace any earlier generic setting in the first audio block.
struct MacHandler final: Handler {
    Changes* pending=nullptr;
    std::map<ParamID,size_t> slots;
    tresult PLUGIN_API performEdit(ParamID id,ParamValue value) override {
        if(!pending) return kResultOk;
        if(!std::isfinite(value) || value<0 || value>1) return kInvalidArgument;
        auto it=slots.find(id);
        if(it!=slots.end()) pending->queues[it->second].value=value;
        else {
            if(slots.size()>=8192) return kResultFalse;
            slots[id]=pending->queues.size();
            pending->send(id,value);
        }
        return kResultOk;
    }
    void prepare(IEditController* ctrl,Changes& changes,bool render) {
        auto* view=ctrl ? ctrl->createView(ViewType::kEditor) : nullptr;
        report.editor=view && view->isPlatformTypeSupported(kPlatformTypeNSView)==kResultTrue;
        if(render) {
            check(report.editor,"This VST3 does not provide a Mac editor.");
            for(size_t i=0;i<changes.queues.size();++i) slots[changes.queues[i].id]=i;
            pending=&changes;
            const bool commit=MacFrame(view).run();
            pending=nullptr;
            check(commit,"VST3 editor canceled. No render was kept.");
        }
        if(view) view->release();
    }
};
} // namespace v3
