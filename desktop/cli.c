// Console entry point for the installed Windows application. Keep the caller's
// working directory so project paths and redirected streams behave normally.
#undef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <wchar.h>
#include <strsafe.h>

// CreateProcessW limits the entire command, including the terminator.
static WCHAR directory[32768], exe[32768], command[32768];

static int failed(const char *step) {
    DWORD error = GetLastError();
    fprintf(stderr, "cure8 could not %s (Windows error %lu).\n", step, error);
    return 1;
}

// argv[0] uses Windows' special program-name quoting rules. Leave all other
// quoting, empty arguments, Unicode and trailing backslashes exactly as given.
static const WCHAR *arguments(void) {
    const WCHAR *p = GetCommandLineW();
    BOOL quoted = FALSE;
    for (; *p; ++p) {
        if (*p == L'"') quoted = !quoted;
        if (!quoted && (*p == L' ' || *p == L'\t')) break;
    }
    return p;
}

static HANDLE stream(DWORD id) {
    HANDLE source = GetStdHandle(id);
    if (!source || source == INVALID_HANDLE_VALUE) {
        SECURITY_ATTRIBUTES attr = {sizeof(attr), NULL, TRUE};
        return CreateFileW(L"NUL", id == STD_INPUT_HANDLE ? GENERIC_READ : GENERIC_WRITE,
                           FILE_SHARE_READ | FILE_SHARE_WRITE, &attr, OPEN_EXISTING, 0, NULL);
    }
    HANDLE copy;
    HANDLE self = GetCurrentProcess();
    if (!DuplicateHandle(self, source, self, &copy, 0, TRUE, DUPLICATE_SAME_ACCESS))
        return INVALID_HANDLE_VALUE;
    return copy;
}

int wmain(void) {
    DWORD n = GetModuleFileNameW(NULL, directory, ARRAYSIZE(directory));
    if (!n || n >= ARRAYSIZE(directory)) return failed("locate the launcher");
    WCHAR *slash = wcsrchr(directory, L'\\');
    if (!slash) return failed("locate the application directory");
    slash[1] = L'\0';
    if (FAILED(StringCchPrintfW(exe, ARRAYSIZE(exe), L"%lscure8daw.exe", directory)) ||
        FAILED(StringCchPrintfW(command, ARRAYSIZE(command),
            L"\"%ls\" \"%lsresources\\app.asar\\src\\cli\\index.js\"%ls",
            exe, directory, arguments()))) {
        fputs("cure8 command exceeds the Windows length limit.\n", stderr);
        return 1;
    }
    if (!SetEnvironmentVariableW(L"ELECTRON_RUN_AS_NODE", L"1"))
        return failed("configure the command-line runtime");

    // Attach the job as part of CreateProcess, closing the race between
    // launching Electron and assigning a job if the caller kills this process.
    HANDLE job = CreateJobObjectW(NULL, NULL);
    if (!job) return failed("create a process job");
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = {0};
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof(limits)))
        return failed("set process lifetime");

    HANDLE handles[3];
    handles[0] = stream(STD_INPUT_HANDLE);
    handles[1] = stream(STD_OUTPUT_HANDLE);
    handles[2] = stream(STD_ERROR_HANDLE);
    for (int i = 0; i < 3; ++i)
        if (handles[i] == INVALID_HANDLE_VALUE) return failed("inherit standard streams");

    STARTUPINFOEXW si = {0};
    si.StartupInfo.cb = sizeof(si);
    si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    si.StartupInfo.hStdInput = handles[0];
    si.StartupInfo.hStdOutput = handles[1];
    si.StartupInfo.hStdError = handles[2];
    SIZE_T size = 0;
    InitializeProcThreadAttributeList(NULL, 2, 0, &size);
    si.lpAttributeList = HeapAlloc(GetProcessHeap(), 0, size);
    if (!si.lpAttributeList ||
        !InitializeProcThreadAttributeList(si.lpAttributeList, 2, 0, &size) ||
        !UpdateProcThreadAttribute(si.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_JOB_LIST,
                                   &job, sizeof(job), NULL, NULL) ||
        !UpdateProcThreadAttribute(si.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                                   handles, sizeof(handles), NULL, NULL))
        return failed("prepare command-line process attributes");

    PROCESS_INFORMATION child = {0};
    if (!CreateProcessW(exe, command, NULL, NULL, TRUE, EXTENDED_STARTUPINFO_PRESENT,
                        NULL, NULL, &si.StartupInfo, &child))
        return failed("launch the adjacent cure8daw.exe");
    DeleteProcThreadAttributeList(si.lpAttributeList);
    HeapFree(GetProcessHeap(), 0, si.lpAttributeList);
    for (int i = 0; i < 3; ++i) CloseHandle(handles[i]);
    CloseHandle(child.hThread);
    DWORD status;
    if (WaitForSingleObject(child.hProcess, INFINITE) != WAIT_OBJECT_0 ||
        !GetExitCodeProcess(child.hProcess, &status))
        return failed("read the command exit code");
    CloseHandle(child.hProcess);
    CloseHandle(job);
    ExitProcess(status);
}
