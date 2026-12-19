param([switch]$Lite,[switch]$WithoutModel,[string]$Zig='zig')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$runtime=Join-Path $PSScriptRoot 'runtime'
New-Item -ItemType Directory -Path $runtime,'build-cache' -Force | Out-Null
function Receive-VerifiedFile([string]$Url,[string]$Target,[string]$Sha){
 if((Test-Path -LiteralPath $Target) -and ((Get-FileHash -LiteralPath $Target).Hash -eq $Sha)){return}
 $tmp=$Target+'.part'
 curl.exe --fail --location --retry 3 --output $tmp $Url
 if($LASTEXITCODE -or (Get-FileHash -LiteralPath $tmp).Hash -ne $Sha){throw "Verification failed for $Target"}
 Move-Item -LiteralPath $tmp -Destination $Target -Force
}
if(!$Lite){
$assets=Get-Content -LiteralPath 'src/ai-assets.json' -Raw | ConvertFrom-Json
$engine=$assets.engines.win32_x64
$model=$assets.models.small.files[0]
Receive-VerifiedFile $engine.url 'build-cache/llama.zip' $engine.sha256
Expand-Archive -LiteralPath 'build-cache/llama.zip' -DestinationPath 'build-cache/llama' -Force
foreach ($entry in $engine.files.PSObject.Properties) {
 $file=Join-Path 'build-cache/llama' $entry.Name
 if ((Get-FileHash -LiteralPath $file).Hash -ne $entry.Value[1]) { throw "Verification failed for $($entry.Name)" }
 Copy-Item -LiteralPath $file -Destination $runtime -Force
}
[System.IO.File]::WriteAllText((Join-Path $runtime 'llama-LICENSE.txt'),$engine.license,[System.Text.UTF8Encoding]::new($false))
Receive-VerifiedFile $assets.models.small.license.url 'runtime/Qwen-LICENSE.txt' $assets.models.small.license.sha256
if(!$WithoutModel){
 Receive-VerifiedFile ($model.url+'?download=true') (Join-Path $runtime $model.name) $model.sha256
}
}
& $Zig cc -target x86_64-windows-gnu -municode -Os -s desktop/cli.c -o build-cache/cure8.exe
if($LASTEXITCODE){throw 'Windows CLI compilation failed'}
& ./src/plugins/native/build.ps1 -Zig $Zig
node tools.mjs
if($LASTEXITCODE){throw 'Icon generation failed'}
