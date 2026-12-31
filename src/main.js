const {
  app,
  BrowserWindow,
  dialog,
  shell,
  ipcMain,
  session,
} = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const core = require("./core");
const windows = require("./windows");
const catalog = require("./catalog.json");
const service = require("./services");
const extra = {
  devices: null,
  offers: null,
  health: null,
  power: null,
  apps: null,
  network: null,
  reboot: false,
};
let candidates = [];
const checked = new Set();
const isWindows = process.platform === "win32";
const index = path.join(__dirname, "../ui/index.html");
const targets = {
  graphics: "display-advancedgraphics",
  notifications: "notifications",
  background: "appsfeatures",
  indexing: "cortana-windowssearch",
  effects: "easeofaccess-visualeffects",
  dvr: "gaming-gamedvr",
  screen: "display-advanced",
  updates: "windowsupdate",
  optional: "windowsupdate-optionalupdates",
  activation: "activation",
  storage: "storagesense",
  startup: "startupapps",
  game: "gaming-gamemode",
  power: "powersleep",
};
let insights, timeline, recovery, frames, reverting = false;
let win,
  db,
  adapter,
  changes,
  job,
  timer,
  stopSensors,
  latest = {},
  inventory = {},
  values = {},
  drivers = null,
  events = [],
  sensors = {},
  lastSensor = 0;
const sample = core.sampler(os);
const send = (name, data) => {
  if (win && !win.isDestroyed()) win.webContents.send(name, data);
};
function log(action, ok, detail = "") {
  const e = { action, ok, detail, date: Date.now() };
  events.unshift(e);
  events.length = Math.min(100, events.length);
  fs.appendFile(
    path.join(app.getPath("userData"), "nova.log"),
    JSON.stringify(e) + "\n",
    () => {},
  );
  send("event", e);
}
let space = null,
  reading = false;
