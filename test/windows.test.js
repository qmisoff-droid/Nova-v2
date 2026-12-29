const test = require("node:test");
const assert = require("node:assert/strict");
const windows = require("../src/windows");
const options = { skip: process.platform !== "win32" };
test(
  "PowerShell inventory and device checks are read only",
  options,
  async () => {
    const data = await windows.inventory();
    assert.ok(data.windows);
    assert.ok(data.volumes.some((v) => v.name === data.drive));
    assert.ok(Array.isArray(await windows.drivers()));
  },
);
test(
  "PowerShell reads user settings and active power scheme",
  options,
  async () => {
    const adapter = windows.settings({ isPackaged: false });
    const values = await adapter.all();
    assert.ok(Object.hasOwn(values, "game"));
    assert.match(values.power, /^[0-9a-f-]{36}$/);
    assert.equal(await adapter.read("power"), values.power);
  },
);
test(
  "sensor loop provides JSON, including null for missing sensors",
  options,
  async () => {
    await new Promise((resolve, reject) => {
      const stop = windows.sensors(
        (data) => {
          clearTimeout(timer);
          stop();
          if ("gpu" in data && "down" in data) resolve();
          else reject(Error("Unexpected sensor shape"));
        },
        (error) => {
          clearTimeout(timer);
          stop();
          reject(error);
        },
      );
      const timer = setTimeout(() => {
        stop();
        reject(Error("No sensor data"));
      }, 45000);
    });
  },
);
test(
  "CIM inventory under ru-RU and en-US process cultures",
  options,
  async () => {
    for (const locale of ["ru-RU", "en-US"]) {
      const data = JSON.parse(
        await windows.run(
          `$culture=[Globalization.CultureInfo]::GetCultureInfo('${locale}');[Threading.Thread]::CurrentThread.CurrentCulture=$culture;[Threading.Thread]::CurrentThread.CurrentUICulture=$culture;` +
            windows.script("inventory"),
        ),
      );
      assert.match(data.build, /^\d+$/);
      assert.ok(
        data.volumes.some(
          (v) => v.name === data.drive && Number.isFinite(v.size),
        ),
      );
    }
  },
);

test(
  "offline folder filters hardware, firmware and catalog status without invoking PnPUtil",
  options,
  async () => {
    const mocked = String.raw`
$strictScan = $true
function Get-CimInstance { [pscustomobject]@{Present=$true; HardwareID=@('PCI\TEST')} }
function Get-AuthenticodeSignature([string]$LiteralPath) {
    $status = if ($LiteralPath -like '*valid.cat') {'Valid'} else {'NotSigned'}
    [pscustomobject]@{Status=$status}
}
$folder = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
$null = New-Item -ItemType Directory -Path $folder
try {
    $fixture = @('[Version]','Class = Net','CatalogFile = valid.cat','[Models.NTamd64]','%Test% = Install, PCI\TEST')
    Set-Content -LiteralPath (Join-Path $folder good.inf) -Value $fixture
    Set-Content -LiteralPath (Join-Path $folder unsigned.inf) -Value ($fixture -replace 'valid.cat','bad.cat')
    Set-Content -LiteralPath (Join-Path $folder other.inf) -Value ($fixture -replace 'TEST$','OTHER')
    Set-Content -LiteralPath (Join-Path $folder firmware.inf) -Value ($fixture -replace 'Net','Firmware')
`;
    const rows = JSON.parse(
      await windows.run(
        mocked +
          windows.script("offline") +
          "\n} finally { Remove-Item -LiteralPath $folder -Recurse -Force }",
      ),
    );
    assert.equal(rows.length, 1);
    assert.match(rows[0].file, /\\good.inf$/);
    assert.equal(rows[0].class, "Net");
    assert.match(rows[0].hash, /^[a-f0-9]{64}$/i);
  },
);
