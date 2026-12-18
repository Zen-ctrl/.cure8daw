param(
  [Parameter(Mandatory=$true)][string]$OutDir,
  [string]$Zig='zig'
)
$ErrorActionPreference = 'Stop'
$src = Join-Path $PSScriptRoot '..\native'
$bundle = Join-Path $OutDir 'Keys ③.vst3\Contents\x86_64-win'
New-Item -ItemType Directory -Path $bundle -Force | Out-Null
foreach ($fmt in 2,3) {
  foreach ($synth in 0,1) {
    $source = Join-Path $PSScriptRoot "fixture$fmt.cpp"
    $dll = Join-Path $OutDir "fixture$fmt-$synth.dll"
    & $Zig c++ -std=c++17 -target x86_64-windows-gnu "-I$src" "-DSYNTH=$synth" -shared -O2 -s $source -luser32 -o $dll
    if ($LASTEXITCODE) { throw "Fixture compilation failed for $dll" }
    if ($fmt -eq 3) {
      $dir = if ($synth) { $bundle } else { $OutDir }
      $vst = Join-Path $dir "fixture$fmt-$synth.vst3"
      Copy-Item -LiteralPath $dll -Destination $vst -Force
    } else {
      $legacy = Join-Path $OutDir "fixture2-x86-$synth.dll"
      & $Zig c++ -std=c++17 -target x86-windows-gnu "-I$src" "-DSYNTH=$synth" -shared -O2 -s $source -luser32 -o $legacy
      if ($LASTEXITCODE) { throw "Fixture compilation failed for $legacy" }
    }
  }
}
Set-Content -LiteralPath (Join-Path $OutDir 'Not a plugin.dll') -Value 'bad PE'
$env:CURE8_FIXTURES = (Resolve-Path -LiteralPath $OutDir).Path
node --test (Join-Path $PSScriptRoot 'host.test.js')
if ($LASTEXITCODE) { throw 'Plug-in integration test failed.' }
