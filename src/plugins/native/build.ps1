param(
  [string]$Zig = 'zig',
  [string]$OutDir = (Join-Path $PSScriptRoot '..\bin')
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$OutDir = (Resolve-Path -LiteralPath $OutDir).Path
foreach ($arch in 'x86_64','x86') {
  $exe = if ($arch -eq 'x86') { 'cure8host32.exe' } else { 'cure8host.exe' }
  & $Zig c++ -std=c++17 -target "$arch-windows-gnu" "-I$PSScriptRoot" -municode -O2 -s (Join-Path $PSScriptRoot 'host.cpp') -lole32 -luser32 -lgdi32 -lwinmm -o (Join-Path $OutDir $exe)
  if ($LASTEXITCODE) { throw "Windows $arch plug-in host compilation failed." }
}
$files = Get-ChildItem -LiteralPath $PSScriptRoot | Where-Object { $_.Name -in 'COPYING','interfaces.h','vst2.h','editor.h','vst3.h','aeffectx.h','host.cpp','offline.h','mac.mm','mac-editor.h','build-mac.sh','build.ps1','NOTICE.txt','notices','pluginterfaces' }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'NOTICE.txt') -Destination $OutDir -Force
Compress-Archive -LiteralPath $files.FullName -DestinationPath (Join-Path $OutDir 'cure8host-source.zip') -Force
