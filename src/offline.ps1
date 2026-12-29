# Only an explicitly selected local INF for a present device. PnP validates package integrity and rank.
if ($inf -notmatch '^[A-Za-z]:\\' -or [IO.Path]::GetExtension($inf) -ne '.inf') { throw 'Local INF required' }
$lines = Get-Content -LiteralPath $inf
$class = ($lines | Select-String '^\s*Class\s*=\s*([A-Za-z]+)\s*(;.*)?$' | Select-Object -First 1).Matches.Groups[1].Value
if ($class -notin @('Net','Media','Bluetooth','Display','USB','SCSIAdapter','HDC','AudioEndpoint')) { throw 'Unsupported class' }
$cat = ($lines | Select-String '^\s*CatalogFile(?:\.NTamd64)?\s*=\s*"?([\w.-]+\.cat)"?\s*(;.*)?$' | Select-Object -First 1).Matches.Groups[1].Value
if (!$cat) { throw 'Missing catalog' }
$signature = Get-AuthenticodeSignature -LiteralPath (Join-Path (Split-Path -LiteralPath $inf) $cat)
if ($signature.Status -ne 'Valid') { throw 'Unsigned catalog' }
$ids = @{}
Get-CimInstance Win32_PnPEntity | Where-Object { $_.Present -ne $false } | ForEach-Object {
    foreach ($id in $_.HardwareID) { if ($id) { $ids[$id]=$true } }
}
$matchesHardware = @($lines | ForEach-Object {
    if ($_ -match '^\s*[^;=]+=[^,;]+,\s*"?([^,;"\s]+)') {
        if ($ids.ContainsKey($Matches[1])) { $Matches[1] }
    }
})
if (!$matchesHardware.Count) { throw 'No hardware match' }
& "$env:SystemRoot\System32\pnputil.exe" /add-driver $inf /install
exit $LASTEXITCODE
