const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const catalog = require("./catalog.json");
const schemes = {
  balanced: "381b4222-f694-41f0-9685-ff5bb260df2e",
  gaming: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c",
  laptop: "a1841308-3541-4fab-bc81-f71556f20b4a",
};
const profiles = {
  balanced: { power: schemes.balanced, game: 1, glass: 1 },
  gaming: { power: schemes.gaming, game: 1, record: 0, glass: 0 },
  laptop: { power: schemes.laptop, record: 0, glass: 0 },
};
const keys = [
  "game",
  "glass",
  "ads",
  "dark",
  "record",
  "power",
  "startup",
  "extensions",
  "animations",
  "taskview",
  "syncAds",
  "systemDark",
  "capture",
  "compactView",
  "seconds",
  "suggestions",
];
function validate(id, value, restore = false) {
  if (!keys.includes(id)) throw Error("Unknown setting");
  if (id === "power") {
    if (typeof value !== "string") throw Error("Invalid power scheme");
    if (require("./power").guid.test(value)) return;
  } else if (
    [0, 1].includes(value) ||
    (restore && value === null && id !== "startup")
  )
    return;
  throw Error("Invalid setting value");
}
function packages(ids, upgrade = false) {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > catalog.length ||
    new Set(ids).size !== ids.length
  )
    throw Error("Invalid selection");
  return ids.map((id) => {
    if (!catalog.some((item) => item[0] === id)) throw Error("Unknown package");
    return [
      upgrade ? "upgrade" : "install",
      "--id",
      id,
      "--exact",
      "--source",
      "winget",
      ...(upgrade ? [] : ["--no-upgrade"]),
      "--accept-package-agreements",
      "--accept-source-agreements",
      "--disable-interactivity",
    ];
  });
}
function store(folder) {
  const file = path.join(folder, "changes.json");
  const data = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : [];
  return {
    data,
    save() {
      fs.writeFileSync(file + ".new", JSON.stringify(data, null, 2), {
        flush: true,
      });
      fs.renameSync(file + ".new", file);
    },
  };
}
function journal(adapter, db) {
  const { data } = db;
  const save = () => db.save();
  async function change(id, value, undoId, expected, groupId) {
    validate(id, value, !!undoId);
    // Never stack another write on top of an unresolved change or undo.
    if (data.some((e) => e.id === id && e.state === "pending"))
      throw Error("Conflict");
    const before = await adapter.read(id);
    validate(id, before, true);
    if (expected !== undefined && before !== expected) throw Error("Conflict");
    const source = undoId && data.find((e) => e.uid === undoId);
    if (
      undoId &&
      (!source ||
        source.id !== id ||
        source.state !== "done" ||
        before !== source.value ||
        source.before !== value)
    )
      throw Error("Conflict");
    if (before === value) return false;
    const entry = {
      id,
      before,
      value,
      uid: randomUUID(),
      ...(groupId ? {groupId} : {}),
      date: Date.now(),
      state: "pending",
      undoId,
    };
    data.unshift(entry);
    try {
      save();
    } catch (error) {
      data.shift();
      throw error;
    }
    try {
      await adapter.write(id, value);
      if ((await adapter.read(id)) !== value)
        throw Error("Verification failed");
      entry.state = "done";
      if (source) source.state = "undone";
    } catch (error) {
      // A write may have succeeded even if the verification process failed.
      try {
        if ((await adapter.read(id)) === before) entry.state = "failed";
      } catch {}
      throw error;
    } finally {
      save();
    }
    return true;
  }
  async function recover() {
    const pending = data.filter((e) => e.state === "pending");
    let dirty = false;
    for (const entry of pending) {
      validate(entry.id, entry.value, !!entry.undoId);
      let current;
      try {
        current = await adapter.read(entry.id);
      } catch {
        // Keep this row pending. Other settings can still be reconciled.
        continue;
      }
      if (current === entry.value) {
        entry.state = "done";
        const original =
          entry.undoId && data.find((e) => e.uid === entry.undoId);
        if (original) original.state = "undone";
      } else if (current === entry.before) entry.state = "failed";
      if (entry.state !== "pending") dirty = true;
    }
    if (dirty) save();
  }
  return {
    change,
    recover,
    undo(uid) {
      const entry = data.find((e) => e.uid === uid);
      if (
        !entry ||
        entry.undoId ||
        entry.state !== "done" ||
        data.find(
          (e) => e.id === entry.id && e.state === "done" && !e.undoId,
        ) !== entry
      )
        throw Error("Conflict");
      return change(entry.id, entry.before, uid);
    },
  };
}
function sampler(os) {
  let previous;
  return () => {
    const cpus = os.cpus();
    const idle = cpus.reduce((n, c) => n + c.times.idle, 0);
    const total = cpus.reduce(
      (n, c) => n + Object.values(c.times).reduce((a, b) => a + b, 0),
      0,
    );
    const cpu =
      previous && total > previous.total
        ? Math.max(
            0,
            Math.min(
              100,
              100 * (1 - (idle - previous.idle) / (total - previous.total)),
            ),
          )
        : null;
    previous = { idle, total };
    const capacity = os.totalmem(),
      used = capacity - os.freemem();
    return {
      time: Date.now(),
      cpu,
      model: cpus[0]?.model?.trim(),
      mhz: cpus[0]?.speed || null,
      ram: (100 * used) / capacity,
      capacity,
      used,
      uptime: os.uptime(),
      host: os.hostname(),
    };
  };
}
module.exports = {
  schemes,
  profiles,
  keys,
  validate,
  packages,
  store,
  journal,
  sampler,
};
