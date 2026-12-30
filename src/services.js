const w = require("./windows");
const { manager, guid } = require("./power");
const { promisify } = require("node:util");
const exec = promisify(require("node:child_process").execFile);
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const catalog = require("./catalog.json");
const licenses = require("./licenses.json");
const links = {
  "Microsoft.DotNet.DesktopRuntime.8":
    "https://dotnet.microsoft.com/en-us/download/dotnet/8.0",
  "Microsoft.DotNet.DesktopRuntime.10":
    "https://dotnet.microsoft.com/en-us/download/dotnet/10.0",
  "Microsoft.DotNet.Runtime.10":
    "https://dotnet.microsoft.com/en-us/download/dotnet/10.0",
  "Guru3D.Afterburner": "https://www.msi.com/Landing/afterburner/afterburner",
  "Maxon.CinebenchR23": "https://www.maxon.net/en/cinebench",
  rtss: "https://www.guru3d.com/download/rtss-rivatuner-statistics-server-download/",
  mark: "https://benchmarks.ul.com/3dmark",
  battle: "https://download.battle.net/",
  amd: "https://www.amd.com/en/support/download/drivers.html",
  intel: "https://www.intel.com/content/www/us/en/download-center/home.html",
  nvidia: "https://www.nvidia.com/en-us/drivers/",
  realtek: "https://www.realtek.com/",
  dell: "https://www.dell.com/support/home/",
  hp: "https://support.hp.com/drivers",
  lenovo: "https://pcsupport.lenovo.com/",
  asus: "https://www.asus.com/support/download-center/",
};
function link(id) {
  const candidate = Object.hasOwn(links, id)
    ? links[id]
    : Object.hasOwn(licenses, id)
      ? licenses[id].terms || licenses[id].publisher
      : null;
  if (!candidate || new URL(candidate).protocol !== "https:")
    throw Error("Unsupported");
  return candidate;
}
// Native dialogs supply all file paths. Keep user strings out of executable PowerShell syntax.
function literal(value) {
  return (
    "[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('" +
    Buffer.from(value, "utf16le").toString("base64") +
    "'))"
  );
}
const power = manager((...args) =>
  w.run(
    `& "$env:SystemRoot\\System32\\powercfg.exe" ${args.map((s) => "(" + literal(s) + ")").join(" ")};if($LASTEXITCODE){throw 'powercfg'}`,
  ),
);
function parseApps(output) {
  const lines = output.replace(/\x1b\[[\d;]*[a-z]/gi, "").split(/\r?\n/);
  const found = {};
  for (const [id] of catalog) {
    const tokens = lines
      .map((l) => l.trim().split(/\s+/))
      .find((row) => row.includes(id));
    if (tokens) found[id] = tokens[tokens.indexOf(id) + 1] || "—";
  }
  return found;
}
async function packages(signal) {
  const read = async (extra) =>
    parseApps(
      (
        await exec(
          w.winget,
          [
            "list",
            "--source",
            "winget",
            "--accept-source-agreements",
            "--disable-interactivity",
            ...extra,
          ],
          { signal, windowsHide: true, timeout: 120000, maxBuffer: 16000000 },
        )
      ).stdout,
    );
  const installed = await read([]);
  let upgrades;
  try {
    upgrades = await read(["--upgrade-available"]);
  } catch (error) {
    signal.throwIfAborted();
    upgrades = error.code >>> 0 === 0x8a150014 ? {} : null;
  }
  return { installed, upgrades };
}
async function collect(name, signal) {
  if (!["devices", "health", "updates"].includes(name))
    throw Error("Unsupported");
  return JSON.parse(
    await w.run(
      (name === "health" ? w.script("virtualization") + "\n" : "") +
        w.script(name),
      {
        timeout: name === "updates" ? 300000 : 90000,
        signal,
        maxBuffer: 16777216,
      },
    ),
  );
}
function updateCode(offer) {
  if (
    !offer?.accepted ||
    typeof offer.id !== "string" ||
    !guid.test(offer.id.toLowerCase()) ||
    !Number.isSafeInteger(offer.revision) ||
    offer.revision < 0
  )
    throw Error("Conflict");
  return (
    "$target='" +
    offer.id +
    "';$revision=" +
    offer.revision +
    ";" +
    w.script("updates")
  );
}
const native = (name) => path.join(process.env.SystemRoot, "System32", name);
async function powerFile(action, id, dialog, win) {
  const opts = {
    filters: [{ name: "Windows Power Plan", extensions: ["pow"] }],
  };
  if (action === "exportPlan") {
    if (!(await power.list()).some((x) => x.id === id)) throw Error("Conflict");
    const { filePath } = await dialog.showSaveDialog(win, {
      ...opts,
      defaultPath: "NOVA.pow",
    });
    if (!filePath) throw Error("cancelled");
    await exec(native("powercfg.exe"), ["/export", filePath, id], {
      windowsHide: true,
    });
    return id;
  }
  const { filePaths } = await dialog.showOpenDialog(win, opts);
  if (!filePaths[0]) throw Error("cancelled");
  const newId = randomUUID();
  await exec(native("powercfg.exe"), ["/import", filePaths[0], newId], {
    windowsHide: true,
  });
  return newId;
}
async function driverFile(action, dialog, win, signal) {
  const scan = action === "scanBackup";
  const backup = action === "backupDrivers";
  const {
    filePaths: [file],
  } = await dialog.showOpenDialog(
    win,
    backup
      ? { properties: ["openDirectory", "createDirectory"] }
      : scan
        ? { properties: ["openDirectory"] }
        : { filters: [{ name: "Windows Driver", extensions: ["inf"] }] },
  );
  if (!file) throw Error("cancelled");
  if (!/^[A-Za-z]:\\/.test(file)) throw Error("Unsupported");
  if (scan) {
    const matches = JSON.parse(
      await w.run("$folder=" + literal(file) + ";" + w.script("offline"), {
        timeout: 180000,
        signal,
      }),
    );
    return matches.map((x) => ({
      ...x,
      uid: randomUUID(),
      name: path.basename(x.file),
    }));
  }
  if (backup) {
    const dest = path.join(file, "NOVA-Drivers-" + Date.now());
    await require("node:fs/promises").mkdir(dest);
    return w.elevatedRun(
      `$dest=${literal(dest)};& "$env:SystemRoot\\System32\\pnputil.exe" /export-driver '*' $dest;exit $LASTEXITCODE`,
    );
  }
  if (!file.toLowerCase().endsWith(".inf")) throw Error("Unsupported");
  return w.elevatedRun("$inf=" + literal(file) + ";" + w.script("offline"));
}
function restoreCandidate(entry) {
  if (!entry || !/^[a-f0-9]{64}$/i.test(entry.hash)) throw Error("Conflict");
  return w.elevatedRun(
    "$expected=" +
      literal(entry.hash) +
      ";$inf=" +
      literal(entry.file) +
      ";" +
      w.script("offline"),
  );
}
async function network(signal) {
  const script = `$times=@();$ok=$false
try{$ok=[bool](Resolve-DnsName www.microsoft.com -DnsOnly -QuickTimeout -ErrorAction Stop)}catch{}
$router=(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue|Sort-Object RouteMetric|Select-Object -First 1).NextHop
if($router -and $router -ne '0.0.0.0'){$times=@(Test-Connection -ComputerName $router -Count 4 -ErrorAction SilentlyContinue|ForEach-Object {$_.ResponseTime})}
[pscustomobject]@{dns=$ok; latency=$times}|ConvertTo-Json -Compress`;
  return JSON.parse(await w.run(script, { signal, timeout: 45000 }));
}
module.exports = {
  link,
  links,
  power,
  parseApps,
  packages,
  collect,
  updateCode,
  powerFile,
  driverFile,
  restoreCandidate,
  network,
  native,
};
