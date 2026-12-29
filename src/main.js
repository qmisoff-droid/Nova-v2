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
const isWindows = process.platform === "win32";
const index = path.join(__dirname, "../ui/index.html");
const targets = {
  updates: "windowsupdate",
  optional: "windowsupdate-optionalupdates",
  activation: "activation",
  storage: "storagesense",
  startup: "startupapps",
  game: "gaming-gamemode",
  power: "powersleep",
};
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
  latest = {
    ...sample(),
    space,
    ...(Date.now() - lastSensor < 6000 ? sensors : {}),
  };
  send("sample", latest);
}
function snapshot() {
  return { inventory, values, drivers, history: db.data, events };
}
async function scan(signal) {
  inventory = await windows.inventory(signal);
  send("state", snapshot());
}
async function loadSettings() {
  values = await adapter.all();
  await changes.recover();
  send("state", snapshot());
}
async function operate(action, arg) {
  if (!isWindows) throw Error("Windows");
  if (action === "open") {
    if (!Object.hasOwn(targets, arg)) throw Error("Invalid target");
    return shell.openExternal("ms-settings:" + targets[arg]);
  }
  if (action === "cancel") {
    job?.abort();
    return;
  }
  if (job) throw Error("Busy");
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
    } else if (action === "drivers") drivers = await windows.drivers(signal);
    else if (action === "sfc" || action === "restore")
      await windows.admin(action);
    else if (action === "install") {
      const list = core.packages(arg);
      for (const [i, args] of list.entries()) {
        signal.throwIfAborted();
        progress(i, list.length, arg[i]);
        try {
          await windows.install(args);
          log("package", true, arg[i]);
        } catch (e) {
          log("package", false, arg[i]);
          throw e;
        }
      }
    } else if (action === "apply" || action === "undo") {
      try {
        if (action === "undo") await changes.undo(arg);
        else {
          const list = Object.entries(arg.changes);
          if (!list.length) throw Error("Empty");
          for (const [key, value] of list) {
            core.validate(key, value);
            core.validate(key, arg.expected[key], true);
          }
          for (const [i, [key, value]] of list.entries()) {
            signal.throwIfAborted();
            progress(i, list.length, key);
            await changes.change(key, value, undefined, arg.expected[key]);
          }
        }
      } finally {
        await loadSettings();
      }
    } else throw Error("Invalid action");
    log(action, true);
  } catch (e) {
    const reason = signal.aborted
      ? "cancelled"
      : e.message === "Conflict"
        ? "conflict"
        : e.code === "ENOENT"
          ? "missing"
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
      windows: isWindows,
      profiles: core.profiles,
      schemes: core.schemes,
      latest,
    };
  if (action === "window") {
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
        error: ["conflict", "missing", "cancelled", "Windows", "Busy"].includes(
          error.message,
        )
          ? error.message
          : "failed",
      };
    }
  });
  win.on("close", (e) => {
    if (job) {
      e.preventDefault();
      send("busy");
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
    scan().catch(() => log("scan", false));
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
