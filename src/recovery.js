"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const core = require("./core");
const windows = require("./windows");

// Never copy a sub-object of the diagnostic payload. A later addition to
// inventory, event details or sensor names must not expand the export.
function privateReport(snapshot = {}) {
  const { inventory = {}, latest = {}, history = [], health } = snapshot;
  const n = (v, max = 1e9) =>
    Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : null;
  const count = (v) => (Array.isArray(v) ? v.length : null);
  return {
    format: "NOVA-aggregate-1",
    build: /^\d{4,6}$/.test(String(inventory.build))
      ? Number(inventory.build)
      : null,
    cores: n(inventory.cores, 4096),
    threads: n(inventory.threads, 8192),
    displayAdapters: count(inventory.video),
    drives: count(inventory.disks),
    ramGiB: Number.isFinite(latest.capacity)
      ? n(latest.capacity / 2 ** 30, 1048576)
      : null,
    cpuPercent: n(latest.cpu, 100),
    gpuPercent: n(latest.gpu, 100),
    ramPercent: n(latest.ram, 100),
    cpuC: n(latest.temp, 200),
    gpuC: n(latest.gpuTemp, 200),
    sampledErrors: count(health?.logs),
    applied: history.filter((x) => x.state === "done" && !x.undoId).length,
    pending: history.filter((x) => x.state === "pending").length,
  };
}

function checkJournal(data) {
  if (!Array.isArray(data)) throw Error("Invalid journal");
  const seen = new Set();
  for (const e of [...data].reverse()) {
    if (
      !e ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(e.uid) ||
      seen.has(e.uid) ||
      !Number.isSafeInteger(e.date) ||
      !["done", "failed", "pending", "undone"].includes(e.state) ||
      (e.undoId && !seen.has(e.undoId))
    )
      throw Error("Invalid journal");
    core.validate(e.id, e.before, true);
    core.validate(e.id, e.value, !!e.undoId);
    seen.add(e.uid);
  }
  return true;
}

const trialIds = [
  "game",
  "glass",
  "record",
  "capture",
  "power",
  "animations",
  "taskview",
  "dark",
  "systemDark",
];
const scriptPath = () =>
  path.join(
    process.env.SystemRoot || "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
// No autorun registration. Exit the guard on keep, rollback, or close.
// An unclean process exit relaunches the signed-in user's existing program.
async function watchParent(marker) {
  if (
    process.platform !== "win32" ||
    !process.versions.electron ||
    !require("electron").app.isPackaged
  )
    return null;
  const command = `
$p = Get-Process -Id ${process.pid} -ErrorAction Stop
while (Test-Path -LiteralPath $env:NOVA_TRIAL_MARK) {
  if ($p.WaitForExit(2000)) {
    if (Test-Path -LiteralPath $env:NOVA_TRIAL_MARK) { Start-Process -FilePath $env:NOVA_TRIAL_BIN }
    break
  }
}
`;
  const child = spawn(
    scriptPath(),
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(command, "utf16le").toString("base64"),
    ],
    {
      windowsHide: true,
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        NOVA_TRIAL_MARK: marker,
        NOVA_TRIAL_BIN: process.execPath,
      },
    },
  );
  await new Promise((ok, fail) => {
    child.once("error", fail);
    child.once("spawn", ok);
  });
  child.unref();
  return child;
}
async function processes() {
  return JSON.parse(
    await windows.run(
      "ConvertTo-Json -Compress -InputObject @(Get-Process | Where-Object {$_.MainWindowHandle -ne 0} | ForEach-Object {try{[pscustomobject]@{pid=$_.Id; name=$_.ProcessName; start=$_.StartTime.ToUniversalTime().ToString('o')}}catch{}})",
    ),
  );
}
async function alive(target) {
  if (!Number.isSafeInteger(target?.pid) || target.pid < 1) return false;
  const start = await windows.run(
    `$p = Get-Process -Id ${target.pid} -ErrorAction SilentlyContinue; if($p){$p.StartTime.ToUniversalTime().ToString('o')}`,
    { timeout: 5000 },
  );
  return !!start && start === target.start;
}

