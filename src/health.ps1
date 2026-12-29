$ErrorActionPreference = 'SilentlyContinue'
$logs = @(Get-WinEvent -FilterHashtable @{ LogName='System'; Level=1,2; StartTime=(Get-Date).AddDays(-3) } -MaxEvents 12 | ForEach-Object {
    [pscustomobject]@{ source=$_.ProviderName; id=$_.Id; time=$_.TimeCreated.ToString('yyyy-MM-dd HH:mm') }
})
$storage = @(Get-PhysicalDisk | ForEach-Object {
    $s = $_ | Get-StorageReliabilityCounter
    [pscustomobject]@{ name=$_.FriendlyName; temp=$s.Temperature; wear=$s.Wear; hours=$s.PowerOnHours; readErrors=$s.ReadErrorsUncorrected; writeErrors=$s.WriteErrorsUncorrected }
})
$smart = @(Get-CimInstance -Namespace root/wmi -ClassName MSStorageDriver_FailurePredictStatus | ForEach-Object {
    [pscustomobject]@{ name=$_.InstanceName; predicted=$_.PredictFailure }
})
$interfaces = @(Get-NetAdapter -Physical | ForEach-Object {
    [pscustomobject]@{ name=$_.InterfaceDescription; status=[string]$_.Status; speed=$_.LinkSpeed }
})
$battery = Get-CimInstance Win32_Battery | Select-Object -First 1
$design = (Get-CimInstance -Namespace root/wmi BatteryStaticData | Select-Object -First 1).DesignedCapacity
$full = (Get-CimInstance -Namespace root/wmi BatteryFullChargedCapacity | Select-Object -First 1).FullChargedCapacity
$top = @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.IDProcess -gt 0 } | Sort-Object PercentProcessorTime,WorkingSetPrivate -Descending | Select-Object -First 8 | ForEach-Object {
    [pscustomobject]@{ name=$_.Name; cpu=$_.PercentProcessorTime/[Environment]::ProcessorCount; ram=$_.WorkingSetPrivate }
})
[pscustomobject]@{
 logs=$logs; storage=$storage; smart=$smart; net=$interfaces; processes=$top
 battery=$battery.EstimatedChargeRemaining; full=$full; design=$design
 automatic=(Get-CimInstance Win32_ComputerSystem).AutomaticManagedPagefile
 pageMB=(Get-CimInstance Win32_PageFileUsage | Measure-Object AllocatedBaseSize -Sum).Sum
} | ConvertTo-Json -Depth 4 -Compress
