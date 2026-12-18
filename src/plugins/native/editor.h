// SPDX-License-Identifier: GPL-3.0-or-later
// One VST2 editor, on the helper's STA thread, for the lifetime of one freeze.
#pragma once
#include <mmsystem.h>

static HWND editorOpen=nullptr;
static bool previewing=false;
static constexpr UINT fitMessage=WM_APP+1;
static bool resizeEditor(int width,intptr_t height) {
    if(!editorOpen || width<1 || width>8192 || height<1 || height>8192) return false;
    return PostMessageW(editorOpen,fitMessage,width,height);
}

// The editor and plug-in always run on the same thread. Drain the short output
// queue from the message loop so opening the vendor's modal file dialog cannot
// race calls to its processor. Monitoring never writes to the render buffers.
struct Monitor {
    HWAVEOUT device=nullptr;
    struct Buffer { WAVEHDR header{}; int16_t samples[block*2]{}; } queue[6];
    Audio in,out;
    MidiPacket midi;
    int pitch=request.events.empty()?60:request.events.front().pitch;
    int remaining=0;
    bool audition=false;
    AEffect* fx;

    explicit Monitor(AEffect* effect): fx(effect) {}
    void start() {
        WAVEFORMATEX format{WAVE_FORMAT_PCM,2,DWORD(request.rate),DWORD(4*request.rate),4,16,0};
        if(waveOutOpen(&device,WAVE_MAPPER,&format,0,0,CALLBACK_NULL)!=MMSYSERR_NOERROR) {
            device=nullptr;
            return;
        }
        for(auto& b:queue) {
            auto& h=b.header;
            h.lpData=reinterpret_cast<char*>(b.samples);
            h.dwBufferLength=sizeof(b.samples);
            if(waveOutPrepareHeader(device,&h,sizeof(h))!=MMSYSERR_NOERROR) {
                closeDevice();
                return;
            }
        }
        fx->dispatcher(fx,effMainsChanged,0,1,nullptr,0);
        fx->dispatcher(fx,71,0,0,nullptr,0);
    }
    void closeDevice() {
        waveOutReset(device);
        for(auto& b:queue) if(b.header.dwFlags&WHDR_PREPARED)
            waveOutUnprepareHeader(device,&b.header,sizeof(b.header));
        waveOutClose(device);
        device=nullptr;
    }
    void process() {
        if(in.count!=fx->numInputs) in.allocate(fx->numInputs);
        if(out.count!=fx->numOutputs) out.allocate(fx->numOutputs);
        check(out.count>0,"The plug-in needs an audio output.");
        in.clear();
        out.clear();
        previewing=true;
        midi.send(fx);
        audioBlock(fx,in,out,block);
        previewing=false;
        midi.events.clear();
        clockV2.samplePos+=block;
    }
    void pump() {
        if(!device) return;
        for(auto& b:queue) {
            if(b.header.dwFlags&WHDR_INQUEUE) continue;
            if(audition) {
                if(remaining) midi.add(0x80,pitch);
                midi.selectProgram();
                midi.add(0x90,pitch,88);
                remaining=request.rate*3/4;
                audition=false;
            }
            if(remaining>0 && (remaining-=block)<=0) {
                midi.add(0x80,pitch);
                remaining=0;
            }
            process();
            for(int i=0;i<block;++i) for(int c=0;c<2;++c) {
                float v=clean(out[out.count==1?0:c][i]);
                b.samples[2*i+c]=int16_t(std::clamp(v,-1.f,1.f)*8192);
            }
            if(waveOutWrite(device,&b.header,sizeof(b.header))!=MMSYSERR_NOERROR) {
                stop(false);
                return;
            }
        }
    }
    void stop(bool render) {
        if(!device) return;
        closeDevice();
        // Release audition notes and drain effect tails before resetting the
        // transport. No session MIDI or audio input has been consumed so far.
        if(remaining) midi.add(0x80,pitch);
        midi.add(0xb0,123); // all notes off
        midi.add(0xb0,120); // all sound off
        int quiet=0;
        for(int i=0;render && i<request.rate*4 && quiet<8;i+=block) {
            process();
            bool silent=std::all_of(out.data.begin(),out.data.end(),[](float v){return std::abs(v)<1e-6f;});
            quiet=silent?quiet+1:0;
        }
        fx->dispatcher(fx,72,0,0,nullptr,0);
        fx->dispatcher(fx,effMainsChanged,0,0,nullptr,0);
        clockV2.samplePos=0;
    }
};

