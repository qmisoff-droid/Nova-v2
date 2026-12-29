$signed = @{}
Get-CimInstance Win32_PnPSignedDriver | ForEach-Object {
    if ($_.DeviceID) { $signed[$_.DeviceID] = $_ }
}
$items = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.Present -ne $false } | ForEach-Object {
    $driver = $signed[$_.PNPDeviceID]
    [pscustomobject]@{
        Name=$_.Name; class=$_.PNPClass; vendor=$_.Manufacturer
        provider=$driver.DriverProviderName; version=$driver.DriverVersion; inf=$driver.InfName
        signed=$driver.IsSigned; ids=@($_.HardwareID); ConfigManagerErrorCode=$_.ConfigManagerErrorCode
    }
})
ConvertTo-Json -InputObject $items -Depth 4 -Compress
