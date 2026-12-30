"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const {
  createInsights,
  median,
  pressure,
  trends,
  fanStats,
  drift,
  compare,
} = require("../src/insights");
const day = 86400000,
  GiB = 2 ** 30,
  epoch = 1770000000000;
const clock = (start = epoch) => ({
  t: start,
  advance(ms) {
    this.t += ms;
  },
});
const power = { getSystemIdleTime: () => 1200, isOnBatteryPower: () => false };
function rig(extra = {}) {
  const db = new DatabaseSync(":memory:");
  const c = clock();
  const options = {
    db,
    power,
    now: () => c.t,
    run: async () =>
      JSON.stringify({
        processes: [],
        disks: [],
        memory: { available: 1024, commit: 2, limit: 10 },
      }),
    ...extra,
  };
  const svc = createInsights(options);
  const tick = (cpu = 10) =>
    svc.tick({
      time: c.t,
      cpu,
      ram: 30,
      temp: 50,
      host: "EXCLUDED",
      space: { free: 100 * GiB },
    });
  return { db, c, svc, tick, options };
}
test("No history by default; ring contains at most 5 min in a 5 min incident; no hostnames", async () => {
  const { db, c, svc, tick } = rig();
  tick();
  assert.equal((await svc.request("refresh")).summary.n, 0);
  await svc.request("record");
  await svc.request("5");
  for (let i = 0; i < 380; i++) {
    tick();
    c.advance(5000);
  }
  const marked = await svc.request("mark");
  const { mark } = await svc.request("show-" + marked.marks.at(-1).t);
  assert.equal(mark.data.length, 60);
  assert.ok(!JSON.stringify(mark).includes("EXCLUDED"));
  assert.equal(mark.reason, "user");
  assert.ok(
    db.prepare("SELECT count(*) AS n FROM nova_samples").get().n <= 372,
  );
  await assert.rejects(svc.request("show-1;DROP"), /Unsupported/);
  const cleared = await svc.request("clear");
  assert.equal(cleared.marks.length, 0);
  assert.equal(cleared.summary.n, 0);
  svc.close();
  db.close();
});
test("Reopen after unclean exit recovers one bounded incident; clean exit never duplicates it", async () => {
  const { svc, tick, options, db } = rig();
  await svc.request("record");
  tick();
  const second = createInsights(options);
  const marks = (await second.request("refresh")).marks;
  assert.equal(marks.length, 1);
  assert.equal(marks[0].reason, "ended");
  second.close();
  const third = createInsights(options);
  assert.equal((await third.request("refresh")).marks.length, 1);
  third.close();
  svc.close();
  db.close();
});
test("Memory distinguishes missing values and high commit from active paging", () => {
  assert.equal(pressure({ commit: 1, limit: 0 }), null);
  assert.deepEqual(
    pressure({ commit: 90, limit: 100, available: 1024, outPerSec: 5 }),
    { ratio: 0.9, high: true, paging: false },
  );
  assert.equal(
    pressure({ commit: 1, limit: 2, available: 128, outPerSec: 2 }).paging,
    true,
  );
  assert.equal(median([null, 2, undefined, 4]), 3);
});
test("Process private bytes are grouped by start time as well as PID", () => {
  const probes = Array.from({ length: 6 }, (_, i) => ({
    t: epoch + i * 120000,
    processes: [{ id: 2, start: "one", name: "app", bytes: i * 10 * 2 ** 20 }],
  }));
  assert.equal(trends(probes)[0].rate, 300);
  probes.at(-1).processes[0].start = "two";
  assert.deepEqual(trends(probes), []);
});
test("Fan jumps require adjacent observations, thermal matches do not assert causes", () => {
  const rows = [700, 1200, 0, 500].map((v, i) => ({
    time: epoch + (i === 3 ? 90000 : i * 5000),
    temp: i * 4,
    fans: [{ Identifier: "CPU1", Name: "Fan", Value: v }],
  }));
  const stats = fanStats(rows)[0];
  assert.equal(stats.jumps, 2);
  assert.equal(stats.cycles, 1);
  assert.equal(stats.stops, 1);
  assert.equal(stats.hot, 2);
});
test("Disk projections require multiple days, baselines separate idle and active load", () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({
    t: epoch + i * day,
    mode: "active",
    free: (100 - i * 2) * GiB,
    cpu: 10,
  }));
  assert.equal(drift(rows.slice(0, 2)), null);
  assert.equal(drift(rows).eta, 35);
  const result = compare(
    [...rows, { t: epoch, mode: "idle", cpu: 90 }, rows.at(-1)],
    epoch + 5 * day,
    { t: epoch + 2 * day },
  );
  assert.equal(result.normal.cpu, 10);
  assert.equal(result.change.before.n, 2);
});
test("Scheduled checks require idle AC and are recorded only once a day", async () => {
  let calls = 0,
    idle = 0,
    battery = true;
  const { db, c, svc, tick } = rig({
    power: { getSystemIdleTime: () => idle, isOnBatteryPower: () => battery },
    run: async (code) => {
      calls++;
      assert.ok(code.startsWith("$full=$true"));
      return JSON.stringify({
        updates: [{ t: c.t, name: "KB1" }],
        processes: [],
      });
    },
  });
  await svc.request("auto");
  tick();
  idle = 1000;
  c.advance(5000);
  tick();
  assert.equal(calls, 0);
  battery = false;
  c.advance(5000);
  tick();
  await new Promise((r) => setImmediate(r));
  c.advance(5000);
  tick();
  assert.equal(calls, 1);
  assert.equal((await svc.request("refresh")).changes[0].name, "KB1");
  svc.close();
  db.close();
});
test("Automatic scan aborts on resumed input, cleared data stays deleted", async () => {
  let idle = 1200,
    finish,
    signal;
  const { db, c, svc, tick } = rig({
    power: { ...power, getSystemIdleTime: () => idle },
    run: (_, opts) =>
      new Promise((resolve) => {
        finish = resolve;
        signal = opts.signal;
      }),
  });
  await svc.request("auto");
  tick();
  idle = 1;
  c.advance(5000);
  tick();
  assert.equal(signal.aborted, true);
  await svc.request("clear");
  finish("{}");
  await new Promise((r) => setImmediate(r));
  assert.equal((await svc.request("refresh")).detail, undefined);
  svc.close();
  db.close();
});
test(
  "Windows probe runs read-only and returns structured arrays",
  { skip: process.platform !== "win32" },
  async () => {
    const { db, svc } = rig({ run: require("../src/windows").run });
    const result = await svc.request("scan");
    for (const key of ["boots", "displays", "errors", "updates", "wakes"])
      assert.ok(Array.isArray(result.detail[key]), key);
    assert.ok(Array.isArray(result.probe.disks));
    svc.close();
    db.close();
  },
);
