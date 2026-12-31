# Read-only probe. Invoked with a constant $full flag via windows.run.
$ErrorActionPreference = 'SilentlyContinue'
$mem = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
$raw = @(Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk | Where-Object { $_.Name -ne '_Total' })
$tasks = @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.IDProcess -gt 0 -and $_.IDProcess -ne $PID })
$busy = @($tasks | Sort-Object PercentProcessorTime -Descending | Select-Object -First 5)
$large = @($tasks | Sort-Object PrivateBytes -Descending | Select-Object -First 10)
$io = @($tasks | Sort-Object IODataBytesPersec -Descending | Select-Object -First 3)
$proc = @(($busy + $large + $io) | Sort-Object IDProcess -Unique | ForEach-Object {
  $start = (Get-Process -Id $_.IDProcess).StartTime
  if ($start) {
    [pscustomobject]@{
      name=$_.Name; id=$_.IDProcess; start=$start.ToFileTimeUtc().ToString()
      bytes=$_.PrivateBytes; cpu=($_.PercentProcessorTime / [Environment]::ProcessorCount)
      io=$_.IODataBytesPersec
    }
  }
})
$after = @()
if ($raw.Count) {
  Start-Sleep -Milliseconds 1100
  $after = @(Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk)
}
function Latency($a, $b, $counter) {
  $base = $counter + '_Base'
  if ($b.Frequency_PerfTime -gt 0 -and $b.$base -gt $a.$base -and $b.$counter -ge $a.$counter) {
    return (1000.0 * ($b.$counter - $a.$counter) / $b.Frequency_PerfTime / ($b.$base - $a.$base))
  }
}
$disks = @(foreach ($d in $raw) {
  $next = $after | Where-Object { $_.Name -eq $d.Name } | Select-Object -First 1
  if ($next) {
    [pscustomobject]@{
      name=$d.Name; queue=$next.CurrentDiskQueueLength
      read=(Latency $d $next 'AvgDisksecPerRead'); write=(Latency $d $next 'AvgDisksecPerWrite')
    }
  }
})
$result = @{
  memory=@{available=$mem.AvailableMBytes; commit=$mem.CommittedBytes; limit=$mem.CommitLimit; outPerSec=$mem.PagesOutputPersec; inPerSec=$mem.PagesInputPersec}
  processes=$proc; disks=$disks
}
if ($full) {
  function Fields($event) {
    $values = @{}
    foreach ($field in ([xml]$event.ToXml()).Event.EventData.Data) {
      if ($field.Name) { $values[$field.Name] = $field.'#text' }
    }
    return $values
  }
  $since = (Get-Date).AddDays(-14)
  $result.errors = @(Get-WinEvent -FilterHashtable @{LogName='System'; Level=1,2; StartTime=$since} -MaxEvents 40 | ForEach-Object {
    @{provider=$_.ProviderName; id=$_.Id; t=([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds()}
  })
  $result.wakes = @(Get-WinEvent -FilterHashtable @{LogName='System'; ProviderName='Microsoft-Windows-Power-Troubleshooter'; Id=1; StartTime=$since} -MaxEvents 15 | ForEach-Object {
    $data = Fields $_
    @{t=([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds(); source=$data.WakeSourceText; sleep=$data.SleepTime; wake=$data.WakeTime}
  })
  $result.boots = @(Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Diagnostics-Performance/Operational'; Id=100,101; StartTime=$since} -MaxEvents 30 | ForEach-Object {
    $data = Fields $_
    @{t=([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds(); id=$_.Id; total=$data.BootTime; main=$data.MainPathBootTime; post=$data.BootPostBootTime; app=$data.Name; delay=$data.DegradationTime}
  })
  $result.updates = @(Get-WinEvent -FilterHashtable @{LogName='System'; ProviderName='Microsoft-Windows-WindowsUpdateClient'; Id=19; StartTime=$since} -MaxEvents 12 | ForEach-Object {
    $data = Fields $_
    @{t=([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds(); name=$data.updateTitle}
  })
  $result.drivers = @(Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion)
  $result.build = [Environment]::OSVersion.Version.Build
  $result.displays = @()
  try {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
    Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class NovaScreen {
  [DllImport("user32.dll",CharSet=CharSet.Unicode,EntryPoint="EnumDisplaySettingsW",ExactSpelling=true)]
  static extern bool Mode(string name, int index, [In, Out] byte[] value);
  public static int[] Modes(string name){
    // DEVMODEW, fixed-width layout on both x86 and x64.
    byte[] dm=new byte[220]; dm[68]=220;
    int w=0,h=0,hz=0,maxHz=0;
    for(int i=-1;i<4096;i++){
      if(!Mode(name,i,dm))break;
      int x=System.BitConverter.ToInt32(dm,172),y=System.BitConverter.ToInt32(dm,176);
      int r=System.BitConverter.ToInt32(dm,184);
      if(i==-1){w=x;h=y;hz=r;}
      if(x==w && y==h && r>maxHz)maxHz=r;
    }
    return new int[]{w,h,hz,maxHz};
  }
}
'@ -ErrorAction Stop
    $result.displays = @([System.Windows.Forms.Screen]::AllScreens | ForEach-Object {
      $m = [NovaScreen]::Modes($_.DeviceName)
      if ($m[0] -gt 0) { @{name=$_.DeviceName; x=$m[0]; y=$m[1]; hz=$m[2]; max=$m[3]; primary=$_.Primary} }
    })
  } catch { $result.displays = @() }
}
$result | ConvertTo-Json -Depth 6 -Compress
