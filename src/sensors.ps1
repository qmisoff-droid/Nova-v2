$ErrorActionPreference = 'SilentlyContinue'
# Only use CPU package/core readings explicitly exposed by the sensor provider.
$provider = Get-CimInstance -Namespace root -ClassName __Namespace | Where-Object Name -eq LibreHardwareMonitor
while ($true) {
    $temp = $null
    $gpuTemp = $null
    if ($provider) {
        $fans = @(Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -Filter "SensorType='Fan'" | Select-Object -First 8 Identifier,Name,Value)
        $gpuTemp = (Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -Filter "SensorType='Temperature' AND Name='GPU Core'" | Select-Object -First 1).Value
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
    $vram = $null
    $down = $null
    $up = $null
    if ($mem) { $vram = ($mem | Measure-Object DedicatedUsage -Sum).Sum }
    if ($net) {
        $down = ($net | Measure-Object BytesReceivedPersec -Sum).Sum
        $up = ($net | Measure-Object BytesSentPersec -Sum).Sum
    }
    $result = [pscustomobject]@{
        fans=$fans; sensorAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        gpu=$load; temp=$temp; gpuTemp=$gpuTemp
        mhz=(Get-CimInstance Win32_Processor | Select-Object -First 1).CurrentClockSpeed
        vram=$vram; down=$down; up=$up
    }
    [Console]::WriteLine(($result | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
    Start-Sleep -Milliseconds 2300
}
