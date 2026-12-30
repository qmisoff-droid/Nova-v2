# Report only the capabilities exposed to this Windows instance.
# A running hypervisor may mask the physical CPU's virtualization flags.
$system = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
$guard = Get-CimInstance -Namespace root\Microsoft\Windows\DeviceGuard -ClassName Win32_DeviceGuard -ErrorAction SilentlyContinue | Select-Object -First 1
$processors = @(Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | ForEach-Object {
    [pscustomobject]@{
        id = $_.DeviceID
        firmware = $_.VirtualizationFirmwareEnabled
        extensions = $_.VMMonitorModeExtensions
        slat = $_.SecondLevelAddressTranslationExtensions
    }
})
$pageFiles = $null
$totalMB = $null
try {
    $pageFiles = @(Get-CimInstance Win32_PageFileUsage -ErrorAction Stop | ForEach-Object {
        [pscustomobject]@{
            path = $_.Name
            allocated = $_.AllocatedBaseSize
            used = $_.CurrentUsage
            peak = $_.PeakUsage
            temporary = $_.TempPageFile
        }
    })
    if ($pageFiles.Count -gt 0) { $totalMB = ($pageFiles | Measure-Object allocated -Sum).Sum }
} catch { $pageFiles = $null }
$integrity = $null
if ($null -ne $guard.SecurityServicesRunning) { $integrity = $guard.SecurityServicesRunning -contains 2 }
$virtualization = [pscustomobject]@{
    processors = $processors
    hypervisor = $system.HypervisorPresent
    vbs = $guard.VirtualizationBasedSecurityStatus
    memoryIntegrity = $integrity
}
