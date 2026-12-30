const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const core = require("../src/core");
const {
  createRecovery,
  privateReport,
  checkJournal,
} = require("../src/recovery");
const { rescue } = require("../src/rescue");

function fixture(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "nova-trial-"));
  const state = { game: null, glass: 1, record: 1 };
  const calls = [];
  const adapter = {
    read: async (k) => state[k],
    async write(k, v) {
      calls.push([k, v]);
      state[k] = v;
    },
  };
  const dialog = {
    showSaveDialog: async () => ({
      filePath: path.join(folder, "summary.json"),
    }),
  };
  let now = Date.now();
  const log = core.store(folder);
  const changes = core.journal(adapter, log);
  const options = {
    folder,
    adapter,
    changes,
    dialog,
    watcher: async () => null,
    getState: () => ({ history: log.data }),
    now: () => now,
  };
  const controller = createRecovery(options);
  t.after(async () => {
    await controller.close();
    controller.dispose();
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const plan = {
    changes: { game: 1, glass: 0 },
    expected: { game: null, glass: 1 },
  };
  return {
    folder,
    state,
    controller,
    options,
    log,
    plan,
    adapter,
    calls,
    advance: (n) => (now += n),
  };
}

test("trial expires, restores absent DWORD in reverse order and clears marker", async (t) => {
  const { controller, state, plan, calls, advance, folder, log } = fixture(t);
  await controller.apply({ ...plan, trial: "15" });
  assert.equal(controller.hasTrial(), true);
  assert.ok(fs.existsSync(path.join(folder, "trial.active")));
  await assert.rejects(controller.undo(log.data[0].uid), /Busy/);
  advance(899999);
  await controller.expire();
  assert.equal(state.game, 1);
  advance(1);
  await controller.expire();
  assert.deepEqual(calls, [
    ["game", 1],
    ["glass", 0],
    ["glass", 1],
    ["game", null],
  ]);
  assert.ok(!fs.existsSync(path.join(folder, "trial.active")));
  assert.ok(checkJournal(log.data));
});
test("reject non-reversible trial, unknown mode and stale baseline without writing", async (t) => {
  const { controller, plan, calls } = fixture(t);
  await assert.rejects(
    controller.apply({
      changes: { startup: 1 },
      expected: { startup: 0 },
      trial: "15",
    }),
  );
  await assert.rejects(controller.apply({ ...plan, trial: "abc" }));
  await assert.rejects(
    controller.apply({ ...plan, expected: { game: null, glass: 0 } }),
  );
  assert.equal(calls.length, 0);
});
test("a failed batch compensates completed writes and retains failure", async (t) => {
  const { controller, plan, state, adapter, log } = fixture(t);
  const write = adapter.write;
  adapter.write = async (k, v) => {
    if (k === "glass") throw Error("denied");
    await write(k, v);
  };
  await assert.rejects(controller.apply(plan), /denied/);
  assert.equal(state.game, null);
  assert.ok(log.data.some((e) => e.state === "failed"));
});
test("post-write verification failure reconciles the ambiguous row before compensating", async (t) => {
  const { controller, plan, state, adapter } = fixture(t);
  const write = adapter.write;
  adapter.write = async (k, v) => {
    await write(k, v);
    if (k === "glass" && v === 0) throw Error("timeout");
  };
  await assert.rejects(controller.apply(plan), /timeout/);
  assert.equal(state.game, null);
  assert.equal(state.glass, 1);
});
test("keep persists; manual undo skips a changed value and restores independent entries", async (t) => {
  const { controller, plan, state } = fixture(t);
  const id = await controller.apply({ ...plan, trial: "manual" });
  await controller.request({ op: "keep", id });
  await controller.close();
  assert.equal(state.game, 1);
  state.glass = null;
  const r = await controller.request({ op: "rollback", id });
  assert.equal(r.groups[0].status, "conflict");
  assert.equal(state.glass, null);
  assert.equal(state.game, null);
});
test("new process can recover a trial using only persisted journal and group metadata", async (t) => {
  const { controller, options, plan, state, folder, adapter } = fixture(t);
  await controller.apply({ ...plan, trial: "60" });
  const log2 = core.store(folder);
  const restart = createRecovery({
    ...options,
    getState: () => ({ history: log2.data }),
    changes: core.journal(adapter, log2),
  });
  try {
    await restart.resume();
    assert.equal(state.glass, 1);
    assert.equal(state.game, null);
    assert.ok(
      log2.data.filter((x) => !x.undoId).every((e) => e.state === "undone"),
    );
  } finally {
    restart.dispose();
  }
});
test("privacy only emits numeric summaries; export uses a one-time preview token", async (t) => {
  const { controller, folder, plan } = fixture(t);
  const secret = "Alice-private";
  const report = privateReport({
    inventory: { build: secret, video: [{ name: secret }], board: secret },
    latest: { host: secret, gpu: secret },
    health: { logs: [{ detail: secret }] },
    history: [{ id: secret, state: "done" }],
  });
  assert.equal(JSON.stringify(report).includes(secret), false);
  const preview = await controller.request({ op: "preview" });
  await controller.apply(plan);
  await controller.request({ op: "export", token: preview.token });
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(folder, "summary.json"), "utf8")),
    preview.data,
  );
  await assert.rejects(
    controller.request({ op: "export", token: preview.token }),
  );
});
test("native rescue refuses malformed data without rewriting or applying anything", async (t) => {
  const { folder } = fixture(t);
  const file = path.join(folder, "changes.json");
  fs.writeFileSync(file, "[bad");
  let notified = false;
  await rescue({
    folder,
    app: { getLocale: () => "en" },
    dialog: {
      showErrorBox: () => {
        notified = true;
      },
    },
  });
  assert.ok(notified);
  assert.equal(fs.readFileSync(file, "utf8"), "[bad");
});