function tick() {
  if (
    isWindows &&
    !reading &&
    inventory.drive &&
    (!space || Date.now() - space.time > 10000)
  ) {
    reading = true;
    fs.statfs(inventory.drive + "\\", (error, s) => {
      reading = false;
      space = error
        ? null
        : {
            time: Date.now(),
            name: inventory.drive,
            free: s.bavail * s.bsize,
            size: s.blocks * s.bsize,
          };
    });
  }
  const metrics = app.getAppMetrics();
  latest = {
    novaMB: Math.round(
      metrics.reduce((n, m) => n + m.memory.workingSetSize, 0) / 1024,
    ),
    novaCPU: metrics.reduce((n, m) => n + m.cpu.percentCPUUsage, 0),
    ...sample(),
    space,
    ...(Date.now() - lastSensor < 6000 ? sensors : {}),
  };
  if (insights) {
    try { insights.tick(latest); }
    catch { if (!extra.timelineError) log("insights",false); extra.timelineError=true; }
  }
  send("sample", latest);
}
function snapshot() {
  return { ...extra, inventory, values, drivers, history: db.data, events };
}
async function scan(signal) {
  inventory = await windows.inventory(signal);
  extra.power = await service.power.inspect().catch(() => null);
  if (signal) signal.throwIfAborted();
  send("state", snapshot());
}
async function loadSettings() {
  values = await adapter.all();
  await changes.recover();
  send("state", snapshot());
}
async function operate(action, arg) {
  if (!isWindows) throw Error("Windows");
  if (action === "site") return shell.openExternal(service.link(arg));
  if (action === "pagefile")
    return shell
      .openPath(service.native("SystemPropertiesPerformance.exe"))
      .then((msg) => {
        if (msg) throw Error("failed");
      });
  if (action === "open") {
    if (!Object.hasOwn(targets, arg)) throw Error("Invalid target");
    return shell.openExternal("ms-settings:" + targets[arg]);
  }
  if (action === "cancel") {
    job?.abort();
    return;
  }
  if (job || recovery?.busy()) throw Error("Busy");
  const controller = new AbortController();
  job = controller;
  const { signal } = controller;
  const progress = (i, total, label = "") =>
    send("progress", { action, i, total, label });
  try {
    progress(0, 1);
    if (action === "scan") {
      await scan(signal);
      await loadSettings();
    } else if (action === "drivers" || action === "devices") {
      extra.devices = await service.collect("devices", signal);
      drivers = extra.devices.filter((d) => d.ConfigManagerErrorCode > 0);
    } else if (action === "offers") {
      extra.offers = await service.collect("updates", signal);
    } else if (action === "scanBackup") {
      candidates = await service.driverFile(action, dialog, win, signal);
      extra.backup = candidates.map(({ name, uid, hardware, class: kind }) => ({
        name,
        uid,
        hardware,
        kind,
      }));
    } else if (
      action === "restoreDriver" ||
      action === "installDriver" ||
      action === "backupDrivers" ||
      action === "importDriver"
    ) {
      const reboot =
        action === "installDriver"
          ? await windows.elevatedRun(
              service.updateCode(extra.offers?.find((x) => x.id === arg)),
            )
          : action === "restoreDriver"
            ? await service.restoreCandidate(
                candidates.find((x) => x.uid === arg),
              )
            : await service.driverFile(action, dialog, win);
      if (reboot) extra.reboot = true;
      if (action !== "backupDrivers") {
        extra.offers = null;
        extra.devices = await service.collect("devices", signal);
        drivers = extra.devices.filter((d) => d.ConfigManagerErrorCode > 0);
      }
    } else if (action === "health")
      extra.health = await service.collect("health", signal);
    else if (action === "network")
      extra.network = await service.network(signal);
    else if (action === "apps") extra.apps = await service.packages(signal);
    else if (action === "powerInfo")
      extra.power = await service.power.inspect(arg);
    else if (["createPlan", "importPlan", "exportPlan"].includes(action)) {
      const id =
        action === "createPlan"
          ? await service.power.create(arg)
          : await service.powerFile(action, arg, dialog, win);
      extra.power = await service.power.inspect(id);
    } else if (
      ["dism", "repair", "fixSfc", "sfc", "restore"].includes(action)
    ) {
      if (
        (action === "repair" && !checked.has("dism")) ||
        (action === "fixSfc" && !checked.has("sfc"))
      )
        throw Error("Analyze");
      if (await windows.admin(action)) extra.reboot = true;
      checked.add(action);
    } else if (action === "install" || action === "upgrade") {
      const list = core.packages(arg, action === "upgrade");
      for (const [i, args] of list.entries()) {
        signal.throwIfAborted();
        progress(i, list.length, arg[i]);
        try {
          await windows.install(args);
          log("package", true, arg[i]);
          extra.apps = null;
        } catch (e) {
          log("package", false, arg[i]);
          throw e;
        }
      }
    } else if (action === "apply" || action === "undo") {
      try {
        if (action === "undo") await recovery.undo(arg);
        else {
          const list = Object.entries(arg.changes);
          if (!list.length) throw Error("Empty");
          for (const [key, value] of list) {
            core.validate(key, value);
            const build = Number(inventory.build);
            if (
              (key === "compactView" && !(build >= 22000)) ||
              (key === "seconds" &&
                !(build >= 22631 || (build >= 14393 && build < 22000))) ||
              (key === "suggestions" && !(build > 0 && build < 22000))
            )
              throw Error("Unsupported");
            if (
              key === "power" &&
              !(await service.power.list()).some((x) => x.id === value)
            )
              throw Error("Unsupported");
            core.validate(key, arg.expected[key], true);
          }
          await recovery.apply(arg,signal,progress);
        }
      } finally {
        await loadSettings();
      }
    } else throw Error("Invalid action");
    log(action, true);
  } catch (e) {
    const reason = [
      "Unsupported",
      "Range",
      "Analyze",
      "cancelled",
      "Rejected",
      "DriverFailed",
      "WinGet",
      "UpdateFailed",
      "PlanFailed",
    ].includes(e.message)
      ? e.message
      : e.killed
        ? "timeout"
        : signal.aborted
          ? "cancelled"
          : e.message === "Conflict"
            ? "conflict"
            : e.code === "ENOENT"
              ? "missing"
              : ["install", "upgrade", "apps"].includes(action)
                ? "WinGet"
                : ["offers", "installDriver"].includes(action)
                  ? "UpdateFailed"
                  : [
                        "createPlan",
                        "powerInfo",
                        "exportPlan",
                        "importPlan",
                      ].includes(action)
                    ? "PlanFailed"
                    : [
                          "scanBackup",
                          "restoreDriver",
                          "importDriver",
                          "backupDrivers",
                        ].includes(action)
                      ? "DriverFailed"
                      : "failed";
    log(action, false, reason);
    throw Error(reason);
  } finally {
    job = null;
    send("progress", null);
    send("state", snapshot());
  }
}
async function request(action, arg) {
  if (action === "init")
    return {
      ...snapshot(),
      catalog,
      registry: windows.registry,
      language: process.env.NOVA_LANGUAGE,
      licenses: require("./licenses.json"),
      windows: isWindows,
      profiles: core.profiles,
      schemes: core.schemes,
      latest,
    };
  if (action === "frames" || action === "insights" || action === "recovery") {
    if (!isWindows) throw Error("Windows");
    if (action === "recovery" && (job || reverting)) throw Error("Busy");
    const result = action === "frames" ? await frames(arg)
      : action === "insights" ? await insights.request(arg) : await recovery.request(arg);
    return {result};
  }
  if (action === "window") {
    if (arg === "pin") { win.setAlwaysOnTop(!win.isAlwaysOnTop()); return win.isAlwaysOnTop(); }
    if (arg === "mini") {
      if (!extra.bounds) {
        extra.bounds = win.getBounds();
        if (win.isMaximized()) win.unmaximize();
        win.setMinimumSize(360,280);
        win.setSize(480,380);
        win.setAlwaysOnTop(true);
      } else {
        win.setMinimumSize(880,660);
        win.setBounds(extra.bounds); delete extra.bounds; win.setAlwaysOnTop(false);
      }
      return !!extra.bounds;
    }
    if (arg === "close") win.close();
    if (arg === "min") win.minimize();
    if (arg === "max") win.isMaximized() ? win.unmaximize() : win.maximize();
    return;
  }
  if (action === "export") {
    const { filePath } = await dialog.showSaveDialog(win, {
      defaultPath: "NOVA-report.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (!filePath) return false;
    await fs.promises.writeFile(
      filePath,
      JSON.stringify(
        {
          ...extra,
          inventory,
          latest,
          drivers,
          values,
          events,
          changes: db.data.filter((e) => e.date >= Number(arg || 0)),
        },
        null,
        2,
      ),
    );
    return true;
  }
  return operate(action, arg);
}
async function start() {
  const folder = app.getPath("userData");
  if (process.argv.includes("--rescue")) {
    await require("./rescue").rescue({app,dialog,folder}); app.quit(); return;
  }
  db = core.store(folder);
  adapter = windows.settings(app);
  changes = core.journal(adapter, db);
  win = new BrowserWindow({
    icon: path.join(__dirname, "../ui/assets/nova.ico"),
    width: 1400,
    height: 910,
    minWidth: 880,
    minHeight: 660,
    frame: false,
    show: false,
    backgroundColor: "#171419",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: !app.isPackaged,
    },
  });
  if (isWindows) {
    const getState = () => ({...snapshot(),latest});
    const options = {folder,win,dialog,changes,adapter,getState,refresh:loadSettings,isBusy:()=>!!job};
    try {
      timeline = require("./timeline").openTimeline(folder);
      insights = require("./insights").createInsights({...options,db:timeline,
        getContext:()=>({...getState(),busy:!!job,lastSensor})});
    } catch { extra.timelineError=true; log("insights",false); }
    recovery = require("./recovery").createRecovery({...options,db:timeline});
    frames = require("./frames").createFrames({...options,db:timeline});
    await recovery.resume();
  }
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false));
  ipcMain.handle("request", async (e, action, arg) => {
    if (
      e.senderFrame !== win.webContents.mainFrame ||
      e.senderFrame.url !== pathToFileURL(index).href
    )
      throw Error("Invalid frame");
    try {
      return { data: await request(action, arg) };
    } catch (error) {
      return {
        error: [
          "Unsupported",
          "Range",
          "Analyze",
          "Rejected",
          "DriverFailed",
          "WinGet",
          "UpdateFailed",
          "PlanFailed",
          "timeout",
          "conflict",
          "missing",
          "cancelled",
          "Windows",
          "Busy",
        ].includes(error.message)
          ? error.message
          : "failed",
      };
    }
  });
  win.on("close", (e) => {
    if (reverting || recovery?.busy() || job) {
      e.preventDefault();
      send("busy"); return;
    }
    if (recovery?.hasTrial()) {
      e.preventDefault(); reverting=true;
      recovery.close().then(()=>{reverting=false; if (!recovery.hasTrial()) win.close();
        else dialog.showErrorBox("NOVA","Проверьте восстановление / Review recovery");})
        .catch(()=>{reverting=false; dialog.showErrorBox("NOVA","Проверьте восстановление / Review recovery");});
    }
  });
  win.once("ready-to-show", () => win.show());
  tick();
  timer = setInterval(tick, 1000);
  await win.loadFile(index);
  if (isWindows) {
    stopSensors = windows.sensors((s) => {
      sensors = s;
      lastSensor = Date.now();
    });
    scan().then(async()=>{
      // Only a hosted CI fixture is photographed. Suppress the host identifier.
      if (process.env.GITHUB_ACTIONS!=="true" || process.env.NOVA_CI_CAPTURE!=="1" ||
          !["ru","en"].includes(process.env.NOVA_LANGUAGE) || !process.env.RUNNER_TEMP) return;
      await win.webContents.insertCSS(".subtitle{visibility:hidden!important}");
      await new Promise(resolve=>setTimeout(resolve,500));
      if (!win.isDestroyed()) {
        const image=await win.webContents.capturePage();
        if (!image.isEmpty()) fs.writeFileSync(path.join(process.env.RUNNER_TEMP,"NOVA-Windows-"+process.env.NOVA_LANGUAGE+".png"),image.toPNG());
      }
    }).catch(() => log("scan", false));
    loadSettings().catch(() => log("settings", false));
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.on("window-all-closed", () => {
    clearInterval(timer);
    stopSensors?.();
    insights?.close(); recovery?.dispose?.(); frames?.close?.(); timeline?.close();
    app.quit();
  });
  app
    .whenReady()
    .then(start)
    .catch((e) => {
      dialog.showErrorBox("NOVA", e.message);
      app.quit();
    });
}
