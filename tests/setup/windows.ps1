# Only for a fresh windows-2025 GitHub-hosted VM, run from RUNNER_TEMP in 64-bit pwsh.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:QA_ENVIRONMENT -ne 'github-hosted' -or
    $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64' -or ![Environment]::Is64BitProcess -or
    [Environment]::OSVersion.Version.Build -ne 26100 -or $PWD.Path -ne $env:RUNNER_TEMP) {
    throw 'This installation test requires a clean GitHub-hosted Windows Server 2025 runner.'
}
$guid = '52cf19c7-b675-5fdf-b0dd-a56c4c8b24be'
$location = "Software\$guid"
$registration = "Software\Microsoft\Windows\CurrentVersion\Uninstall\$guid"
$program = Join-Path $env:LOCALAPPDATA 'Programs\cure8daw'
$uninstall = Join-Path $program 'Uninstall cure8daw.exe'
$dataDir = Join-Path $env:APPDATA 'cure8daw'
$markers = @("$dataDir\smoke-settings.txt", "$env:RUNNER_TEMP\smoke-project.cure8")
$token = [guid]::NewGuid().ToString()
$hashes = @{
    previous = '811ba3e6867a856dff1861452e9983d5eca25a8e1b30cdc60e19458bb0f3c64f'
    lite = 'a7d1dbd5654ff5949824908d8af1bd6932a80addf3baada1e818a56e4c25039d'
    full = '2e59a505f406296a155f45dc7986d1cb78db282e339441f09aef3f24b7d700cf'
}
function Assert-Stopped {
    if (Get-Process -Name cure8daw,cure8 -ErrorAction SilentlyContinue) { throw 'Unexpected CURE8 process' }
}
function Assert-Markers {
    foreach ($file in $markers) {
        if ((Get-Content -LiteralPath $file -Raw) -cne $token) { throw "Changed user file $file" }
    }
}
function Invoke-SilentSetup($file) {
    Assert-Stopped
    $item = Get-Item -LiteralPath $file -Force
    if ($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Invalid file $file" }
    # Assisted NSIS installers do not launch the app in silent mode without --force-run.
    $proc = Start-Process -FilePath $file -ArgumentList '/S','/currentuser' -PassThru -Wait -WindowStyle Hidden
    if ($proc.ExitCode -ne 0) { throw "$file exited $($proc.ExitCode)" }
    Assert-Stopped
    Assert-Markers
}
function Install-VerifiedBuild($name, $version, $edition) {
    $file = Join-Path $env:RUNNER_TEMP "$name.exe"
    if ((Get-FileHash -LiteralPath $file).Hash -ne $hashes[$name]) { throw "Unexpected installer $file" }
    Invoke-SilentSetup $file
    $entry = Get-ItemProperty -LiteralPath "HKCU:\$registration"
    if ((Get-ItemPropertyValue -LiteralPath "HKCU:\$location" -Name InstallLocation) -ne $program -or
        $entry.DisplayName -ne "CURE8 DAW $edition $version Beta" -or $entry.DisplayVersion -ne $version -or
        $entry.UninstallString -ne ('"{0}" /currentuser' -f $uninstall) -or (Test-Path "HKLM:\$registration")) {
        throw "Unexpected installation identity for $name"
    }
    foreach ($path in @("$program\cure8daw.exe","$program\cure8.exe","$program\resources\app.asar",$uninstall)) {
        if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing $path" }
    }
    $cli = & "$program\cure8.exe" version | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $cli.version -ne $version -or $cli.edition -ne $edition -or $cli.headless -ne $true) {
        throw "Unexpected CLI for $name"
    }
    $model = "$program\resources\runtime\Qwen3-0.6B-Q8_0.gguf"
    if ($edition -eq 'Full') {
        if ((Get-FileHash -LiteralPath $model).Hash -ne '9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031') { throw 'Incorrect model' }
    } elseif (Test-Path -LiteralPath $model) { throw 'Full model left in Lite' }
    Write-Host "Verified $edition $version and retained user files."
}
Assert-Stopped
foreach ($path in @($program,$dataDir,$markers[1],"HKCU:\$location","HKCU:\$registration","HKLM:\$location","HKLM:\$registration")) {
    if (Test-Path -LiteralPath $path) { throw "Runner is not clean at $path" }
}
$null = New-Item -ItemType Directory -Path $dataDir
foreach ($file in $markers) { Set-Content -LiteralPath $file -Value $token -NoNewline }
Install-VerifiedBuild previous 0.22.0 Lite
if ($env:BASELINE_ONLY -ne 'true') {
    Install-VerifiedBuild lite 0.23.0 Lite
    Install-VerifiedBuild full 0.23.0 Full
    Install-VerifiedBuild lite 0.23.0 Lite
}
Invoke-SilentSetup $uninstall
foreach ($path in @("$program\cure8daw.exe","$program\cure8.exe","$program\resources\app.asar",$uninstall,"HKCU:\$registration","HKCU:\$location")) {
    if (Test-Path -LiteralPath $path) { throw "Uninstall left $path" }
}
Write-Host 'Verified uninstall with profile and project intact.'
