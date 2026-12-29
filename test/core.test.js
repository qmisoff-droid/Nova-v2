const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  journal,
  store,
  packages,
  validate,
  profiles,
  schemes,
  sampler,
} = require("../src/core");
function fixture(initial = null) {
  const writes = [];
  const db = {
    data: [],
    save() {
      writes.push(this.data[0]?.state);
    },
  };
  const adapter = {
    value: initial,
    async read() {
      return this.value;
    },
    async write(k, v) {
      this.value = v;
    },
  };
  return { adapter, db, writes, log: journal(adapter, db) };
}
test("exact WinGet IDs from allowlist only", () => {
  assert.deepEqual(packages(["Valve.Steam"])[0].slice(0, 6), [
    "install",
    "--id",
    "Valve.Steam",
    "--exact",
    "--source",
    "winget",
  ]);
  for (const ids of [
    null,
    [],
    ["Valve.Steam", "Valve.Steam"],
    ["Valve.Steam --override"],
    ["Other"],
    ["--help"],
  ])
    assert.throws(() => packages(ids));
});
test("setting IDs and values are validated before access", () => {
  for (const data of Object.values(profiles))
    for (const [k, v] of Object.entries(data)) validate(k, v);
  for (const [k, v] of [
    ["__proto__", 1],
    ["glass", "0"],
    ["power", null],
    ["startup", null],
    ["game", -1],
    ["power", schemes.gaming + ";"],
  ])
    assert.throws(() => validate(k, v, true));
  assert.throws(() => validate("dark", null));
});
test("record before writing, restore an absent registry value exactly once", async () => {
  const { log, writes, db, adapter } = fixture();
  await log.change("glass", 1);
  assert.deepEqual(writes, ["pending", "done"]);
  const original = db.data[0];
  await log.undo(original.uid);
  assert.equal(adapter.value, null);
  assert.equal(original.state, "undone");
  assert.throws(() => log.undo(original.uid));
});
test("refuse undo after external change", async () => {
  const { log, db, adapter } = fixture();
  await log.change("game", 1);
  adapter.value = 0;
  await assert.rejects(log.undo(db.data[0].uid), /Conflict/);
  assert.equal(adapter.value, 0);
});
test("skip unchanged settings", async () => {
  const { log, db } = fixture(1);
  assert.equal(await log.change("game", 1), false);
  assert.equal(db.data.length, 0);
});
test("failed save prevents mutation", async () => {
  const { db, adapter } = fixture(1);
  // Construct a fresh journal with an unavailable storage device.
  const unavailable = journal(adapter, {
    data: db.data,
    save() {
      throw Error("disk full");
    },
  });
  await assert.rejects(unavailable.change("game", 0), /disk full/);
  assert.equal(adapter.value, 1);
  assert.equal(db.data.length, 0);
});
test("failed readback never reports success", async () => {
  const { log, db, adapter } = fixture(1);
  adapter.write = async () => {};
  await assert.rejects(log.change("glass", 0), /Verification/);
  assert.equal(db.data[0].state, "failed");
});
test("recover interrupted changes without issuing more writes", async () => {
  const { log, db, adapter } = fixture(0);
  adapter.write = async () => assert.fail();
  db.data.push(
    { id: "dark", state: "pending", value: 0, before: 1 },
    { id: "ads", state: "pending", before: 0, value: 1 },
  );
  await log.recover();
  assert.deepEqual(
    db.data.map((e) => e.state),
    ["done", "failed"],
  );
});
test("history survives reopening", async (t) => {
  const folder = fs.mkdtempSync(path.join(__dirname, "tmp-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const { adapter } = fixture(0);
  await journal(adapter, store(folder)).change("record", 1);
  const next = store(folder);
  assert.equal(next.data[0].state, "done");
  await journal(adapter, next).undo(next.data[0].uid);
  assert.equal(store(folder).data[1].state, "undone");
});
test("CPU usage uses deltas and never invents first sample", () => {
  const times = { idle: 100, user: 100 };
  const next = sampler({
    cpus: () => [{ times }],
    totalmem: () => 8,
    freemem: () => 2,
    uptime: () => 10,
    hostname: () => "test",
  });
  assert.equal(next().cpu, null);
  times.idle += 1;
  times.user += 3;
  const point = next();
  assert.equal(point.cpu, 75);
  assert.equal(point.ram, 75);
  assert.equal(next().cpu, null);
});
test("out-of-order undo cannot overwrite a later matching change", async () => {
  const { log, db } = fixture();
  await log.change("ads", 1);
  const original = db.data[0];
  await log.change("ads", 0);
  await log.change("ads", 1);
  assert.throws(() => log.undo(original.uid), /Conflict/);
});
test("a stale preview cannot overwrite an external change", async () => {
  const { log, db, adapter } = fixture(0);
  await assert.rejects(log.change("game", 1, undefined, null), /Conflict/);
  assert.equal(adapter.value, 0);
  assert.equal(db.data.length, 0);
});