function createRecovery({
  folder,
  win,
  dialog,
  changes,
  adapter,
  recoveryDb,
  getState,
  refresh = async () => {},
  isBusy = () => false,
  now = Date.now,
  watcher = watchParent,
  running = alive,
}) {
  // Erasing measurement history must never erase a pending rollback.
  const db =
    recoveryDb ||
    new (require("node:sqlite").DatabaseSync)(
      path.join(folder, "recovery.sqlite"),
    );
  db.exec(`PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS recovery_groups(
    id TEXT PRIMARY KEY, created INTEGER NOT NULL, status TEXT NOT NULL, until_ms INTEGER, mode TEXT
  )`);
  const query = db.prepare("SELECT * FROM recovery_groups WHERE id=?");
  const mark = db.prepare("UPDATE recovery_groups SET status=? WHERE id=?");
  const entries = (id) =>
    getState().history.filter((e) => !e.undoId && e.groupId === id);
  const marker = path.join(folder, "trial.active");
  let locked = false,
    trial = null,
    guard,
    report,
    watchList = [],
    timer,
    polling = false;
  const exclusive = async (task) => {
    if (locked) throw Error("Busy");
    locked = true;
    try {
      return await task();
    } finally {
      locked = false;
    }
  };
  function disarm() {
    clearInterval(timer);
    timer = null;
    trial = null;
    try {
      fs.rmSync(marker, { force: true });
    } catch {}
    try {
      guard?.kill();
    } catch {}
    guard = null;
  }
  function status() {
    const groups = db
      .prepare(
        "SELECT * FROM recovery_groups ORDER BY (status='trial') DESC, created DESC, rowid DESC LIMIT 500",
      )
      .all();
    const byId = new Map(groups.map((g) => [g.id, { ...g, items: [] }]));
    for (const e of getState().history)
      if (!e.undoId && byId.has(e.groupId))
        byId.get(e.groupId).items.push({
          id: e.id,
          before: e.before,
          value: e.value,
          state: e.state,
        });
    return {
      groups: [...byId.values()].filter((g) => g.items.length),
      active: trial?.id || null,
    };
  }
  async function rollback(id) {
    if (!query.get(id)) throw Error("Unsupported");
    mark.run("restoring", id);
    let conflict = false;
    // core.journal is newest first. Keep going after one conflict to restore
    // independent settings, but never bypass its same-value/ordering guards.
    for (const e of entries(id)) {
      if (e.state === "done") {
        try {
          await changes.undo(e.uid);
        } catch {
          conflict = true;
        }
      } else if (e.state === "pending") conflict = true;
    }
    mark.run(conflict ? "conflict" : "restored", id);
    if (id === trial?.id) disarm();
    if (conflict && dialog?.showErrorBox)
      dialog.showErrorBox(
        "NOVA",
        "Не все параметры возвращены. Проверьте раздел восстановления.\nSome settings could not be restored. Review Recovery.",
      );
    return !conflict;
  }
  async function expire() {
    if (!trial || locked || isBusy() || polling) return;
    polling = true;
    const current = trial;
    try {
      if (current.target && (await running(current.target).catch(() => false)))
        return;
      if (!current.target && (!current.until || current.until > now())) return;
      if (current !== trial || locked || isBusy()) return;
      await exclusive(async () => {
        await rollback(current.id);
        await refresh();
      });
    } finally {
      polling = false;
    }
  }
  async function apply(arg, signal, progress = () => {}) {
    return exclusive(async () => {
      if (trial) throw Error("Busy");
      const list = Object.entries(arg.changes);
      if (!list.length) throw Error("Unsupported");
      const mode = arg.trial || null;
      let target;
      if (mode && !["15", "60", "manual"].includes(mode)) {
        target = watchList.find((p) => p.token === mode);
        if (!target || !(await running(target))) throw Error("Conflict");
      }
      for (const [k, v] of list) {
        core.validate(k, v);
        core.validate(k, arg.expected[k], true);
        if (mode && !trialIds.includes(k)) throw Error("Unsupported");
        if ((await adapter.read(k)) !== arg.expected[k])
          throw Error("Conflict");
      }
      const id = randomUUID(),
        start = now();
      // Retain the individual journal for older batches.
      db.prepare(
        "DELETE FROM recovery_groups WHERE status NOT IN ('applying','restoring','trial') AND id NOT IN (SELECT id FROM recovery_groups ORDER BY created DESC,rowid DESC LIMIT 499)",
      ).run();
      const until =
        mode && !target && mode !== "manual"
          ? start + Number(mode) * 60000
          : null;
      db.prepare("INSERT INTO recovery_groups VALUES (?,?,?,?,?)").run(
        id,
        start,
        "applying",
        until,
        target ? "process" : mode,
      );
      try {
        if (mode) {
          trial = { id, until, target };
          fs.writeFileSync(marker, id, { flush: true });
          guard = await watcher(marker);
        }
        for (const [i, [k, v]] of list.entries()) {
          signal?.throwIfAborted();
          progress(i, list.length, k);
          await changes.change(k, v, undefined, arg.expected[k], id);
        }
        if (mode && !entries(id).length) throw Error("Conflict");
        mark.run(mode ? "trial" : "done", id);
        if (mode) {
          timer = setInterval(
            () => expire().catch(() => {}),
            target ? 10000 : 1000,
          );
          timer.unref();
        }
      } catch (error) {
        try {
          await changes.recover();
        } catch {}
        await rollback(id);
        throw error;
      }

      return id;
    });
  }
  async function resume() {
    return exclusive(async () => {
      const interrupted = db
        .prepare(
          "SELECT id FROM recovery_groups WHERE status IN ('applying','restoring','trial') ORDER BY created DESC",
        )
        .all();
      if (interrupted.length) {
        await changes.recover();
        for (const { id } of interrupted) await rollback(id);
      }
      disarm();
    });
  }
  async function request(arg) {
    if (arg.op === "list") return status();
    if (arg.op === "preview") {
      report = { token: randomUUID(), data: privateReport(getState()) };
      return report;
    }
    if (arg.op === "processes") {
      watchList = (await processes())
        .filter((p) => p.pid !== process.pid)
        .map((p) => ({ ...p, token: randomUUID() }));
      return watchList.map(({ name, pid, token }) => ({ name, pid, token }));
    }
    if (arg.op === "export") {
      if (!report || arg.token !== report.token) throw Error("conflict");
      const payload = JSON.stringify(report.data, null, 2);
      report = null;
      const { filePath } = await dialog.showSaveDialog(win, {
        defaultPath: "NOVA-private.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!filePath) return { saved: false };
      if (!/\.json$/i.test(filePath)) throw Error("Unsupported");
      // Exclusive create: do not overwrite a journal or previous export.
      await fs.promises.writeFile(filePath, payload, {
        flag: "wx",
        flush: true,
      });
      return { saved: true };
    }
    if (isBusy()) throw Error("Busy");
    return exclusive(async () => {
      if (arg.op === "keep" && trial && arg.id === trial.id) {
        mark.run("kept", arg.id);
        disarm();
      } else if (arg.op === "rollback" && (!trial || trial.id === arg.id)) {
        await changes.recover();
        await rollback(arg.id);
      } else throw Error("Unsupported");
      await refresh();
      return status();
    });
  }
  return {
    apply,
    request,
    resume,
    expire,
    undo: (uid) =>
      exclusive(async () => {
        if (trial) throw Error("Busy");
        await changes.undo(uid);
      }),
    dispose: () => {
      if (!recoveryDb) db.close();
    },
    busy: () => locked,
    hasTrial: () => !!trial,
    close: () =>
      trial
        ? exclusive(async () => {
            await rollback(trial.id);
            await refresh();
          })
        : Promise.resolve(),
  };
}
module.exports = { createRecovery, privateReport, checkJournal };
