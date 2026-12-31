"use strict";
const windows = require("./windows");
const minute = 60_000,
  day = 1440 * minute,
  MiB = 2 ** 20;
const number = Number.isFinite;
const median = (xs) => {
  const values = xs.filter(number).sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length
    ? (values[mid] + values[(values.length - 1) >> 1]) / 2
    : null;
};
function summarize(rows) {
  const values = { n: rows.length };
  for (const key of [
    "cpu",
    "gpu",
    "ram",
    "temp",
    "gpuTemp",
    "novaCPU",
    "novaMB",
    "free",
  ]) {
    const valid = rows.map((r) => r[key]).filter(number);
    values[key] = median(valid);
    if (valid.length)
      values[key + "Peak"] = valid.reduce((a, b) => Math.max(a, b));
  }
  return values;
}
function pressure(m) {
  if (!m || !number(m.commit) || !(m.limit > 0) || !number(m.available))
    return null;
  const ratio = m.commit / m.limit;
  return {
    ratio,
    high: ratio >= 0.9,
    paging: m.available < 1024 && m.outPerSec > 0,
  };
}
function trends(probes) {
  const groups = new Map();
  for (const p of probes)
    for (const proc of p.processes || []) {
      if (!proc.start || !number(proc.bytes)) continue;
      const k = proc.id + "@" + proc.start;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ t: p.t, ...proc });
    }
  const growth = [];
  for (const rows of groups.values()) {
    const last = rows.at(-1),
      first = rows[0],
      elapsed = last.t - first.t;
    const delta = last.bytes - first.bytes;
    if (rows.length < 5 || elapsed < 10 * minute || delta < 32 * MiB) continue;
    const rising = rows.filter(
      (r, i) => i > 0 && r.bytes > rows[i - 1].bytes,
    ).length;
    if (rising >= (rows.length - 1) * 0.7)
      growth.push({
        name: last.name,
        id: last.id,
        rate: ((delta / MiB) * 60 * minute) / elapsed,
        n: rows.length,
      });
  }
  return growth.sort((a, b) => b.rate - a.rate).slice(0, 8);
}
function fanStats(rows) {
  const fans = new Map();
  for (const r of rows)
    for (const f of r.fans || []) {
      if (!number(f.Value) || f.Value < 0 || !f.Identifier) continue;
      const x = fans.get(f.Identifier) || {
        id: f.Identifier,
        name: f.Name,
        min: f.Value,
        max: f.Value,
        n: 0,
        jumps: 0,
        stops: 0,
        cycles: 0,
        hot: 0,
      };
      x.min = Math.min(x.min, f.Value);
      x.max = Math.max(x.max, f.Value);
      if (x.time && r.time - x.time <= 15000) {
        const delta = f.Value - x.last;
        if (f.Value === 0 && x.last > 0) x.stops++;
        if (Math.abs(delta) >= 300) {
          x.jumps++;
          if (x.direction && x.direction !== Math.sign(delta)) x.cycles++;
          x.direction = Math.sign(delta);
          if (
            ["temp", "gpuTemp"].some(
              (k) => number(x[k]) && number(r[k]) && Math.abs(r[k] - x[k]) >= 3,
            )
          )
            x.hot++;
        }
      } else x.direction = 0;
      Object.assign(x, {
        n: x.n + 1,
        last: f.Value,
        time: r.time,
        temp: r.temp,
        gpuTemp: r.gpuTemp,
      });
      fans.set(f.Identifier, x);
    }
  return [...fans.values()].slice(0, 16);
}
function drift(history) {
  const groups = new Map();
  for (const h of history)
    if (number(h.free)) {
      const k = Math.floor(h.t / day);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(h);
    }
  const days = [...groups.values()].map((g) => ({
    t: median(g.map((r) => r.t)),
    free: median(g.map((r) => r.free)),
  }));
  const last = days.at(-1);
  if (days.length < 3 || last.t - days[0].t < 2 * day) return null;
  const slopes = [];
  for (let i = 0; i < days.length; i++)
    for (let j = i + 1; j < days.length; j++)
      slopes.push(
        ((days[i].free - days[j].free) * day) / (days[j].t - days[i].t),
      );
  const rate = median(slopes);
  return {
    days: days.length,
    rate,
    eta: rate > 0 ? Math.max(0, (last.free - 20 * 1024 * MiB) / rate) : null,
  };
}
function compare(rows, now, change) {
  const mode = rows.at(-1)?.mode;
  const current = rows.filter((r) => r.mode === mode && r.t >= now - day * 14);
  const base = current.filter((r) => r.t < now - day);
  const result = {
    mode,
    current: summarize(current.filter((r) => r.t >= now - 60 * minute)),
    normal: null,
    change: null,
  };
  if (new Set(base.map((r) => Math.floor(r.t / day))).size >= 3)
    result.normal = summarize(base);
  if (change) {
    const before = current.filter(
      (r) => r.t < change.t && r.t >= change.t - 3 * day,
    );
    const after = current.filter(
      (r) => r.t >= change.t && r.t < change.t + 3 * day,
    );
    result.change = {
      ...change,
      before: summarize(before),
      after: summarize(after),
    };
  }
  return result;
}
function createInsights({
  db,
  getContext = () => ({}),
  power,
  run = windows.run,
  now = Date.now,
}) {
  if (!db)
    return {
      tick() {},
      close() {},
      async request() {
        throw Error("Unsupported");
      },
    };
  const tables = [
    "nova_samples",
    "nova_probes",
    "nova_hours",
    "nova_marks",
    "nova_checks",
    "nova_changes",
  ];
  for (const table of tables)
    db.exec(
      "CREATE TABLE IF NOT EXISTS " +
        table +
        "(t INTEGER PRIMARY KEY,payload TEXT NOT NULL)",
    );
  db.exec(
    "CREATE TABLE IF NOT EXISTS nova_options(k TEXT PRIMARY KEY, v TEXT NOT NULL)",
  );
  const set = (k, v) =>
    db
      .prepare("INSERT OR REPLACE INTO nova_options VALUES (?,?)")
      .run(k, JSON.stringify(v));
  const get = (k, fallback) =>
    JSON.parse(
      db.prepare("SELECT v FROM nova_options WHERE k=?").get(k)?.v ?? "null",
    ) ?? fallback;
  const write = (table, t, entry) =>
    db
      .prepare("INSERT OR REPLACE INTO " + table + " VALUES (?,?)")
      .run(t, JSON.stringify(entry));
  const rows = (table, limit, since = 0) =>
    db
      .prepare("SELECT * FROM " + table + " WHERE t>=? ORDER BY t DESC LIMIT ?")
      .all(since, limit)
      .reverse()
      .map((r) => ({ ...JSON.parse(r.payload), t: r.t }));
  const prune = (table, limit, cutoff) =>
    db
      .prepare(
        "DELETE FROM " +
          table +
          " WHERE t<? OR t < (SELECT t FROM " +
          table +
          " ORDER BY t DESC LIMIT 1 OFFSET ?)",
      )
      .run(cutoff, limit - 1);
  const status = get("status", { record: false, auto: false, minutes: 15 });
  let last = 0,
    lastMinute = 0,
    lastProbe = 0,
    lastAuto = get("autoAt", 0),
    lastMark = 0,
    open = true,
    game = false,
    failure = false,
    task = null,
    probeError = false;
  const session = get("session", false);
  for (const [table, age] of [
    ["nova_probes", 2],
    ["nova_marks", 30],
    ["nova_changes", 30],
    ["nova_hours", 30],
    ["nova_checks", 30],
  ])
    db.prepare("DELETE FROM " + table + " WHERE t<?").run(now() - day * age);
  const monitor =
    power ||
    (process.platform === "win32" ? require("electron").powerMonitor : null);
  const context = () => getContext() || {};
  function incident(reason, t) {
    const data = rows("nova_samples", 360, t - status.minutes * minute).filter(
      (r) => r.t <= t,
    );
    if (!data.length) return false;
    const ctx = context();
    const events = (ctx.events || [])
      .filter((e) => e.date >= data[0].time && e.date <= t)
      .slice(0, 16)
      .map((e) => ({ date: e.date, action: e.action, ok: e.ok }));
    const changes = (ctx.history || [])
      .filter((e) => e.date >= data[0].time && e.date <= t)
      .slice(0, 16)
      .map((e) => ({ date: e.date, id: e.id, state: e.state }));
    const probes = rows("nova_probes", 20, data[0].time).filter(
      (r) => r.t <= t,
    );
    write("nova_marks", t, { reason, data, probes, events, changes });
    prune("nova_marks", 16, t - day * 30);
    lastMark = t;
    return true;
  }
  if (status.record) {
    const prev = rows("nova_samples", 1).at(-1);
    if (session && prev && prev.t >= now() - 30 * day)
      incident("ended", prev.t);
    set("session", true);
  }
  db.prepare("DELETE FROM nova_samples WHERE t<?").run(now() - 30 * minute);
  async function collect(full, auto = false) {
    if (task) throw Error("Busy");
    const controller = new AbortController();
    task = { controller, auto, full };
    try {
      const raw = await run(
        "$full=" +
          (full ? "$true" : "$false") +
          ";\n" +
          windows.script("observe"),
        { signal: controller.signal, timeout: 45000, maxBuffer: 512 * 1024 },
      );
      if (!open || controller.signal.aborted) {
        if (auto && open) lastAuto = get("autoAt", 0);
        return;
      }
      const t = now(),
        { memory, processes, disks, ...detail } = JSON.parse(raw);
      const probe = {
        memory,
        processes,
        disks,
        idle: (monitor?.getSystemIdleTime() ?? 0) >= 120 && !game,
      };
      write("nova_probes", t, probe);
      prune("nova_probes", 720, t - day * 2);
      if (full) {
        const prev = rows("nova_checks", 1).at(-1);
        const versions = (x) =>
          (x.drivers || [])
            .map((d) => d.Name + " · " + d.DriverVersion)
            .sort()
            .join(", ");
        if (
          prev &&
          versions(prev) &&
          versions(detail) &&
          versions(prev) !== versions(detail)
        )
          write("nova_changes", t, {
            kind: "driver",
            name: versions(prev) + " → " + versions(detail),
          });
        for (const x of detail.updates || [])
          if (number(x.t))
            write("nova_changes", x.t, { kind: "update", name: x.name });
        prune("nova_changes", 128, t - 30 * day);
        write("nova_checks", t, { ...detail, auto });
        prune("nova_checks", 12, t - 30 * day);
        if (auto) {
          lastAuto = t;
          set("autoAt", t);
        }
      }
      if (
        status.record &&
        pressure(memory)?.high &&
        t - lastMark >= 15 * minute
      )
        incident("memory", t);
      probeError = false;
    } catch (e) {
      if (auto && open && controller.signal.aborted)
        lastAuto = get("autoAt", 0);
      if (!controller.signal.aborted) {
        probeError = true;
        throw e;
      }
    } finally {
      task = null;
    }
  }
  function tick(s) {
    if (!open || failure || (!status.record && !status.auto)) return;
    try {
      const t = s.time ?? now();
      if (t - last < 5000 && t >= last) return;
      last = t;
      const idle = monitor?.getSystemIdleTime() ?? 0;
      const mode = game ? "game" : idle >= 120 ? "idle" : "active";
      if (status.record) {
        const {
          cpu,
          gpu,
          temp,
          gpuTemp,
          ram,
          vram,
          mhz,
          novaMB,
          novaCPU,
          fans,
        } = s;
        const entry = {
          time: t,
          cpu,
          gpu,
          temp,
          gpuTemp,
          ram,
          vram,
          mhz,
          novaMB,
          novaCPU,
          free: s.space?.free,
          idle,
          mode,
          fans,
        };
        write("nova_samples", t, entry);
        if (t - lastMinute >= minute || t < lastMinute) {
          prune("nova_samples", 360, t - 30 * minute);
          const recent = rows("nova_samples", 60, t - 5 * minute).filter(
            (x) => x.mode === mode,
          );
          if (
            !lastMinute ||
            Math.floor(t / (5 * minute)) !==
              Math.floor(lastMinute / (5 * minute))
          )
            write("nova_hours", t, { ...summarize(recent), mode });
          if (
            !lastMinute ||
            Math.floor(t / (60 * minute)) !==
              Math.floor(lastMinute / (60 * minute))
          )
            prune("nova_hours", 8640, t - day * 30);
          lastMinute = t;
        }
      }
      const eligible =
        status.auto &&
        !game &&
        idle >= 900 &&
        monitor?.isOnBatteryPower() === false &&
        !context().busy &&
        number(s.cpu) &&
        s.cpu < 20 &&
        (s.gpu == null || s.gpu < 20) &&
        (s.temp == null || s.temp < 75) &&
        (s.gpuTemp == null || s.gpuTemp < 75);
      if (task?.auto && !eligible) task.controller.abort();
      if (!task && eligible && t - lastAuto >= day) {
        lastAuto = t;
        collect(true, true).catch(() => {
          lastAuto = t - day + 60 * minute;
        });
      } else if (
        !task &&
        status.record &&
        t - lastProbe >= 120000 &&
        !context().busy &&
        (process.platform === "win32" || run !== windows.run)
      ) {
        lastProbe = t;
        collect(false).catch(() => {});
      }
    } catch {
      failure = true;
    }
  }
  function view() {
    const t = now();
    const probes = rows("nova_probes", 180, t - 6 * 60 * minute);
    const current = rows("nova_samples", 360, t - status.minutes * minute);
    const detail = rows("nova_checks", 1).at(-1);
    const changes = rows("nova_changes", 40);
    const ctx = context();
    const change = [
      ...changes,
      ...(ctx.history || [])
        .filter((e) => e.state === "done")
        .map((e) => ({ t: e.date, kind: "nova", name: e.id })),
    ].sort((a, b) => b.t - a.t)[0];
    const history = rows("nova_hours", 8640, t - day * 30);
    const idle = probes
      .filter((x) => x.idle)
      .flatMap((x) => x.processes || [])
      .sort((a, b) => b.cpu - a.cpu)
      .filter((x, i, a) => i === a.findIndex((v) => v.name === x.name))
      .slice(0, 6);
    return {
      status: { ...status, game, failure, probeError, lastAuto, busy: !!task },
      t,
      detail,
      changes,
      probe: probes.at(-1),
      pressure: pressure(probes.at(-1)?.memory),
      growth: trends(probes),
      idle,
      summary: summarize(current),
      idleStats: summarize(current.filter((x) => x.mode === "idle")),
      fans: fanStats(current),
      trend: drift(history),
      baseline: compare(history, t, change),
      marks: rows("nova_marks", 16).map((x) => ({
        reason: x.reason,
        t: x.t,
        n: x.data.length,
        ...summarize(x.data),
      })),
      sensorAt: ctx.lastSensor || null,
    };
  }
  async function request(arg) {
    if (!open) throw Error("Unsupported");
    if (arg === "scan") await collect(true);
    else if (arg === "refresh") return view();
    else if (arg === "mark") {
      if (!status.record || !incident("user", now()))
        throw Error("Unsupported");
    } else if (arg === "record" || arg === "auto") {
      status[arg] = !status[arg];
      if (arg === "record") {
        set("session", status.record);
        if (!status.record) game = false;
      }
      if (
        !status[arg] &&
        task &&
        ((arg === "record" && !task.full) || (arg === "auto" && task.auto))
      )
        task.controller.abort();
      set("status", status);
    } else if (arg === "game") game = !game;
    else if (["5", "15", "30"].includes(arg)) {
      status.minutes = Number(arg);
      set("status", status);
    } else if (arg === "clear") {
      task?.controller.abort();
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const table of tables) db.exec("DELETE FROM " + table);
        set("autoAt", 0);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      last = lastProbe = lastMinute = lastAuto = lastMark = 0;
      failure = probeError = false;
    } else if (typeof arg === "string" && /^show-\d{1,15}$/.test(arg)) {
      const t = Number(arg.slice(5));
      const mark = rows("nova_marks", 16, t).find((x) => x.t === t);
      if (!mark) throw Error("Unsupported");
      return { mark };
    } else throw Error("Unsupported");
    return view();
  }
  return {
    tick,
    request,
    close() {
      open = false;
      task?.controller.abort();
      try {
        set("session", false);
      } catch {}
    },
  };
}
module.exports = {
  createInsights,
  median,
  pressure,
  trends,
  fanStats,
  drift,
  compare,
};
