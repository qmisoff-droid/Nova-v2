# The renderer sets the final title after receiving the desktop snapshot via IPC.
$ErrorActionPreference = 'Stop'
$app = Start-Process -FilePath '.\dist\NOVA-win32-x64\NOVA.exe' -PassThru
try {
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Milliseconds 500
        $app.Refresh()
        if ($app.HasExited) { throw 'NOVA exited during startup' }
        if ($app.MainWindowTitle.StartsWith('NOVA ' + [char]0x00b7)) {
            Write-Output 'Dashboard rendered with desktop data'
            return
        }
    }
    throw 'NOVA dashboard did not finish loading'
} finally {
    if (!$app.HasExited) {
        $null = $app.CloseMainWindow()
        if (!$app.WaitForExit(5000)) { $app.Kill() }
    }
}
