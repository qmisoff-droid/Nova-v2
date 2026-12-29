const test = require("node:test");
const assert = require("node:assert/strict");
const { plans, parseSettings, validatePlan, manager } = require("../src/power");
const service = require("../src/services");
const { schemes, packages } = require("../src/core");
const catalog = require("../src/catalog.json");
const id = schemes.balanced;
const text = "GUID схемы питания: " + id + "  (Сбалансированная) *";
const block =
  "GUID: " + id + "\n Alias: PROCTHROTTLEMIN\n AC: 0x00000005\n DC: 0x0000000a";
test("RU and EN powercfg preserve active GUID, names and AC/DC", () => {
  for (const line of [text, "Power Scheme GUID: " + id + " (Balanced) *"])
    assert.equal(plans(line).find((x) => x.active).id, id);
  assert.deepEqual(parseSettings(block), { min: [5, 10] });
});
test("reject invalid CPU ranges, unavailable settings and untrusted plan labels", () => {
  const source = { id, values: { min: [5, 5], max: [90, 80] } };
  for (const v of [
    { min: [0, 91] },
    { max: [101, 0] },
    { boost: [1, 1] },
    { min: ["5", 5] },
  ])
    assert.throws(() =>
      validatePlan({ base: id, name: "Gaming", values: v }, source),
    );
  assert.throws(() =>
    validatePlan({ base: id, name: "unexpected", values: {} }, source),
  );
});
test("clean up only the newly duplicated plan after failure", async () => {
  const calls = [];
  const m = manager(async (...args) => {
    calls.push(args);
    if (args[0] === "/list") return text;
    if (args[0] === "/qh") return block;
    if (args[0] === "/changename") throw Error("denied");
  });
  await assert.rejects(
    m.create({ name: "Custom", base: id, values: {} }),
    /denied/,
  );
  assert.deepEqual(calls.at(-1), ["/delete", calls[2][2]]);
  assert.notEqual(calls.at(-1)[1], id);
});
test("restricted package catalogue and verified license metadata", () => {
  for (const [id] of catalog) {
    assert.ok(require("../src/licenses.json")[id].license);
    assert.equal(packages([id], true)[0][0], "upgrade");
  }
  assert.equal(new Set(catalog.map((x) => x[0])).size, catalog.length);
  assert.deepEqual(
    service.parseApps(
      "Name    ID   Version\nSteam Valve.Steam 1.2\nX Valve.SteamBeta 5",
    ),
    { "Valve.Steam": "1.2" },
  );
  assert.throws(() => service.link("https://invalid.example"));
});
test("reject invalid update identity, revision and pending EULA", () => {
  for (const data of [
    { id, revision: 1, accepted: false },
    { id: "invalid", revision: 1, accepted: true },
    { id, revision: "1", accepted: true },
  ])
    assert.throws(() => service.updateCode(data));
  assert.match(
    service.updateCode({ id, revision: 2, accepted: true }),
    /DriverHardwareID/,
  );
});
const opts = { skip: process.platform !== "win32" };
test("native powercfg — read-only capability probe", opts, async () => {
  const plan = await service.power.inspect();
  assert.ok(plan.available.some((x) => x.id === plan.id));
  assert.ok(plan.values.display || plan.values.min, JSON.stringify(plan));
});
test("Windows inventory, health and PowerShell syntax", opts, async () => {
  const w = require("../src/windows");
  for (const name of ["updates", "offline", "devices", "health"])
    await w.run(
      "[void][scriptblock]::Create('" +
        w.script(name).replaceAll("'", "''") +
        "')",
    );
  const devices = await service.collect("devices");
  assert.ok(devices.length && Array.isArray(devices[0].ids));
  assert.ok(Array.isArray((await service.collect("health")).processes));
});
