$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem
$board = Get-CimInstance Win32_BaseBoard | Select-Object -First 1
$gpu = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name })
$disks = @(Get-PhysicalDisk | ForEach-Object {
    [pscustomobject]@{name=$_.FriendlyName; type=[string]$_.MediaType; health=[string]$_.HealthStatus; size=$_.Size}
})
$volumes = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
    [pscustomobject]@{name=$_.DeviceID; size=$_.Size; free=$_.FreeSpace}
})
$license = Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationID='55c92734-d682-4d71-983e-d6ec3f16059f' AND PartialProductKey IS NOT NULL" | Sort-Object @{Expression={$_.LicenseStatus -eq 1};Descending=$true} | Select-Object -First 1
$last = (New-Object -ComObject Microsoft.Update.AutoUpdate).Results.LastSearchSuccessDate
$lastUpdate = $null
if ($last -and $last.Year -gt 2000) { $lastUpdate = $last.ToString('yyyy-MM-dd') }
$reboot = Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired'
[pscustomobject]@{
  windows=$os.Caption; build=$os.BuildNumber; board=("$($board.Manufacturer) $($board.Product)").Trim()
  bios=(Get-CimInstance Win32_BIOS | Select-Object -First 1).SMBIOSBIOSVersion
  gpuModels=$gpu; disks=$disks; volumes=$volumes; drive=$env:SystemDrive; license=$license.LicenseStatus
  lastUpdate=$lastUpdate
  reboot=$reboot; winget=(Test-Path "$env:LOCALAPPDATA\Microsoft\WindowsApps\winget.exe")
} | ConvertTo-Json -Compress -Depth 4
