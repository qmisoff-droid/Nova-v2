const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { createFrames, analyze, executable } = require("../src/frames");
const make = (slow = 60, extra = 0) =>
  [
    "Application,ProcessID,SwapChainAddress,MsBetweenPresents,MsGPUBusy,MsCPUBusy,CPUStartQPCTime,SyncInterval,GPUPower,GPUTemperature",
    ...Array.from({ length: 3000 }, (_, i) => {
      const time = (i === 500 ? slow : i % 2 ? 10 : 12) + extra;
      return [
        "game.exe",
        6,
        "0x1",
        time,
        time * 0.95,
        3,
        i * 11,
        0,
        70,
        i < 2000 ? 65 : 75,
      ].join(",");
    }),
  ].join("\n");
test("FrameLab uses one stream, computes slow tail, spike count and aligned correlations", async () => {
  const csv = make() + "\ngame.exe,6,0x2,900,80,5,45,0,180,90";
  const r = await analyze(csv, [
    {
      q: 5500,
      top: [
        { id: 6, name: "game" },
        { id: 9, name: "sync" },
      ],
    },
    { q: 5600, top: [{ id: 9, name: "sync" }] },
  ]);
  assert.equal(r.n, 3000);
  assert.equal(r.streams, 2);
  assert.equal(r.p95, 12);
  assert.equal(r.longest, 60);
  assert.equal(r.spikes, 1);
  assert.equal(r.low01, 35.71);
  assert.equal(r.gpu, 95);
  assert.equal(r.limit, "gpu");
  assert.equal(r.targets.length, 4);
  assert.equal(r.first.temp, 65);
  assert.equal(r.last.temp, 75);
  assert.deepEqual(r.matches, [["sync", 1]]);
  assert.ok(r.graph.includes(60));
});
test("FrameLab rejects unknown, tiny and mismatched datasets and ignores missing sensors", async () => {
  await assert.rejects(analyze("FPS\n10"), /format/);
  await assert.rejects(analyze("Application,FrameTime\na,1"), /short/);
  await assert.rejects(analyze(make(), [], "other.exe"), /short/);
  const rec = await analyze(
    "Application;FrameTime\n" + '"App, Inc.exe";12,5\n'.repeat(120),
  );
  assert.equal(rec.fps, 80);
  assert.equal(rec.low01, null);
  assert.equal(rec.gpu, null);
  assert.equal(rec.temp, null);
  assert.equal(rec.limit, "short");
  assert.deepEqual(rec.targets, []);
});
test("FrameLab blocks shell arguments, untrusted capture binaries and duplicate submissions", async (t) => {
  for (const v of ["a';exit.exe", "a\n.exe", "*.exe", "a.bat", "C:/game.exe"])
    assert.equal(executable(v), false);
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "nova-test-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, "input.csv");
  await fs.writeFile(file, make());
  const opts = {
    folder,
    dialog: { showOpenDialog: async () => ({ filePaths: [file] }) },
  };
  const handle = createFrames(opts);
  assert.equal(
    (await handle({ op: "capture", name: "game.exe", seconds: 30 })).error,
    "digest",
  );
  const result = await handle({ op: "import", scene: "A", mode: "1" });
  assert.equal(result.rows.length, 1);
  assert.equal((await handle({ op: "import" })).error, "duplicate");
  assert.equal((await createFrames(opts)({ op: "list" })).rows[0].scene, "A");
  assert.deepEqual((await handle({ op: "clear" })).rows, []);
  assert.equal((await fs.stat(file)).size > 0, true);
});
test("Proof compares repeated paired modes, excludes other scenes and escapes imported names", async () => {
  const view = await fs.readFile(
    path.join(__dirname, "../ui/frames.js"),
    "utf8",
  );
  const context = vm.createContext({
    document: { addEventListener() {} },
    t: (ru, en) => en,
    esc: (s) => String(s).replaceAll("<", "&lt;"),
    row: (a, b) => a + b,
    item: (a, b) => a + b,
    section: (a, b) => a + b,
    btn: () => "",
    graph: () => "",
    time: String,
  });
  vm.runInContext(view, context);
  const base = { ...(await analyze(make())), scene: "A", mode: "<Base>" };
  const other = { ...base, mode: "Quiet", watts: 50, p99: 11 };
  const html = context.frameProof(base, [
    base,
    base,
    base,
    other,
    other,
    other,
    { ...other, mode: "Unrelated", scene: "B" },
  ]);
  assert.match(html, /Consistently lower P99/);
  assert.match(html, /FPS\/W/);
  assert.doesNotMatch(html, /<Base>|Unrelated/);
  assert.match(context.frameReport(base, [base]), /GPU constraint/);
});
test("PresentMon 2.6.1 QPC column, sync, capability guards and pressure hints", async () => {
  const body = make().replace("CPUStartQPCTime", "CPUStartQPCTimeInMs");
  const r = await analyze(body, [{ q: 5500, top: [{ id: 7, name: "cpu" }] }]);
  assert.equal(r.probeCount, 1);
  assert.equal(
    (await analyze(body.replaceAll(",0,70,", ",1,70,"))).limit,
    "cap",
  );
  assert.equal(
    (await analyze(body.replace("MsGPUBusy", "Unknown"))).limit,
    "missing",
  );
  assert.equal(
    (
      await analyze(
        body.replace("MsGPUBusy", "CPUBusy").replace("MsCPUBusy", "GPUBusy"),
      )
    ).limit,
    "cpu",
  );
});
