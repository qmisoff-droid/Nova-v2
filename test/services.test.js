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
  const hetero = block.replace("MIN", "MIN1").replace("05", "09");
  assert.deepEqual(parseSettings(block + "\n" + hetero), { min: [5, 10] });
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
  const health = await service.collect("health");
  assert.ok(Array.isArray(health.processes));
  const v = health.virtualization;
  assert.ok(v.processors.length);
  assert.ok([true, false, null].includes(v.hypervisor));
  assert.ok([true, false, null].includes(v.memoryIntegrity));
  assert.ok([0, 1, 2, null].includes(v.vbs));
  for (const cpu of v.processors)
    for (const key of ["extensions", "slat", "firmware"])
      assert.ok([true, false, null].includes(cpu[key]));
  if (health.pageFiles?.length)
    assert.equal(
      health.pageMB,
      health.pageFiles.reduce((sum, f) => sum + f.allocated, 0),
    );
});
test("every store entry has a verified HTTPS destination", () => {
  for (const [id] of catalog) assert.match(service.link(id), /^https:\/\//);
});
const isolated = {
  skip: process.platform !== "win32" || process.env.GITHUB_ACTIONS !== "true",
};
test(
  "temporary HKCU key restores absent DWORD and deletes its fixture",
  isolated,
  async () => {
    const w = require("../src/windows"),
      { journal } = require("../src/core");
    const key = "Software\\NOVA-CI-" + require("node:crypto").randomUUID();
    const original = w.registry.glass;
    w.registry.glass = [key, "Fixture"];
    const db = { data: [], save() {} },
      adapter = w.settings({ isPackaged: false }),
      changes = journal(adapter, db);
    try {
      assert.equal(await adapter.read("glass"), null);
      await changes.change("glass", 1, undefined, null);
      assert.equal(await adapter.read("glass"), 1);
      await changes.undo(db.data[0].uid);
      assert.equal(await adapter.read("glass"), null);
    } finally {
      w.registry.glass = original;
      await w.run(
        "[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKey('" +
          key +
          "',$false)",
      );
    }
  },
);
test(
  "clone an inactive CI plan, verify AC/DC and remove that copy only",
  isolated,
  async () => {
    const current = await service.power.inspect();
    const values = current.values.display
      ? { display: [600, 300] }
      : { min: [5, 5] };
    const id = await service.power.create({
      name: "Custom",
      base: current.id,
      values,
    });
    try {
      assert.notEqual(id, current.id);
      const check = await service.power.inspect(id);
      assert.deepEqual(
        check.values[Object.keys(values)[0]],
        Object.values(values)[0],
      );
      assert.equal(check.available.find((x) => x.active).id, current.id);
    } finally {
      if (id !== current.id)
        await require("node:util").promisify(
          require("node:child_process").execFile,
        )(service.native("powercfg.exe"), ["/delete", id]);
    }
  },
);

test("virtualization panel differentiates masked flags, unavailable readings and zero usage", () => {
  const vm = require("node:vm");
  const source = require("node:fs").readFileSync(
    require.resolve("../ui/centers.js"),
    "utf8",
  );
  const ui = {
    document: { addEventListener() {} },
    t: (_, en) => en,
    esc: String,
    na: () => "N/A",
    section: (title, body) => title + body,
    row: (k, v) => k + "=" + v + "\n",
    btn: () => "",
  };
  vm.runInNewContext(source, ui);
  const reading = {
    virtualization: {
      processors: [
        { id: "cpu0", extensions: false, firmware: null, slat: true },
      ],
      hypervisor: true,
      vbs: 1,
      memoryIntegrity: null,
    },
    pageFiles: [{ allocated: 4096, used: 0, peak: 8 }],
  };
  const text = ui.virtualizationPanels(reading);
  assert.match(text, /VT-x \/ AMD-V=Not exposed/);
  assert.match(text, /firmware=N\/A/);
  assert.match(text, /Configured, not running/);
  assert.match(text, /0 MB \/ 8 MB/);
  assert.match(text, /Memory integrity running=N\/A/);
  reading.virtualization.hypervisor = false;
  reading.virtualization.vbs = null;
  assert.match(ui.virtualizationPanels(reading), /AMD-V=No/);
  assert.match(ui.virtualizationPanels(reading), /\(VBS\)=N\/A/);
});
