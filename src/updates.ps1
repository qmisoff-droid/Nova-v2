$session = New-Object -ComObject Microsoft.Update.Session
$session.ClientApplicationID = 'NOVA OS Toolkit'
$result = $session.CreateUpdateSearcher().Search("IsInstalled=0 and IsHidden=0 and Type='Driver'")
if ($result.ResultCode -ne 2) { throw 'Incomplete update scan' }
$hardware = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.Present -ne $false } | ForEach-Object { $_.HardwareID })
$allowed = @($result.Updates | Where-Object {
    $_.DriverHardwareID -and $hardware -contains $_.DriverHardwareID -and
    $_.DriverClass -in @('Net','Media','Display','System','Bluetooth','USB','SCSIAdapter','HDC','AudioEndpoint','SoftwareComponent') -and
    $_.Title -notmatch 'firmware|\bBIOS\b|UEFI' -and $_.DriverHardwareID -notmatch '^UEFI\\'
})
if (!$target) {
    $output = @($allowed | ForEach-Object {
        [pscustomobject]@{ id=$_.Identity.UpdateID; revision=$_.Identity.RevisionNumber; title=$_.Title; hardware=$_.DriverHardwareID; provider=$_.DriverProvider; accepted=$_.EulaAccepted }
    })
    ConvertTo-Json -InputObject $output -Compress
} else {
    $match = @($allowed | Where-Object { $_.Identity.UpdateID -eq $target -and $_.Identity.RevisionNumber -eq $revision -and $_.EulaAccepted })
    if ($match.Count -ne 1) { throw 'Driver offer changed or license required' }
    $collection = New-Object -ComObject Microsoft.Update.UpdateColl
    $null = $collection.Add($match[0])
    $download = $session.CreateUpdateDownloader()
    $download.Updates = $collection
    if ($download.Download().ResultCode -ne 2) { throw 'Download failed' }
    $installer = $session.CreateUpdateInstaller()
    $installer.Updates = $collection
    $outcome = $installer.Install()
    if ($outcome.ResultCode -ne 2 -or $outcome.GetUpdateResult(0).ResultCode -ne 2) { throw 'Install failed' }
    if ($outcome.RebootRequired) { exit 3010 }
}