struct Editor {
    // The host uses ordinary window controls outside the vendor's own HWND.
    static constexpr int listen=101, toolbar=44;
    static constexpr DWORD style=WS_OVERLAPPED|WS_CAPTION|WS_SYSMENU|WS_MINIMIZEBOX|WS_CLIPCHILDREN;
    AEffect* fx;
    Monitor monitor;
    HWND window=nullptr, viewport=nullptr, pane=nullptr, status=nullptr, test=nullptr;
    int decision=0;
    explicit Editor(AEffect* effect): fx(effect), monitor(effect) {}
    intptr_t dispatch(int op,void* data=nullptr) {
        return fx->dispatcher(fx,op,0,0,data,0);
    }
    HWND control(const wchar_t* kind,const wchar_t* text,int id,int x,int w,DWORD flags) {
        HWND child=CreateWindowExW(0,kind,text,WS_CHILD|WS_VISIBLE|flags,x,7,w,30,
                                  window,HMENU(INT_PTR(id)),GetModuleHandleW(nullptr),nullptr);
        check(child,"Cannot create editor controls.");
        SendMessageW(child,WM_SETFONT,WPARAM(GetStockObject(DEFAULT_GUI_FONT)),TRUE);
        return child;
    }
    // VST ERect stores top, left, bottom, right as signed 16-bit values.
    void measure() {
        struct Bounds { int16_t top,left,bottom,right; } *area=nullptr;
        dispatch(effEditGetRect,&area);
        if(area) fit(area->right-area->left,area->bottom-area->top);
    }
    void fit(int w,int h) {
        if(w<1 || w>8192 || h<1 || h>8192) return;
        RECT work{};
        SystemParametersInfoW(SPI_GETWORKAREA,0,&work,0);
        RECT r{0,0,std::max(w,620),h+toolbar};
        AdjustWindowRect(&r,style,FALSE);
        int width=std::min(r.right-r.left,work.right-work.left);
        int height=std::min(r.bottom-r.top,work.bottom-work.top);
        SetWindowPos(window,nullptr,work.left+(work.right-work.left-width)/2,
            work.top+(work.bottom-work.top-height)/2,width,height,SWP_NOACTIVATE|SWP_NOZORDER);
        ShowScrollBar(window,SB_BOTH,FALSE);
        RECT client{};
        GetClientRect(window,&client);
        if(client.bottom<h+toolbar || client.right<w) {
            // Recompute after adding bars, since one can make the other necessary.
            ShowScrollBar(window,SB_BOTH,TRUE);
            GetClientRect(window,&client);
            SCROLLINFO bar{sizeof(bar),SIF_RANGE|SIF_PAGE|SIF_POS,0,w-1,UINT(client.right),0};
            SetScrollInfo(window,SB_HORZ,&bar,TRUE);
            bar.nMax=h-1;
            bar.nPage=UINT(std::max(1L,client.bottom-toolbar));
            SetScrollInfo(window,SB_VERT,&bar,TRUE);
        }
        GetClientRect(window,&client);
        MoveWindow(viewport,0,toolbar,client.right,std::max(1L,client.bottom-toolbar),TRUE);
        MoveWindow(pane,0,0,w,h,TRUE);
        MoveWindow(status,310,7,std::max(10L,client.right-318),30,TRUE);
    }
    void scroll(int axis,WPARAM op) {
        SCROLLINFO b{sizeof(b),SIF_ALL};
        GetScrollInfo(window,axis,&b);
        switch(LOWORD(op)) {
        case SB_LINEUP: b.nPos-=32; break;
        case SB_LINEDOWN: b.nPos+=32; break;
        case SB_PAGEUP: b.nPos-=int(b.nPage); break;
        case SB_PAGEDOWN: b.nPos+=int(b.nPage); break;
        case SB_THUMBPOSITION: case SB_THUMBTRACK: b.nPos=b.nTrackPos; break;
        default: return;
        }
        b.fMask=SIF_POS;
        SetScrollInfo(window,axis,&b,TRUE);
        SetWindowPos(pane,HWND_BOTTOM,-GetScrollPos(window,SB_HORZ),
                     -GetScrollPos(window,SB_VERT),0,0,SWP_NOSIZE|SWP_NOACTIVATE);
    }
    static LRESULT CALLBACK procedure(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
        auto self=reinterpret_cast<Editor*>(GetWindowLongPtrW(hwnd,GWLP_USERDATA));
        if(self) switch(msg) {
        case WM_COMMAND:
            if(LOWORD(w)==listen) self->monitor.audition=true;
            if(LOWORD(w)==IDOK || LOWORD(w)==IDCANCEL) self->decision=LOWORD(w);
            return 0;
        case WM_CLOSE: self->decision=IDCANCEL; return 0;
        case WM_HSCROLL: case WM_VSCROLL:
            self->scroll(msg==WM_VSCROLL?SB_VERT:SB_HORZ,w);
            return 0;
        case fitMessage: self->fit(int(w),int(l)); return 0;
        }
        return DefWindowProcW(hwnd,msg,w,l);
    }
    void unavailable() {
        EnableWindow(test,FALSE);
        SetWindowTextW(status,L"Preview unavailable. You can still render.");
    }
    bool open() {
        WNDCLASSW cls{};
        cls.hInstance=GetModuleHandleW(nullptr);
        cls.lpfnWndProc=procedure;
        cls.hbrBackground=GetSysColorBrush(COLOR_BTNFACE);
        cls.lpszClassName=L"Cure8Vst2Editor";
        cls.hCursor=LoadCursorW(nullptr,MAKEINTRESOURCEW(32512));
        check(RegisterClassW(&cls),"Cannot register the VST2 editor window.");
        window=CreateWindowExW(0,cls.lpszClassName,L"cure8daw  |  VST2 editor",style,
                               0,0,800,600,nullptr,nullptr,cls.hInstance,nullptr);
        check(window,"Cannot create the VST2 editor window.");
        SetWindowLongPtrW(window,GWLP_USERDATA,LONG_PTR(this));
        control(L"BUTTON",L"Render",IDOK,8,96,WS_TABSTOP|BS_DEFPUSHBUTTON);
        control(L"BUTTON",L"Cancel",IDCANCEL,108,88,WS_TABSTOP);
        test=control(L"BUTTON",L"Audition",listen,200,100,WS_TABSTOP);
        std::wstring text=L"Channel "+std::to_wstring(request.channel);
        if(request.program<0) text+=L"  |  Load a bank and choose a preset.";
        else text+=L"  |  Bank "+std::to_wstring(request.msb)+L":"+std::to_wstring(request.lsb)
                  +L"  |  Program "+std::to_wstring(request.program);
        status=control(L"STATIC",text.c_str(),0,310,400,SS_CENTERIMAGE);
        viewport=control(L"STATIC",L"",0,0,800,WS_CLIPCHILDREN|WS_CLIPSIBLINGS);
        pane=CreateWindowExW(0,L"STATIC",L"",WS_CHILD|WS_VISIBLE|WS_CLIPCHILDREN,
                             0,0,800,560,viewport,nullptr,cls.hInstance,nullptr);
        check(pane,"Cannot create the VST2 editor pane.");
        editorOpen=window;
        fit(800,560);
        measure();
        const auto attached=dispatch(effEditOpen,pane);
        check(attached || GetWindow(pane,GW_CHILD),"The VST2 editor could not open.");
        measure();
        monitor.start();
        if(!monitor.device) unavailable();
        ShowWindow(window,SW_SHOWNORMAL);
        if(!IsWindowVisible(window)) ShowWindow(window,SW_SHOW);
        check(SetTimer(window,1,10,nullptr)!=0,"Cannot run the VST2 editor timer.");
        MSG msg{};
        while(!decision && GetMessageW(&msg,nullptr,0,0)>0) {
            if(msg.hwnd==window && msg.message==WM_TIMER && msg.wParam==1) {
                dispatch(effEditIdle);
                if(monitor.device) {
                    monitor.pump();
                    if(!monitor.device) unavailable();
                }
            } else if(GetParent(msg.hwnd)!=window || msg.hwnd==viewport ||
                      !IsDialogMessageW(window,&msg)) {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        KillTimer(window,1);
        monitor.stop(decision==IDOK);
        dispatch(effEditClose);
        editorOpen=nullptr;
        DestroyWindow(window);
        return decision==IDOK;
    }
};
