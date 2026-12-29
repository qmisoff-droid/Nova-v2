const path = require("node:path");
const fs = require("node:fs");
const { execFile, spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { promisify } = require("node:util");
const { validate, keys } = require("./core");
const system = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
const ps = path.join(system, "WindowsPowerShell", "v1.0", "powershell.exe");
const winget = path.join(
  process.env.LOCALAPPDATA || "",
  "Microsoft",
  "WindowsApps",
  "winget.exe",
);
const prelude =
  '$ErrorActionPreference="Stop";$ProgressPreference="SilentlyContinue";[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);';
function args(code) {
  return [
    "-NoLogo",
    "-NoProfile",
    "-NonInteractive",
    "-EncodedCommand",
    Buffer.from(prelude + code, "utf16le").toString("base64"),
  ];
}
async function run(code, options = {}) {
  const { stdout } = await promisify(execFile)(ps, args(code), {
    windowsHide: true,
    timeout: 30000,
    maxBuffer: 4 * 1024 * 1024,
    ...options,
  });
  return stdout.trim();
}
const script = (name) =>
  fs.readFileSync(path.join(__dirname, name + ".ps1"), "utf8");
function sensors(receive, reportError = () => {}) {
  let timer,
    child,
    closed = false;
  function start() {
    child = spawn(ps, args(script("sensors")), {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.on("error", reportError);
    child.stderr.on("data", (chunk) =>
      reportError(new Error(chunk.toString())),
    );
    createInterface({ input: child.stdout }).on("line", (line) => {
      try {
        receive(JSON.parse(line));
      } catch {}
    });
    child.once("close", () => {
      if (!closed) timer = setTimeout(start, 15000);
    });
  }
  start();
  return () => {
    closed = true;
    clearTimeout(timer);
    child?.kill();
  };
}
const registry = {
  game: ["Software\\Microsoft\\GameBar", "AutoGameModeEnabled"],
  glass: [
    "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
    "EnableTransparency",
  ],
  dark: [
    "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
    "AppsUseLightTheme",
  ],
  ads: [
    "Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo",
    "Enabled",
  ],
  record: ["System\\GameConfigStore", "GameDVR_Enabled"],
  extensions: [
    "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced",
    "HideFileExt",
  ],
};
function registryRead(id) {
  const [key, name] = registry[id];
  return `$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${key}'); if($k){try{if($k.GetValueNames() -contains '${name}'){if($k.GetValueKind('${name}') -ne 'DWord'){throw 'Not a DWORD'};$k.GetValue('${name}')}}finally{$k.Dispose()}}`;
}
const active = `$s=(& "$env:SystemRoot\\System32\\powercfg.exe" /getactivescheme | Out-String);if($s -match '[a-fA-F0-9-]{36}'){$Matches[0].ToLower()}else{throw 'powercfg'}`;
function settings(app) {
  const startup = () => Number(app.getLoginItemSettings().openAtLogin);
  return {
    async all() {
      const statements = Object.keys(registry)
        .map((id) => `try{$values.${id}=& {${registryRead(id)}}}catch{}`)
        .join(";");
      const result = JSON.parse(
        await run(
          `$values=@{};${statements};try{$values.power=& {${active}}}catch{};$values|ConvertTo-Json -Compress`,
        ),
      );
      if (app.isPackaged) result.startup = startup();
      return result;
    },
    async read(id) {
      if (!keys.includes(id)) throw Error("Unknown setting");
      if (id === "startup") {
        if (!app.isPackaged) throw Error("Requires packaged app");
        return startup();
      }
      if (id === "power") return run(active);
      const raw = await run(registryRead(id));
      return raw === "" ? null : Number(raw);
    },
    async write(id, value) {
      validate(id, value, true);
      if (id === "startup")
        return app.setLoginItemSettings({ openAtLogin: !!value });
      if (id === "power")
        return run(
          `& "$env:SystemRoot\\System32\\powercfg.exe" /setactive ${value};if($LASTEXITCODE){throw 'Scheme unavailable'}`,
        );
      const [key, name] = registry[id];
      await run(
        `$k=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('${key}');try{${value === null ? `$k.DeleteValue('${name}',$false)` : `$k.SetValue('${name}',${value},[Microsoft.Win32.RegistryValueKind]::DWord)`}}finally{$k.Dispose()}`,
      );
    },
  };
}
const elevated = {
  restore: `$n='NOVA '+[guid]::NewGuid().ToString(); Checkpoint-Computer -Description $n -RestorePointType MODIFY_SETTINGS; if(!(Get-ComputerRestorePoint | Where-Object Description -eq $n)){throw 'No restore point'}`,
  sfc: `& "$env:SystemRoot\\System32\\sfc.exe" /verifyonly; $result=$LASTEXITCODE; Read-Host 'Press Enter to close'; exit $result`,
};
async function admin(action) {
  if (!Object.hasOwn(elevated, action)) throw Error("Unavailable");
  const code = Buffer.from(
    "try{$ErrorActionPreference='Stop';" + elevated[action] + "}catch{exit 1}",
    "utf16le",
  ).toString("base64");
  await run(
    `$proc=Start-Process -FilePath "$PSHOME\\powershell.exe" -Verb RunAs -ArgumentList '-NoProfile -EncodedCommand ${code}' -Wait -PassThru;if($proc.ExitCode -ne 0){throw 'Operation failed'}`,
    { timeout: 0 },
  );
}
async function drivers(signal) {
  return JSON.parse(
    await run(
      `$items=@(Get-CimInstance Win32_PnPEntity -Filter 'ConfigManagerErrorCode <> 0' | Select-Object Name,ConfigManagerErrorCode);ConvertTo-Json -InputObject $items -Compress`,
      { signal, timeout: 90000 },
    ),
  );
}
async function install(args) {
  await promisify(execFile)(winget, args, {
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
}
module.exports = {
  settings,
  sensors,
  drivers,
  admin,
  install,
  inventory: async (signal) =>
    JSON.parse(await run(script("inventory"), { signal, timeout: 90000 })),
};
