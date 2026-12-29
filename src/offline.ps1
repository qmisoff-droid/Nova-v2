# Recheck trusted catalog and present hardware both during discovery and before PnPUtil.
$ids = @{}
Get-CimInstance Win32_PnPEntity | Where-Object { $_.Present -ne $false } | ForEach-Object {
    foreach ($id in $_.HardwareID) { if ($id -and $id -notmatch '^UEFI\\') { $ids[$id]=$true } }
}
function Get-Candidate([string]$file) {
    if ($file -notmatch '^[A-Za-z]:\\' -or [IO.Path]::GetExtension($file) -ne '.inf') { return }
    $lines = Get-Content -LiteralPath $file
    if ($lines -match '^\s*Class\s*=\s*Firmware\b') { return }
    $class = ($lines | Select-String '^\s*Class\s*=\s*([A-Za-z]+)\s*(;.*)?$' | Select-Object -First 1).Matches.Groups[1].Value
    if ($class -notin @('Net','Media','Bluetooth','Display','USB','SCSIAdapter','HDC','AudioEndpoint')) { return }
    $cat = ($lines | Select-String '^\s*CatalogFile(?:\.NTamd64)?\s*=\s*"?([\w.-]+\.cat)"?\s*(;.*)?$' | Select-Object -First 1).Matches.Groups[1].Value
    if (!$cat) { return }
    $hardware = $null
    foreach ($line in $lines) {
        if ($line -match '^\s*[^;=]+=[^,;]+,\s*"?([^,;"\s]+)' -and $ids.ContainsKey($Matches[1])) {
            $hardware=$Matches[1]
            break
        }
    }
    if (!$hardware) { return }
    $signature = Get-AuthenticodeSignature -LiteralPath (Join-Path ([IO.Path]::GetDirectoryName($file)) $cat)
    if ($signature.Status -ne 'Valid') { return }
    [pscustomobject]@{file=$file; class=$class; hardware=$hardware; hash=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash}
}
if ($folder) {
    $items = @(Get-ChildItem -LiteralPath $folder -File -Filter '*.inf' -Recurse -Depth 3 | ForEach-Object {
        try { Get-Candidate $_.FullName } catch { Write-Verbose 'Skipped unreadable or unsupported INF' }
    })
    ConvertTo-Json -InputObject $items -Compress
} else {
    $candidate = Get-Candidate $inf
    if (!$candidate -or ($expected -and $candidate.hash -ne $expected)) { exit 21 }
    & "$env:SystemRoot\System32\pnputil.exe" /add-driver $inf /install
    exit $LASTEXITCODE
}
