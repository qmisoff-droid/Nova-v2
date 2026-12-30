# Recheck trusted catalog and present hardware both during discovery and before PnPUtil.
$ids = @{}
Get-CimInstance Win32_PnPEntity | Where-Object { $_.Present -ne $false } | ForEach-Object {
    foreach ($id in $_.HardwareID) { if ($id -and $id -notmatch '^UEFI\\') { $ids[$id]=$true } }
}
function Get-Candidate([string]$file) {
    if ($file -notmatch '^[A-Za-z]:\\' -or [IO.Path]::GetExtension($file) -ne '.inf') { return }
    $section = ''
    $deviceClass = $catalog = $hardware = $null
    foreach ($line in (Get-Content -LiteralPath $file)) {
        if ($line -match '^\s*\[([^\]]+)\]') { $section = $Matches[1].Trim(); continue }
        if ($section -eq 'Version') {
            if ($line -match '^\s*Class\s*=\s*([A-Za-z]+)\s*(;.*)?$') {
                if ($deviceClass) { return }
                $deviceClass = $Matches[1]
            }
            if ($line -match '^\s*CatalogFile(\.NTamd64)?\s*=\s*"?([\w.-]+\.cat)"?\s*(;.*)?$') {
                if (!$catalog -or $Matches[1]) { $catalog = $Matches[2] }
            }
        } elseif ($section -and $line -match '^\s*[^;=]+=[^,;]+,\s*"?([^,;"\s]+)') {
            $candidateID = $Matches[1]
            if ($ids.ContainsKey($candidateID)) { $hardware = $candidateID }
        }
    }
    if (!$catalog -or !$hardware) { return }
    if ($deviceClass -notin @('Net','Media','Bluetooth','Display','USB','SCSIAdapter','HDC','AudioEndpoint')) { return }
    $signature = Get-AuthenticodeSignature -LiteralPath (Join-Path ([IO.Path]::GetDirectoryName($file)) $catalog)
    if ($signature.Status -ne 'Valid') { return }
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $stream = [IO.File]::OpenRead($file)
        try { $digest = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','') }
        finally { $stream.Dispose() }
    } finally { $sha.Dispose() }
    [pscustomobject]@{file=$file; class=$deviceClass; hardware=$hardware; hash=$digest}
}
if ($folder) {
    $items = @(Get-ChildItem -LiteralPath $folder -File -Filter '*.inf' -Recurse -Depth 3 | ForEach-Object {
        try { Get-Candidate $_.FullName } catch { if ($strictScan) { throw }; Write-Verbose 'Skipped unreadable or unsupported INF' }
    })
    ConvertTo-Json -InputObject $items -Compress
} else {
    $candidate = Get-Candidate $inf
    if (!$candidate -or ($expected -and $candidate.hash -ne $expected)) { exit 21 }
    & "$env:SystemRoot\System32\pnputil.exe" /add-driver $inf /install
    exit $LASTEXITCODE
}
