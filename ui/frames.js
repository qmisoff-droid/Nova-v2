// Display only measured records. Metadata are user-supplied experimental controls.
const frameState = {
  rows: [],
  index: 0,
  tab: "capture",
  name: "",
  mode: "",
  scene: "",
  seconds: 60,
  busy: false,
  launch: null,
  loaded: false,
};
document.addEventListener("input", (e) => {
  const id = e.target.id;
  if (["fl-name", "fl-mode", "fl-scene", "fl-seconds"].includes(id))
    frameState[id.slice(3)] = e.target.value;
});
function framePlot(values) {
  if (!values.length) return "";
  const max = Math.max(1, ...values);
  const pts = values
    .map((v, i) =>
      [(i * 800) / Math.max(1, values.length - 1), 108 - (100 * v) / max].join(
        ",",
      ),
    )
    .join(" ");
  return `<svg role="img" aria-label="${t("Пики времени кадра", "Frame time peaks")}" viewBox="0 0 800 115" width="100%" style="max-height:160px"><path stroke="var(--line)" d="M0 8H800 M0 58H800 M0 108H800"/><polygon fill="var(--glass)" points="0,108 ${pts} 800,108"/><polyline stroke="var(--pink)" fill="none" stroke-width="2" points="${pts}"/></svg>`;
}
function frameProof(r, rows) {
  const title = t("Сравнение режимов", "Compare modes");
  if (!r?.scene || !r.mode)
    return section(
      title,
      `<p>${t("Перед записью укажите одинаковую сцену и разные названия режимов. Меняйте только один параметр, прогрейте ПК и повторите каждый режим минимум трижды.", "Name the same scene and label each mode before recording. Warm up the PC, change one setting and repeat each mode at least three times.")}</p>`,
      "Gauge",
    );
  const group = new Map();
  for (const x of rows) {
    if (
      x.name !== r.name ||
      x.scene !== r.scene ||
      x.metric !== r.metric ||
      !x.mode ||
      Math.abs(x.seconds / r.seconds - 1) > 0.1 ||
      x.seconds < 20 ||
      x.invalid > x.n * 0.01
    )
      continue;
    if (!group.has(x.mode)) group.set(x.mode, []);
    group.get(x.mode).push(x);
  }
  const med = (rs, k) => {
    const a = rs
      .map((x) => x[k])
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    return a.length === rs.length
      ? (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2
      : null;
  };
  const modes = [...group].map(([mode, list]) => ({
    mode,
    list,
    fps: med(list, "fps"),
    low: med(list, "low1"),
    p99: med(list, "p99"),
    watts: med(list, "watts"),
    temp: med(list, "temp"),
  }));
  const ref = modes.find((m) => m.mode === r.mode);
  const compare = modes.filter((m) => m !== ref);
  const enough = ref && compare.length;
  const diff = (a, b) => (a && b ? ((b / a - 1) * 100).toFixed(1) + "%" : "—");
  let html = `<p>${esc(r.name)} · ${esc(r.scene)} · ${t("База", "Baseline")} ${esc(r.mode)} · ${t("Медианы, длительность ±10%, от 20 с. Сверьте сцену, лимит FPS, разрешение и железо вручную.", "Medians, duration ±10%, at least 20s. Verify scene, FPS cap, resolution and hardware manually.")}</p>`;
  if (ref)
    html += row(
      esc(ref.mode) + " ×" + ref.list.length,
      ref.fps.toFixed(1) + " FPS · P99 " + ref.p99.toFixed(2) + " ms",
    );
  if (!enough)
    html +=
      "<p>" +
      t(
        "Нужны записи ещё одного режима с тем же приложением, сценой и метрикой. Допустимо до 1% некорректных строк.",
        "Record another mode for the same application, scene and metric. Up to 1% invalid rows are allowed.",
      ) +
      "</p>";
  for (const m of compare) {
    const repeats = m.list.length >= 3 && ref.list.length >= 3;
    const band = (l, f) => f(...l.map((x) => x.p99));
    const verdict = !repeats
      ? t("Мало повторов", "Too few runs")
      : band(m.list, Math.max) < band(ref.list, Math.min) * 0.97
        ? t("P99 стабильно ниже", "Consistently lower P99")
        : band(m.list, Math.min) > band(ref.list, Math.max) * 1.03
          ? t("P99 стабильно выше", "Consistently higher P99")
          : t("Различие P99 неубедительно", "Inconclusive P99 difference");
    html += item(
      esc(m.mode) + " ×" + m.list.length + " · " + verdict,
      "FPS " +
        diff(ref.fps, m.fps) +
        " · 1% low " +
        diff(ref.low, m.low) +
        " · P99 " +
        diff(ref.p99, m.p99) +
        " · W " +
        diff(ref.watts, m.watts) +
        (m.temp && ref.temp
          ? " · Δ " + (m.temp - ref.temp).toFixed(1) + " °C"
          : ""),
    );
  }
  const candidates = modes.filter(
    (m) =>
      m.list.length >= 3 &&
      m.watts &&
      m.temp &&
      m.list.every((x) => x.seconds >= 30),
  );
  const bestFps = Math.max(...candidates.map((x) => x.fps)),
    bestP99 = Math.min(...candidates.map((x) => x.p99));
  const sweet = candidates
    .filter((m) => m.fps >= bestFps * 0.95 && m.p99 <= bestP99 * 1.1)
    .sort((a, b) => a.watts - b.watts || a.temp - b.temp)[0];
  return (
    section(
      "NOVA Proof",
      html +
        "<p>" +
        t(
          "Сравниваем диапазоны P99 с запасом 3%. Связь с изменением требует контрольного повторения.",
          "P99 ranges are compared with a 3% margin. Repeat the baseline to check attribution.",
        ) +
        "</p>",
      "Gauge",
    ) +
    section(
      "Sweet Spot",
      item(
        candidates.length >= 2 && sweet
          ? esc(sweet.mode) +
              " · " +
              (sweet.fps / sweet.watts).toFixed(2) +
              " FPS/W · " +
              sweet.temp.toFixed(1) +
              " °C"
          : t("Нет подходящей пары режимов", "No eligible pair of modes"),
        t(
          "Для двух режимов нужно по 3 записи от 30 с с температурой и мощностью GPU. Среди режимов в пределах 5% лучшего FPS и 10% лучшего P99 выбирается минимальная мощность GPU. Проверьте источник датчиков. Шум не измеряется.",
          "Two modes need 3 runs each of ≥30 s with GPU temperature and power. Select the least GPU power within 5% of best FPS and 10% of best P99. Verify sensor source. Noise is not measured.",
        ),
        btn("go:power", t("Питание", "Power"), "Zap"),
      ),
      "Leaf",
    )
  );
}
function frameReport(r, rows) {
  const val = (x, s = "") => (x == null ? "—" : x + s);
  const lim = {
    gpu: t(
      "Вероятно, нагрузка на GPU. Повторите с меньшим разрешением.",
      "Possible GPU constraint. Repeat at lower resolution.",
    ),
    cpu: t(
      "Возможно, работа приложения на CPU. Сравните более простую сцену.",
      "Possible CPU-side work. Compare a simpler scene.",
    ),
    short: t(
      "Нужно от 1000 кадров и 10 с.",
      "At least 1000 frames and 10 s required.",
    ),
    cap: t(
      "Синхронизация или ровный ритм кадров. Проверьте ограничитель.",
      "Sync or very regular pacing. Check the FPS cap.",
    ),
    missing: t(
      "Нет надёжных данных GPU Busy.",
      "GPU Busy coverage is insufficient.",
    ),
    unknown: t("Нет однозначного ограничения.", "No clear constraint."),
  };
  const period = (m) =>
    m.fps + " FPS · " + val(m.temp, " °C") + " · " + val(m.watts, " W");
  const similar = rows.filter(
    (x) =>
      x.name === r.name &&
      x.scene === r.scene &&
      x.seconds >= 20 &&
      x.metric === r.metric,
  );
  const gpuRuns = similar.filter((x) => x.limit === "gpu").length;
  return (
    section(
      esc(r.name) + " · " + r.fps + " FPS",
      `<p>${r.n} · ${r.seconds} s · ${esc(r.metric)} · ${t("Выбран самый длинный по числу кадров поток из", "Largest frame stream of")} ${r.streams} · ${t("Пропущено строк", "Skipped rows")} ${r.invalid}</p>` +
        framePlot(r.graph) +
        row("1% / 0.1% low", val(r.low1) + " / " + val(r.low01) + " FPS") +
        row("P95 / P99", r.p95 + " / " + r.p99 + " ms") +
        row(t("Пик", "Peak"), r.longest + " ms") +
        row(
          t("Длинные кадры", "Slow frames") + " > " + r.threshold + " ms",
          String(r.spikes),
        ) +
        "<p>" +
        t(
          "График показывает пики по группам кадров. Это интервалы приложения, а не физическая задержка монитора.",
          "Graph shows maxima by frame group. These are application intervals, not physical monitor latency.",
        ) +
        "</p>",
      "Activity",
    ) +
    section(
      "Bottleneck",
      row("GPU / CPU busy ÷ Δt", val(r.gpu, "%") + " / " + val(r.cpu, "%")) +
        item(
          lim[r.limit],
          t(
            "Гипотеза по времени работы на кадр. Проценты не равны общей загрузке.",
            "Hypothesis from busy time per frame. Ratios are not total utilisation.",
          ),
        ) +
        item(
          "Upgrade Advisor",
          similar.length >= 3 && r.scene && gpuRuns / similar.length >= 0.8
            ? t(
                "Повторяется нагрузка GPU. До покупки сравните те же сцены в меньшем разрешении.",
                "Repeated GPU pressure. Compare the same scenes at lower resolution before buying.",
              )
            : t(
                "Мало свидетельств для апгрейда. Сравните минимум три записи одной сцены по 20 с.",
                "Insufficient evidence for an upgrade. Compare ≥3 recordings of one scene, 20 s each.",
              ),
        ),
      "CircuitBoard",
    ) +
    section(
      "Frame Target",
      (r.targets.length
        ? ["Competitive", "Stable", "Silent", "Efficiency"]
            .map((k, i) => row(k, r.targets[i] + " FPS"))
            .join("")
        : "") +
        "<p>" +
        t(
          "Пробные лимиты от P95 для ручной проверки в игре. От 1000 кадров и 10 с. Задержка и шум требуют отдельных замеров.",
          "Trial caps from P95 for manual testing in-game. Requires 1000 frames and 10 s. Latency and noise require separate measurements.",
        ) +
        "</p>",
      "Gauge",
    ) +
    section(
      "Background Inspector",
      r.probeCount
        ? row(t("Замеров", "Samples"), String(r.probeCount)) +
            r.matches
              .map(([name, count]) => row(esc(name), String(count)))
              .join("") +
            "<p>" +
            t(
              "Совпадения длинных кадров с нагрузкой процесса от 5% CPU в окне ±1 с. Совпадение не доказывает причину.",
              "Slow frames coinciding with ≥5% process CPU within ±1 s. Correlation is not causation.",
            ) +
            "</p>"
        : "<p>" +
            t(
              "Нужна запись из NOVA с доступными счётчиками процессов и метками QPC.",
              "Requires a NOVA capture with process counters and QPC timestamps.",
            ) +
            "</p>",
      "Layers",
    ) +
    section(
      "Thermal Timeline",
      row(t("Первые 25% кадров", "First 25% of frames"), period(r.first)) +
        row(t("Последние 25% кадров", "Last 25% of frames"), period(r.last)) +
        "<p>" +
        t(
          "Прочерк означает отсутствие данных GPU из CSV или LibreHardwareMonitor. Сравнивайте одинаковую нагрузку. На ПК с несколькими GPU проверьте соответствие датчиков.",
          "Dashes indicate missing GPU data from CSV or LibreHardwareMonitor. Match workloads and verify sensor mapping on multi-GPU PCs.",
        ) +
        "</p>",
      "Thermometer",
    )
  );
}
function framesView() {
  const f = frameState,
    r = f.rows[f.index],
    l = f.launch;
  const field = (id, label, prompt) =>
    `<label style="display:grid;gap:6px;min-width:0">${label}<input style="width:100%;padding:10px;color:var(--fg);background:var(--soft);border:1px solid var(--edge);border-radius:8px" id="fl-${id}" maxlength="60" placeholder="${prompt}" value="${esc(f[id])}"></label>`;
  const b = (key, label, ico = "", style = "") =>
    btn("frame:" + key, label, ico, style, f.busy);
  const tabs = [
    ["capture", t("Запись", "Capture")],
    ["history", t("Сеансы", "Sessions")],
    ["proof", "NOVA Proof"],
    ["launch", t("Запуск", "Launch")],
  ];
  const nav =
    '<div class="choices wrap">' +
    tabs
      .map(([k, label]) =>
        b("tab-" + k, label, "", f.tab === k ? "selected" : ""),
      )
      .join("") +
    "</div>";
  const name = field("name", t("Процесс (.exe)", "Process (.exe)"), "cs2.exe");
  let body = "";
  if (f.tab === "capture") {
    body = section(
      t("Запись кадров", "Record frames"),
      '<div style="display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">' +
        name +
        field(
          "scene",
          t("Сцена и разрешение", "Scene and resolution"),
          "Mirage · 1080p",
        ) +
        field("mode", t("Режим", "Mode"), "Balanced") +
        '<label style="display:grid">' +
        t("Время, с", "Duration, s") +
        '<select id="fl-seconds">' +
        [30, 60, 120]
          .map(
            (s) =>
              "<option " +
              (+f.seconds === s ? "selected" : "") +
              ">" +
              s +
              "</option>",
          )
          .join("") +
        "</select></label></div>" +
        item(
          "PresentMon 2.6.1 x64",
          t(
            "Запустите игру, укажите процесс и выберите официальный консольный EXE. Проверим SHA-256. Временно измеряем активные процессы. До 40 отчётов сохраняются локально.",
            "Start the game, enter its process and select the official console EXE. SHA-256 is verified. Active processes are sampled temporarily. Up to 40 reports are stored locally.",
          ),
          b("capture", t("Записать", "Record"), "Activity", "primary"),
        ) +
        item(
          "PresentMon CSV",
          t(
            "До 32 МиБ и 200 000 строк. Оставьте процесс пустым для выбора самого длинного потока.",
            "Up to 32 MiB and 200,000 rows. Leave process blank to select the longest stream.",
          ),
          b("import", t("Импорт", "Import"), "Upload"),
        ),
      "Gamepad2",
    );
  } else if (f.tab === "launch") {
    body = section(
      "Launch Analyzer",
      name +
        item(
          t("Измерить следующий запуск", "Measure next launch"),
          t(
            "Закройте программу, начните наблюдение и запустите её сами в течение 90 с. Окно определяется опросом. По готовности нажмите кнопку вручную.",
            "Close the app, start watching, then launch it manually within 90 s. Window detection uses polling. Mark readiness manually.",
          ),
          (l?.watch
            ? b("cancelLaunch", t("Остановить", "Stop"))
            : b("watch", t("Наблюдать", "Watch"), "Activity", "primary")) +
            (l && !l.error && !l.ready
              ? b("ready", t("Готово к работе", "Ready now"))
              : "") +
            (l?.watch
              ? b("status", t("Обновить", "Refresh"), "RefreshCw")
              : ""),
        ) +
        (!l
          ? ""
          : l.error
            ? "<p>" +
              t(
                "Процесс уже работает, недоступен или не появился за 90 с.",
                "Process already running, inaccessible or not detected within 90 s.",
              ) +
              "</p>"
            : l.watch
              ? badge(
                  l.ready
                    ? t(
                        "Отметка сохранена. Обновите результат.",
                        "Marked. Refresh for results.",
                      )
                    : t("Наблюдение активно", "Watching"),
                )
              : row(
                  esc(l.name) + " · " + t("Окно", "Window"),
                  l.window ? l.window + " ms" : "—",
                ) +
                row(
                  t("До готовности", "Until ready"),
                  l.ready >= l.started ? l.ready - l.started + " ms" : "—",
                ) +
                row(
                  t("Пиковый рабочий набор", "Peak working set"),
                  gb(l.peak, 2),
                ) +
                row(
                  t(
                    "Ввод-вывод чтения, все устройства",
                    "Read I/O, all devices",
                  ),
                  gb(l.reads, 3),
                )),
      "Clock3",
    );
  } else {
    body = section(
      t("Выберите базовый сеанс", "Select baseline session"),
      '<div class="choices wrap">' +
        b("list", t("Загрузить историю", "Load history"), "History") +
        b("reset", t("Удалить отчёты", "Clear reports"), "Trash2") +
        "</div>" +
        (f.rows.length
          ? '<select aria-label="Session" style="width:100%;margin-top:12px" id="fl-session">' +
            f.rows
              .map(
                (v, i) =>
                  `<option value="${i}" ${i === f.index ? "selected" : ""}>${esc([time(v.date), v.name, v.scene, v.mode, v.fps + " FPS"].filter(Boolean).join(" · "))}</option>`,
              )
              .join("") +
            "</select>"
          : "<p>" +
            t(
              "Запишите сеанс или загрузите сохранённые результаты.",
              "Record a session or load saved results.",
            ) +
            "</p>"),
      "History",
    );
  }
  if (f.busy)
    body +=
      '<p role="status">' +
      t(
        "Выполняется измерение или чтение данных…",
        "Measuring or loading data…",
      ) +
      "</p>";
  if (f.tab === "proof") body += frameProof(r, f.rows);
  else if (f.tab !== "launch" && r) body += frameReport(r, f.rows);
  return '<section class="stack">' + nav + body + "</section>";
}
document.addEventListener("change", (e) => {
  if (e.target.id === "fl-session") {
    frameState.index = Number(e.target.value);
    render();
  }
});
async function framesAction(key) {
  const f = frameState;
  if (f.busy) return;
  if (key === "reset")
    return modal(
      "FrameLab",
      "<p>" +
        t(
          "Удалить все отчёты FrameLab? Исходные CSV сохранятся.",
          "Delete every FrameLab report? Original CSV files will be retained.",
        ) +
        "</p>",
      t("Удалить", "Delete"),
      () => framesAction("clear"),
    );
  if (key.startsWith("tab-")) {
    f.tab = key.slice(4);
    if (!["history", "proof"].includes(f.tab) || f.loaded || !state.windows)
      return render();
    key = "list";
  }
  f.busy = true;
  render();
  try {
    const reply = await request("frames", {
      op: key,
      name: f.name.trim(),
      mode: f.mode,
      scene: f.scene,
      seconds: Number(f.seconds),
    });
    const data = reply?.result;
    if (!data || data.cancelled) return;
    if (data.error) {
      const messages = {
        name: t(
          "Укажите имя процесса, например cs2.exe.",
          "Enter a process name such as cs2.exe.",
        ),
        format: t(
          "Нужны столбцы Application и MsBetweenPresents либо FrameTime.",
          "Application and MsBetweenPresents or FrameTime are required.",
        ),
        digest: t(
          "SHA-256 не совпадает. Нужен официальный PresentMon-2.6.1-x64.exe.",
          "SHA-256 mismatch. Use the official PresentMon-2.6.1-x64.exe.",
        ),
        short: t(
          "Менее 120 кадров. Проверьте имя процесса и доступ к ETW.",
          "Fewer than 120 frames. Check process name and ETW access.",
        ),
        duplicate: t(
          "Такая запись уже сохранена.",
          "This capture is already saved.",
        ),
        large: t(
          "Слишком большой файл или слишком много потоков.",
          "File too large or too many streams.",
        ),
        busy: t(
          "Дождитесь окончания наблюдения.",
          "Wait for observation to finish.",
        ),
        capture: t(
          "Сбой PresentMon. Проверьте доступ к ETW или импортируйте CSV.",
          "PresentMon failed. Check ETW permissions or import CSV.",
        ),
        history: t(
          "Не удалось прочитать историю FrameLab.",
          "Cannot read FrameLab history.",
        ),
      };
      return toast(
        messages[data.error] ||
          t("Проверьте доступ к файлу.", "Check file access."),
      );
    }
    if (data.rows) {
      f.rows = data.rows;
      f.index = 0;
      f.loaded = true;
    }
    if ("launch" in data) f.launch = data.launch;
  } finally {
    f.busy = false;
    if (page === "frames") render();
  }
}
