$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$out = "$root\dist\release"
New-Item $out -ItemType Directory -Force | Out-Null
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if ($version -ne '3.0.0-rc.1') {throw 'Unexpected version'}
$base = "$out\NOVA-$version"
$compiler = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
if (!(Test-Path $compiler)) {
  choco install innosetup -y --no-progress
  if ($LASTEXITCODE) {throw 'Inno Setup unavailable'}
}
& $compiler /Qp scripts/setup.iss
if ($LASTEXITCODE) {throw 'Installer compilation failed'}
$target = "$env:LOCALAPPDATA\Programs\NOVA"
$profilePath = Join-Path $env:APPDATA NOVA
$journal = "$profilePath\changes.json"
if (!(Test-Path $profilePath)) {throw 'NOVA profile missing'}
if (!(Test-Path $journal)) {Set-Content $journal '[]' -Encoding utf8NoBOM}
$hash = (Get-FileHash $journal).Hash
foreach ($pass in 1,2) {
  $setup = Start-Process "$base-Setup-x64.exe" -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP-' -Wait -PassThru
  if ($setup.ExitCode -or !(Test-Path "$target\NOVA-Rescue.cmd")) {throw 'Install failed'}
  if ((Get-FileHash "$target\resources\app.asar").Hash -ne (Get-FileHash "dist\NOVA-win32-x64\resources\app.asar").Hash) {throw 'Installed resources mismatch'}
  if ($pass -eq 1) { & ./test/launch.ps1 -Exe "$target\NOVA.exe" -Warmup 2 }
  if ((Get-FileHash $journal).Hash -ne $hash) {throw 'Journal changed'}
}
$remove = Start-Process "$target\unins000.exe" -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -PassThru -Wait
if ($remove.ExitCode -or (Test-Path "$target\NOVA.exe") -or !(Test-Path $journal)) {throw 'Uninstall failed'}
Get-ChildItem $profilePath -File -Recurse | Measure-Object Length -Sum | Format-List Count,Sum
Get-Item "$profilePath\timeline.sqlite" | Format-List Name,Length
Copy-Item dist/preview/*.html $out
Copy-Item docs/RELEASE.md $out
Copy-Item "$env:RUNNER_TEMP\NOVA-Windows-*.png" dist/preview/ -ErrorAction SilentlyContinue
Compress-Archive -Path dist/preview/*.png -DestinationPath "$base-Screenshots.zip"
git archive --format=zip --prefix=NOVA/ HEAD -o "$base-Source.zip"
if ($LASTEXITCODE) {throw 'Source archive failed'}
7z a -tzip -mx=5 "$base-Portable-x64.zip" .\dist\NOVA-win32-x64\*
if ($LASTEXITCODE) {throw 'Archive failed'}
7z t "$base-Portable-x64.zip" | Out-Null
if ($LASTEXITCODE) {throw 'Archive test failed'}
Get-ChildItem "$out\NOVA-*" -File | Sort-Object Name | ForEach-Object {
  (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + $_.Name
} | Set-Content "$out\SHA256SUMS" -Encoding ascii
