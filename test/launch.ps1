param([string]$Exe=".\dist\NOVA-win32-x64\NOVA.exe", [int]$Warmup=10)
$ErrorActionPreference = 'Stop'
foreach ($lang in @('ru','en')) {
    $env:NOVA_LANGUAGE = $lang
    $app = Start-Process -FilePath $Exe -PassThru
    try {
        $ready = $false
        for ($i = 0; $i -lt 60; $i++) {
            Start-Sleep -Milliseconds 500
            $app.Refresh()
            if ($app.HasExited) { throw 'NOVA exited during startup' }
            if ($app.MainWindowTitle.StartsWith('NOVA ' + [char]0x00b7)) {
                if (($lang -eq 'en') -ne $app.MainWindowTitle.EndsWith('Overview')) { throw 'Incorrect language' }
                $ready=$true
                break
            }
        }
        if (!$ready) { throw 'NOVA dashboard did not finish loading' }
        Start-Sleep -Seconds $Warmup
        $ioBefore = (Get-CimInstance Win32_Process -Filter "Name='NOVA.exe'" | Measure-Object WriteTransferCount -Sum).Sum
        $first = (Get-Process NOVA | Measure-Object CPU -Sum).Sum
        Start-Sleep -Seconds 5
        $processes = Get-Process NOVA
        $memory = [math]::Round(($processes | Measure-Object WorkingSet64 -Sum).Sum / 1MB)
        $cpu = [math]::Round((($processes | Measure-Object CPU -Sum).Sum - $first) * 20 / [Environment]::ProcessorCount, 2)
        $ioAfter = (Get-CimInstance Win32_Process -Filter "Name='NOVA.exe'" | Measure-Object WriteTransferCount -Sum).Sum
        Write-Output "Process write transfer delta, includes IPC: $($ioAfter-$ioBefore) bytes"
        Write-Output "NOVA $lang Windows CI, Electron processes: $memory MiB working set, $cpu % CPU over 5s"
    } finally {
        if (!$app.HasExited) {
            $null = $app.CloseMainWindow()
            if (!$app.WaitForExit(5000)) { $app.Kill() }
        }
    }
}
