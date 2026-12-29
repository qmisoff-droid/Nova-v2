$ErrorActionPreference = 'SilentlyContinue'
# Only use CPU package/core readings explicitly exposed by the sensor provider.
$provider = Get-CimInstance -Namespace root -ClassName __Namespace | Where-Object Name -eq LibreHardwareMonitor
while ($true) {
    $temp = $null
    if ($provider) {
        $temp = (Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -Filter "SensorType='Temperature' AND (Name='CPU Package' OR Name='CPU Core #1')" | Select-Object -First 1).Value
    }
    $net = Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface
    $engines = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine
    $load = $null
    if ($engines) {
        $load = ($engines | Group-Object { $_.Name -replace '^pid_\d+_', '' } | ForEach-Object {
            ($_.Group | Measure-Object UtilizationPercentage -Sum).Sum
        } | Measure-Object -Maximum).Maximum
        if ($load -gt 100) { $load = 100 }
    }
    $mem = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory
    [pscustomobject]@{
        gpu=$load; temp=$temp
        mhz=(Get-CimInstance Win32_Processor | Select-Object -First 1).CurrentClockSpeed
        vram=if($mem){($mem | Measure-Object DedicatedUsage -Sum).Sum}
        down=if($net){($net | Measure-Object BytesReceivedPersec -Sum).Sum}
        up=if($net){($net | Measure-Object BytesSentPersec -Sum).Sum}
    } | ConvertTo-Json -Compress
    Start-Sleep -Milliseconds 1500
}
