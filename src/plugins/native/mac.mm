// SPDX-License-Identifier: GPL-3.0-or-later
// AppKit belongs on this process's main thread. No plug-in loads in Electron.
#import <AppKit/AppKit.h>
#import <CoreFoundation/CoreFoundation.h>
#include <cstdlib>
#include <sys/stat.h>
#ifdef check
#undef check
#endif
#include "offline.h"

[[noreturn]] void fail(const char* reason) {
    fprintf(stderr,"CURE8: %s\n",reason);
    fflush(stderr);
    std::_Exit(2);
}
string utf(const char16_t* text,int length) {
    auto value=[[NSString alloc] initWithBytes:text length:length*2 encoding:NSUTF16LittleEndianStringEncoding];
    return value.UTF8String ?: "";
}
template<size_t N> string ansi(const char (&text)[N]) {
    const auto count=strnlen(text,N);
    auto value=[[NSString alloc] initWithBytes:text length:count encoding:NSUTF8StringEncoding];
    if(!value) value=[[NSString alloc] initWithBytes:text length:count encoding:NSISOLatin1StringEncoding];
    return value.UTF8String ?: "";
}

#include "vst3.h"
#include "mac-editor.h"

static void loadVST3(const char* path,bool render) {
    check(path[0]=='/',"Expected an absolute VST3 bundle path.");
    NSURL* url=[NSURL fileURLWithFileSystemRepresentation:path isDirectory:YES relativeToURL:nil];
    check([url.pathExtension.lowercaseString isEqualToString:@"vst3"],"Select a macOS VST3 bundle.");
    CFBundleRef bundle=CFBundleCreate(nullptr,(__bridge CFURLRef)url);
    check(bundle,"Invalid macOS plug-in bundle.");
    NSURL* executable=CFBridgingRelease(CFBundleCopyExecutableURL(bundle));
    NSURL* directory=[url URLByAppendingPathComponent:@"Contents/MacOS" isDirectory:YES];
    struct stat info{};
    check(executable && [executable.URLByDeletingLastPathComponent.path isEqualToString:directory.path] &&
          lstat(executable.fileSystemRepresentation,&info)==0 && S_ISREG(info.st_mode),
          "Cannot locate the VST3 executable in Contents/MacOS.");
    check(CFBundleLoadExecutableAndReturnError(bundle,nullptr),
          "macOS could not load the VST3. Check its architecture, signing and dependencies.");

    using Entry=bool (*)(CFBundleRef);
    using Exit=bool (*)();
    using Factory=Steinberg::IPluginFactory* (*)();
    auto entry=reinterpret_cast<Entry>(CFBundleGetFunctionPointerForName(bundle,CFSTR("bundleEntry")));
    auto leave=reinterpret_cast<Exit>(CFBundleGetFunctionPointerForName(bundle,CFSTR("bundleExit")));
    auto make=reinterpret_cast<Factory>(CFBundleGetFunctionPointerForName(bundle,CFSTR("GetPluginFactory")));
    check(entry && leave && make,"The bundle is missing a required VST3 entry point.");
    check(entry(bundle),"The VST3 declined to initialize on this Mac.");
    v3::MacHandler handler;
    processV3Factory(make(),render,handler);
    check(leave(),"The VST3 failed to finish its session.");
    // Let the OS reclaim the code at exit. AppKit can retain Objective-C classes.
    CFRelease(bundle);
}

int main(int argc,char** argv) {
    @autoreleasepool {
        @try {
            check(argc==4 && !strcmp(argv[1],"VST3"),"Expected VST3, bundle path and operation.");
            request.editor=!strcmp(argv[3],"edit-render");
            const bool render=request.editor || !strcmp(argv[3],"render");
            check(render || !strcmp(argv[3],"inspect"),"Invalid plug-in command.");
            request.open(render);
            [NSApplication sharedApplication];
            [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
            [NSApp finishLaunching];
            loadVST3(argv[2],render);
            if(!render) report.write();
            if(request.samples) fclose(request.samples);
            check(fclose(request.output)==0,"Failed to write plug-in output.");
            if(request.editor) check(request.signal,"Silent render. Check the instrument preset and MIDI input.");
        } @catch (NSException* error) {
            fail(error.reason.UTF8String ?: "The plug-in raised a macOS exception.");
        }
    }
    return 0;
}
