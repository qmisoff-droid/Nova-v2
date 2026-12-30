"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { createHash, randomUUID } = require("node:crypto");
const { run } = require("./windows");
const { setImmediate: yieldCPU } = require("node:timers/promises");
const MAX = 32 * 1024 * 1024;
// GitHub release digest, GameTechDev/PresentMon v2.6.1 x64 console.
const PM = "809c339627136cb618b1c702a330045614d90bed42a9a4c74f0d817d8142845a";
const digest = (data) => createHash("sha256").update(data).digest("hex");
const mean = (xs) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
const num = (x) =>
  /^\d+(?:\.\d+)?$/.test(x || "") && Number.isFinite(+x) ? +x : null;
const round = (x) => (x == null ? null : +x.toFixed(2));
const quant = (sorted, q) => sorted[Math.ceil(q * sorted.length) - 1];
const executable = (value) =>
  typeof value === "string" && /^[\p{L}\p{N}_. -]{1,90}\.exe$/iu.test(value);
function split(line, delim) {
  if (!line.includes('"')) return line.split(delim);
  let field = "",
    quoted = false;
  const fields = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') {
      if (quoted && line[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (line[i] === delim && !quoted) {
      fields.push(field);
      field = "";
    } else field += line[i];
  }
  if (quoted) throw Error("format");
  return [...fields, field];
}
async function analyze(csv, probes = [], target = "") {
  if (typeof csv !== "string" || Buffer.byteLength(csv) > MAX)
    throw Error("large");
  const lines = csv.trim().split(/\r?\n/, 200002);
  if (lines.length > 200001) throw Error("large");
  const delim = lines[0].includes(";") ? ";" : ",";
  if (lines[0].length > 8192) throw Error("format");
  const head = split(lines[0], delim).map((s) => s.trim().toLowerCase());
  const find = (...names) => head.findIndex((name) => names.includes(name));
  const duration = find("msbetweenpresents", "frametime"),
    app = find("application"),
    pid = find("processid"),
    chain = find("swapchainaddress");
  if (duration < 0 || app < 0) throw Error("format");
  const busy = find("msgpubusy", "gpubusy"),
    cpu = find("mscpubusy", "cpubusy"),
    sync = find("syncinterval"),
    qpc = find("cpustartqpctime", "cpustartqpctimeinms");
  const watts = find("gpupower", "gpupower(w)"),
    temp = find("gputemperature", "gputemperature(c)");
  const streams = new Map();
  let invalid = 0,
    winner;
  for (let i = 1; i < lines.length; i++) {
    if (!(i % 2048)) await yieldCPU();
    if (lines[i].length > 8192) throw Error("format");
    const cols = split(lines[i], delim).map((x) => x.trim());
    const name = path.win32.basename(cols[app] || "").slice(0, 120);
    if (target && name.toLowerCase() !== target.toLowerCase()) continue;
    const val = (k) =>
      num(delim === ";" ? cols[k]?.replace(",", ".") : cols[k]);
    const ms = val(duration);
    if (
      !name ||
      !ms ||
      ms < 0.01 ||
      ms > 60000 ||
      cols.length !== head.length
    ) {
      invalid++;
      continue;
    }
    const key = JSON.stringify([name, cols[pid], cols[chain]]);
    if (!streams.has(key)) {
      if (streams.size >= 512) throw Error("large");
      streams.set(key, { name, pid: val(pid), frames: [] });
    }
    const stream = streams.get(key);
    stream.frames.push({
      ms,
      gpu: val(busy),
      cpu: val(cpu),
      sync: val(sync),
      stamp: val(qpc),
      watts: val(watts),
      temp: val(temp),
    });
    if (!winner || winner.frames.length < stream.frames.length) winner = stream;
  }
  if (!winner || winner.frames.length < 120) throw Error("short");
  const { name, frames, pid: processId } = winner,
    n = frames.length;
  const sorted = frames.map((f) => f.ms).sort((a, b) => a - b);
  const low = (q) =>
    n * q < 1 ? null : round(1000 / mean(sorted.slice(-Math.ceil(n * q))));
  const ms = mean(sorted),
    median = quant(sorted, 0.5),
    p95 = quant(sorted, 0.95),
    p99 = quant(sorted, 0.99);
  const threshold = Math.max(2 * median, 33.33);
  const spikes = frames.filter((f) => f.ms > threshold);
  const coverage = (key) => frames.filter((f) => f[key] != null);
  const ratio = (k) =>
    coverage(k).length >= 0.8 * n
      ? round(mean(coverage(k).map((f) => Math.min(1, f[k] / f.ms))) * 100)
      : null;
  const gpu = ratio("gpu"),
    cpuRatio = ratio("cpu");
  const capped =
    coverage("sync").some((f) => f.sync > 0) || p95 / median < 1.035;
  const limit =
    n < 1000 || ms * n < 10000
      ? "short"
      : capped
        ? "cap"
        : gpu == null
          ? "missing"
          : gpu >= 90
            ? "gpu"
            : gpu < 75 && cpuRatio >= 85
              ? "cpu"
              : "unknown";
  const measured = (Array.isArray(probes) ? probes : []).filter(
    (s) =>
      frames[0].stamp != null &&
      s.q >= frames[0].stamp &&
      s.q <= frames.at(-1).stamp,
  );
  const matches = new Map();
  for (const f of spikes) {
    if (f.stamp == null) continue;
    const window = measured.filter((s) => Math.abs(s.q - f.stamp) <= 1000);
    const names = new Set(
      window
        .flatMap((s) => s.top || [])
        .filter(
          (p) =>
            p.id !== processId &&
            p.name.toLowerCase() + ".exe" !== name.toLowerCase(),
        )
        .map((p) => p.name),
    );
    for (const key of names) matches.set(key, 1 + (matches.get(key) || 0));
  }
  const readMetric = (key, values, observations) => {
    const valid = (x) =>
      Number.isFinite(x) && x > 0 && x <= (key === "temp" ? 150 : 2000);
    const rows = values.map((f) => f[key]).filter(valid);
    if (rows.length >= values.length * 0.8) return round(mean(rows));
    const observed = observations.map((s) => s[key]).filter(valid);
    return observed.length >= 3 ? round(mean(observed)) : null;
  };
  function period(fr, pr) {
    return {
      fps: round(1000 / mean(fr.map((x) => x.ms))),
      temp: readMetric("temp", fr, pr),
      watts: readMetric("watts", fr, pr),
    };
  }
  const quarter = Math.floor(n / 4);
  const graph = [];
  const stride = Math.ceil(n / 180);
  for (let i = 0; i < n; i += stride)
    graph.push(
      round(Math.max(...frames.slice(i, i + stride).map((x) => x.ms))),
    );
  return {
    name,
    n,
    streams: streams.size,
    invalid,
    metric: head[duration],
    seconds: round((n * ms) / 1000),
    ...period(frames, measured),
    first: period(
      frames.slice(0, quarter),
      measured.slice(0, Math.floor(measured.length / 4)),
    ),
    last: period(
      frames.slice(-quarter),
      measured.slice(Math.ceil(measured.length * 0.75)),
    ),
    low1: low(0.01),
    low01: low(0.001),
    p95: round(p95),
    p99: round(p99),
    longest: round(sorted.at(-1)),
    threshold: round(threshold),
    spikes: spikes.length,
    graph,
    gpu,
    cpu: cpuRatio,
    limit,
    probeCount: measured.length,
    matches: [...matches].sort((a, b) => b[1] - a[1]).slice(0, 8),
    targets:
      n >= 1000 && ms * n >= 10000 && p95 <= 100 && p95 >= 1
        ? [0.99, 0.95, 0.9, 0.8].map((q) => Math.floor((1000 / p95) * q))
        : [],
    hash: digest(JSON.stringify([name, frames.map((f) => f.ms)])),
  };
}
// QueryPerformanceCounter alignment uses the same units as --qpc_time_ms.
// No process handles, window hooks, elevated restarts or game modifications.
function observe(seconds, signal) {
  return run(
    `
 $ErrorActionPreference='SilentlyContinue'
 $watch=[Diagnostics.Stopwatch]::StartNew()
 $provider=Get-CimInstance -Namespace root -ClassName __Namespace | Where-Object Name -eq LibreHardwareMonitor
 $list=@(while ($watch.Elapsed.TotalSeconds -lt ${seconds}) {
   $top=@(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.IDProcess -gt 0 -and $_.PercentProcessorTime -ge (5*[Environment]::ProcessorCount) } | Sort-Object PercentProcessorTime -Descending | Select-Object -First 6 @{N='id';E={$_.IDProcess}},@{N='name';E={($_.Name -replace '#[0-9]+$','')}})
   $q=[Diagnostics.Stopwatch]::GetTimestamp()*1000.0/[Diagnostics.Stopwatch]::Frequency
   $temp=$null;$watts=$null
   if($provider) {
     $s=@(Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -Filter "Name='GPU Core' OR Name='GPU Package' OR Name='GPU Power'")
     $t=@($s|Where-Object {$_.Name -eq 'GPU Core' -and $_.SensorType -eq 'Temperature'})
     $p=@($s|Where-Object {$_.SensorType -eq 'Power' -and $_.Name -ne 'GPU Core'})
     if($t.Count -eq 1){$temp=$t[0].Value}
     if($p.Count -eq 1){$watts=$p[0].Value}
   }
   [pscustomobject]@{q=$q;top=$top;temp=$temp;watts=$watts}
   Start-Sleep -Milliseconds 900
 })
 ConvertTo-Json -InputObject $list -Depth 5 -Compress`,
    { signal, timeout: (seconds + 8) * 1000 },
  )
    .then(JSON.parse)
    .catch(() => []);
}
async function readBounded(file, limit) {
  const h = await fs.open(file, "r");
  try {
    const info = await h.stat();
    if (!info.isFile() || info.size > limit) throw Error("large");
    const data = Buffer.alloc(info.size);
    let count = 0;
    while (count < data.length) {
      const result = await h.read(data, count, data.length - count, count);
      if (!result.bytesRead) throw Error("format");
      count += result.bytesRead;
    }
    return data;
  } finally {
    await h.close();
  }
}
async function capture(file, name, seconds, signal) {
  if (!executable(name) || ![30, 60, 120].includes(seconds))
    throw Error("name");
  const data = await readBounded(file, 2 * 1024 * 1024);
  if (digest(data) !== PM) throw Error("digest");
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "nova-pm-"));
  const ac = new AbortController();
  try {
    const exe = path.join(tmp, "PresentMon.exe");
    await fs.writeFile(exe, data, { flag: "wx", mode: 0o700 });
    const probes = observe(seconds, ac.signal);
    const { stdout } = await promisify(execFile)(
      exe,
      [
        "--process_name",
        name,
        "--timed",
        String(seconds),
        "--terminate_after_timed",
        "--session_name",
        "nova-" + randomUUID(),
        "--no_console_stats",
        "--output_stdout",
        "--no_track_input",
        "--qpc_time_ms",
      ],
      {
        windowsHide: true,
        cwd: tmp,
        signal,
        maxBuffer: MAX,
        timeout: (seconds + 15) * 1000,
      },
    ).catch(() => {
      throw Error("capture");
    });
    return await analyze(stdout, await probes, name);
  } finally {
    ac.abort();
    await fs
      .rm(tmp, { recursive: true, force: true, maxRetries: 3 })
      .catch(() => {});
  }
}
function watchLaunch(name, signal) {
  if (!executable(name)) throw Error("name");
  // Executable names validated against an allowlist; observe an independently launched application.
  return run(
    `
 $name='${name.slice(0, -4)}'
 if(Get-Process -Name $name -ErrorAction SilentlyContinue){throw 'already running'}
 $clock=[Diagnostics.Stopwatch]::StartNew()
 $p=$null
 while($clock.Elapsed.TotalSeconds -lt 90 -and !$p){
   $p=Get-Process -Name $name -ErrorAction SilentlyContinue | Select-Object -First 1
   if(!$p){Start-Sleep -Milliseconds 250}
 }
 if(!$p){throw 'no process'}
 $start=$p.StartTime.ToUniversalTime()
 $window=$null;$reads=@();$peak=0
 while(!$p.HasExited -and ([datetime]::UtcNow-$start).TotalSeconds -lt 90){
   $p.Refresh()
   $peak=[math]::Max([long]$peak,$p.WorkingSet64)
   if(!$window -and $p.MainWindowHandle -ne [IntPtr]::Zero){$window=[math]::Round(([datetime]::UtcNow-$start).TotalMilliseconds)}
   $io=Get-CimInstance Win32_Process -Filter "ProcessId=$($p.Id)" -ErrorAction SilentlyContinue
   if($io){$reads+=[long]$io.ReadTransferCount}
   if($window){break}
   Start-Sleep -Milliseconds 350
 }
 [pscustomobject]@{started=([DateTimeOffset]$start).ToUnixTimeMilliseconds();window=$window;peak=$peak;reads=$(if($reads.Count){$reads[-1]}else{$null})}|ConvertTo-Json -Compress`,
    { timeout: 185000, signal },
  )
    .then(JSON.parse)
    .then((r) => ({ name, ...r }));
}
function createFrames({ folder, dialog, win }) {
  const file = path.join(folder, "framelab-v1.json");
  let busy = false,
    monitor,
    launch;
  async function history() {
    try {
      const rows = JSON.parse(
        (await readBounded(file, 2 * 1024 * 1024)).toString(),
        (_key, value) => {
          if (typeof value === "string" && /[<>]/.test(value))
            return value.replaceAll("<", "‹").replaceAll(">", "›");
          return value;
        },
      );
      if (
        !Array.isArray(rows) ||
        rows.some(
          (x) =>
            !x ||
            !Array.isArray(x.graph) ||
            !Array.isArray(x.matches) ||
            !x.first ||
            !x.last ||
            !Array.isArray(x.targets) ||
            typeof x.name !== "string",
        )
      )
        throw Error("history");
      return rows.slice(0, 40);
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw Error("history");
    }
  }
  async function save(rows) {
    const tmp = file + ".tmp-" + randomUUID();
    await fs.writeFile(tmp, JSON.stringify(rows), { flag: "wx", mode: 0o600 });
    try {
      await fs.rename(tmp, file);
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {});
    }
  }
  const lifetime = new AbortController();
  async function handle(arg = {}) {
    if (busy) return { error: "busy" };
    busy = true;
    try {
      if (arg.op === "cancelLaunch") {
        monitor?.abort();
        monitor = null;
        launch = null;
        return { launch: null };
      }
      if (arg.op === "watch") {
        if (monitor) return { error: "busy" };
        if (!executable(arg.name)) return { error: "name" };
        const ctrl = new AbortController();
        monitor = ctrl;
        launch = { watch: true, name: arg.name };
        watchLaunch(arg.name, ctrl.signal)
          .then((result) => {
            if (ctrl === monitor) launch = { ...result, ready: launch.ready };
          })
          .catch(() => {
            if (ctrl === monitor) launch = { error: true };
          })
          .finally(() => {
            if (ctrl === monitor) monitor = null;
          });
        return { launch };
      }
      if (arg.op === "ready" || arg.op === "status") {
        if (arg.op === "ready" && launch && !launch.error && !launch.ready)
          launch.ready = Date.now();
        return { launch };
      }
      if (arg.op === "clear") {
        await save([]);
        return { rows: [] };
      }
      const rows = await history();
      if (arg.op === "list") return { rows };
      if (!["import", "capture"].includes(arg.op)) return { error: "format" };
      const live = arg.op === "capture";
      if (live && !executable(arg.name)) return { error: "name" };
      const { filePaths } = await dialog.showOpenDialog(win, {
        title: live ? "PresentMon-2.6.1-x64.exe" : "PresentMon CSV",
        filters: [{ name: "PresentMon", extensions: [live ? "exe" : "csv"] }],
        properties: ["openFile"],
      });
      if (!filePaths?.length) return { cancelled: true };
      const session = live
        ? await capture(filePaths[0], arg.name, arg.seconds, lifetime.signal)
        : await analyze(
            (await readBounded(filePaths[0], MAX)).toString("utf8"),
            [],
            arg.name || "",
          );
      if (rows.some((r) => r.hash === session.hash))
        return { error: "duplicate" };
      const clean = (x) =>
        String(x || "")
          .replace(/[\x00-\x1f]/g, "")
          .trim()
          .slice(0, 60);
      rows.unshift({
        ...session,
        date: Date.now(),
        scene: clean(arg.scene),
        mode: clean(arg.mode),
        live,
      });
      rows.splice(40);
      await save(rows);
      return { rows };
    } catch (e) {
      return {
        error: [
          "large",
          "format",
          "name",
          "short",
          "history",
          "digest",
          "capture",
        ].includes(e.message)
          ? e.message
          : "io",
      };
    } finally {
      busy = false;
    }
  }
  handle.close = () => {
    monitor?.abort();
    lifetime.abort();
  };
  return handle;
}
module.exports = { createFrames, analyze, executable };
