// Renderer-only diagnostics. Never constructs a command or runs a system query directly.
let insightState = {},
  insightTab = "record",
  insightBusy = false,
  insightMark = null;
function insightCause(e) {
  const key =
    e.provider.toLowerCase().replace(/^microsoft-windows-/, "") + ":" + e.id;
  const cases = {
    "kernel-power:41": [
      "Некорректное завершение. Проверьте предыдущие ошибки и питание. Причина не указана.",
      "Unclean shutdown. Check earlier errors and power. Cause unknown.",
    ],
    "eventlog:6008": [
      "Неожиданное выключение. Сопоставьте время с BlackBox.",
      "Unexpected shutdown. Match the timestamp in BlackBox.",
    ],
    "display:4101": [
      "Сброс графического драйвера. Сравните версии и нагрузку GPU.",
      "Display driver recovered. Compare driver versions and GPU load.",
    ],
    "whea-logger:18": [
      "Аппаратная ошибка. Проверьте запись WHEA и диагностику производителя.",
      "Hardware error. Inspect WHEA details and vendor diagnostics.",
    ],
    "disk:7": [
      "Проблема чтения блока. Сохраните важные файлы и проверьте накопитель.",
      "Block read error. Back up files and check drive health.",
    ],
    "disk:153": [
      "Повтор операции ввода-вывода. Проверьте задержки и подключение диска.",
      "I/O retry. Check disk latency and connection.",
    ],
    "wer-systemerrorreporting:1001": [
      "Системный сбой. Изучите код остановки и дамп в Windows.",
      "System crash. Check the stop code and dump in Windows.",
    ],
    "service control manager:7000": [
      "Служба не запустилась. Проверьте её зависимости в журнале Windows.",
      "Service start failed. Review dependencies in Event Viewer.",
    ],
    "service control manager:7031": [
      "Служба завершилась неожиданно. Сверьте с недавними обновлениями.",
      "A service quit unexpectedly. Check recent updates.",
    ],
  };
  return t(
    ...(cases[key] || [
      "Подробности доступны в журнале Windows. Причина не установлена.",
      "See Event Viewer for details. Cause unknown.",
    ]),
  );
}
function insightReason(key) {
  return {
    ended: t(
      "NOVA завершилась без отметки выхода",
      "No clean NOVA exit recorded",
    ),
    memory: t("Высокая загрузка commit", "High commit usage"),
    user: t("Метка пользователя", "User marker"),
  }[key];
}
function insightRecord(m) {
  const details = m.data
    .slice()
    .reverse()
    .map((x) =>
      row(
        time(x.time),
        "CPU " +
          pc(x.cpu) +
          " · GPU " +
          pc(x.gpu) +
          " · RAM " +
          pc(x.ram) +
          " · " +
          (x.temp ?? "—") +
          " / " +
          (x.gpuTemp ?? "—") +
          " °C · " +
          (x.mhz ?? "—") +
          " MHz",
      ),
    )
    .join("");
  const probes = m.probes
    .map((p) =>
      item(
        time(p.t),
        esc(
          (p.processes || [])
            .map((x) => x.name + " " + pc(x.cpu) + " / " + gb(x.bytes, 2))
            .join(" · ") || na(),
        ),
      ),
    )
    .join("");
  const changes = [...m.changes, ...m.events]
    .map((x) => row(time(x.date), x.id || x.action))
    .join("");
  return section(
    esc(insightReason(m.reason)) + " · " + time(m.t),
    btn("insight:back", t("Все снимки", "All captures"), "ChevronLeft") +
      "<p>" +
      t(
        "Температуры CPU / GPU. Замеры до метки. Пробелы возможны при остановке ПК.",
        "CPU / GPU temperatures, sampled up to the marker. Abrupt shutdown may cause gaps.",
      ) +
      "</p>" +
      (changes || "") +
      (probes
        ? "<details><summary>" +
          t("Процессы и частная память", "Processes and private bytes") +
          "</summary>" +
          probes +
          "</details>"
        : "") +
      details,
    "Activity",
  );
}
function insightsView() {
  const d = insightState,
    s = d.status || {},
    a = state.latest || {},
    i = state.inventory || {},
    h = d.detail || {},
    p = d.probe || {},
    m = p.memory || {},
    b = d.baseline || {};
  const tabs = {
    record: "BlackBox",
    system: t("Оборудование", "Hardware"),
    resources: t("Ресурсы", "Resources"),
    watch: t("Динамика", "Trends"),
    logs: t("События", "Events"),
    history: t("Хронология", "Journey"),
  };
  const action = (key, label, ico = "", active = false, disabled = false) =>
    btn(
      "insight:" + key,
      label,
      ico,
      active ? "selected" : "",
      disabled || insightBusy || !state.windows || state.timelineError,
    );
  const hint = (x) => "<p>" + esc(x) + "</p>";
  const n = (v, u = "") =>
    Number.isFinite(v) ? Number(v.toFixed(2)) + u : "—";
  const list = (xs, cb, empty) =>
    xs?.length
      ? xs.map(cb).join("")
      : hint(
          empty ||
            t(
              "Нет записей за 14 дней или журнал недоступен.",
              "No entries in 14 days or log unavailable.",
            ),
        );
  const missing = t(
    "Выполните проверку. Недоступные счётчики и пустые интервалы отмечены прочерком.",
    "Run a check. Dashes indicate missing counters or no activity.",
  );
  const mode = (k) =>
    ({
      idle: t("Простой", "Idle"),
      active: t("Работа", "Active"),
      game: t("Игра", "Gaming"),
    })[k] || na();
  const summary = (x) =>
    x?.n
      ? "CPU " +
        pc(x.cpu) +
        " · GPU " +
        pc(x.gpu) +
        " · RAM " +
        pc(x.ram) +
        " · " +
        n(x.temp, " °C") +
        " · n=" +
        x.n
      : na();
  const controls =
    '<div class="choices wrap">' +
    Object.entries(tabs)
      .map(([k, v]) =>
        btn("insight:tab-" + k, v, "", insightTab === k ? "selected" : ""),
      )
      .join("") +
    "</div>";
  const top = section(
    insightBusy
      ? t("Проверка…", "Checking…")
      : h.t
        ? t("Последняя проверка · ", "Last check · ") + time(h.t)
        : t("Диагностика по запросу", "On-demand diagnostics"),
    '<div class="choices wrap">' +
      action(
        "scan",
        t("Проверить Windows", "Check Windows"),
        "ScanLine",
        false,
        false,
      ) +
      action("refresh", t("Обновить сводку", "Refresh summary"), "RefreshCw") +
      "</div>" +
      (!state.windows
        ? hint(
            t(
              "В HTML доступны только примеры оборудования. Сбор данных требует Windows.",
              "HTML shows sample hardware only. Recording requires Windows.",
            ),
          )
        : "") +
      (s.failure || state.timelineError
        ? hint(
            t(
              "Локальная база недоступна или заполнена. Запись приостановлена.",
              "Local storage unavailable or full. Recording paused.",
            ),
          )
        : "") +
      (s.probeError
        ? hint(
            t(
              "Последняя проверка CIM завершилась ошибкой. Проверьте доступ к PowerShell.",
              "Last CIM check failed. Check PowerShell access.",
            ),
          )
        : ""),
    "HeartPulse",
  );
  let content = "";
  if (insightTab === "record") {
    content = insightMark
      ? insightRecord(insightMark)
      : section(
          "BlackBox · " +
            (s.record ? t("Идёт запись", "Recording") : t("Выключено", "Off")),
          item(
            t("Локальная запись", "Local recording"),
            t(
              "Срез каждые 5 с, процессы каждые 2 мин. Сохраняются имена процессов, счётчики и события. Только пока NOVA открыта.",
              "Sample every 5 s, processes every 2 min. Stores process names, metrics and events while NOVA is open.",
            ),
            action(
              "record",
              s.record
                ? t("Остановить", "Stop")
                : t("Начать запись", "Start recording"),
              "Activity",
              s.record,
            ),
          ) +
            item(
              t("Длина снимка", "Capture length"),
              t(
                "Ctrl+Shift+B в NOVA. До 16 снимков. Последние секунды могут быть потеряны.",
                "Ctrl+Shift+B in NOVA. Up to 16 captures. Last seconds may be lost.",
              ),
              [5, 15, 30]
                .map((v) =>
                  action(v, v + t(" мин", " min"), "", s.minutes === v),
                )
                .join(""),
            ) +
            row(
              t("Медианы выбранного окна", "Window medians"),
              summary(d.summary),
            ) +
            item(
              t("Сохранить инцидент", "Save incident"),
              t(
                "Автоматически при высоком commit или нештатном закрытии NOVA.",
                "Automatic on high commit or unclean NOVA exit.",
              ),
              action(
                "mark",
                t("Снимок", "Capture"),
                "Camera",
                false,
                !s.record,
              ),
            ) +
            item(
              t("Игровой интервал", "Gaming interval"),
              t(
                "Для раздельных норм нагрузки. Сбрасывается при выходе.",
                "For separate baselines. Resets on exit.",
              ),
              action(
                "game",
                s.game ? t("Завершить", "End") : t("Отметить", "Mark"),
                "Gamepad2",
                s.game,
                !s.record && !s.game,
              ),
            ),
          "Database",
        ) +
        section(
          t("Снимки", "Captures"),
          list(
            d.marks?.slice().reverse(),
            (x) =>
              item(
                time(x.t) + " · " + insightReason(x.reason),
                summary(x),
                action("show-" + x.t, t("Открыть", "Open")),
              ),
            t(
              "Включите запись и сохраните первый снимок через 5 секунд.",
              "Enable recording and save a capture after 5 seconds.",
            ),
          ),
        ) +
        section(
          t("Обслуживание", "Maintenance"),
          item(
            t("Проверять раз в сутки", "Check daily"),
            t(
              "Только чтение. От сети, после 15 мин простоя при низкой нагрузке и без игровой метки. Возврат к ПК прерывает автопроверку.",
              "Read only. On AC after 15 min idle with low load and no game marker. Resuming activity cancels the automatic check.",
            ),
            action(
              "auto",
              s.auto ? t("Отключить", "Disable") : t("Включить", "Enable"),
              "Clock3",
              s.auto,
            ),
          ) +
            row(
              t("Последняя автопроверка", "Last automatic check"),
              s.lastAuto ? time(s.lastAuto) : "—",
            ) +
            item(
              t("Очистить локальную диагностику", "Clear local diagnostics"),
              t(
                "Снимки, проверки и динамика. Журнал отката сохраняется.",
                "Captures, checks and trends. Undo history is retained.",
              ),
              action("clear", t("Очистить", "Clear"), "Trash2"),
            ),
        );
  } else if (insightTab === "system") {
    const stamp = a.sensorAt || d.sensorAt;
    const sensor = (label, value, source, ts) =>
      row(
        label,
        value == null
          ? source + " · " + na()
          : String(value) +
              " · " +
              source +
              " · " +
              (ts
                ? time(ts) +
                  (Date.now() - ts > 6000 ? t(" · устарело", " · stale") : "")
                : "—"),
      );
    content =
      section(
        "Hardware DNA",
        row("CPU", a.model) +
          row(
            t("Ядра / потоки", "Cores / threads"),
            (i.cores ?? "—") + " / " + (i.threads ?? "—"),
          ) +
          row(
            "RAM",
            gb(a.capacity) + " · " + (i.modules?.length ?? "—") + " DIMM",
          ) +
          row("GPU", i.gpuModels?.join(", ")) +
          row("Windows", (i.windows ?? "—") + " · " + (i.build ?? "—")) +
          row(
            t("Батарея", "Battery"),
            i.battery == null
              ? "—"
              : i.battery
                ? t("Обнаружена", "Detected")
                : t("Не обнаружена", "Not detected"),
          ) +
          (i.disks || [])
            .map((x) => row(esc(x.name), x.type + " · " + gb(x.size)))
            .join("") +
          hint(
            i.battery
              ? t(
                  "Сравнивайте расход отдельно от сети и от батареи.",
                  "Compare battery and AC results separately.",
                )
              : i.disks?.some((x) => x.type === "HDD")
                ? t(
                    "Для HDD проверьте очередь чтения во время задержек.",
                    "Check HDD queues during delays.",
                  )
                : t(
                    "Для сравнения используйте одинаковую нагрузку.",
                    "Compare runs under matched load.",
                  ),
          ),
        "CircuitBoard",
      ) +
      section(
        "Sensor Trust",
        sensor("CPU", pc(a.cpu) === "—" ? null : pc(a.cpu), "OS", a.time) +
          sensor("GPU", a.gpu == null ? null : pc(a.gpu), "CIM", stamp) +
          sensor("CPU °C", a.temp, "LibreHardwareMonitor", stamp) +
          sensor("GPU °C", a.gpuTemp, "LibreHardwareMonitor", stamp) +
          hint(
            t(
              "Нет температуры или RPM — проверьте WMI-провайдер LibreHardwareMonitor и поддержку датчика. Частотные счётчики могут обновляться реже.",
              "For missing temperatures or RPM check the LibreHardwareMonitor WMI provider and sensor support. Frequency counters may update less often.",
            ),
          ),
      ) +
      section(
        "Display Doctor",
        list(
          h.displays,
          (x) =>
            item(
              esc(x.name) +
                " · " +
                x.x +
                " × " +
                x.y +
                " · " +
                (x.hz > 1 ? x.hz + " Hz" : na()),
              (x.max > 1
                ? t(
                    "Максимум в списке режимов Windows · ",
                    "Highest listed Windows mode · ",
                  ) +
                  x.max +
                  " Hz"
                : "") +
                (x.hz > 1 && x.hz < x.max
                  ? t(" · проверьте кабель и режим", " · verify cable and mode")
                  : ""),
            ),
          h.t
            ? t(
                "Windows не вернула список режимов. Проверьте параметры экрана.",
                "Windows did not report modes. Check display settings.",
              )
            : missing,
        ) + openBtn("screen", t("Параметры экрана", "Display settings")),
        "Monitor",
      );
  } else if (insightTab === "resources") {
    content =
      section(
        "Memory Pressure" + (p.t ? " · " + time(p.t) : ""),
        row(
          "Commit",
          gb(m.commit) +
            " / " +
            gb(m.limit) +
            " · " +
            pc(d.pressure ? 100 * d.pressure.ratio : null),
        ) +
          row(t("Доступно", "Available"), n(m.available, " MiB")) +
          row(
            t("Ввод / вывод страниц в сек.", "Page input / output per sec"),
            n(m.inPerSec) + " / " + n(m.outPerSec),
          ) +
          hint(
            !d.pressure
              ? missing
              : d.pressure.high
                ? t(
                    "Достигнуто 90% лимита commit. Проверьте динамику процессов.",
                    "At least 90% committed. Inspect process trends.",
                  )
                : d.pressure.paging
                  ? t(
                      "Мало свободной памяти и есть вывод страниц. Повторите замер под нагрузкой.",
                      "Low available memory with page output. Repeat under load.",
                    )
                  : t(
                      "В этом срезе пороги не превышены. Одной выборки для вывода недостаточно.",
                      "Below thresholds in this sample. More observations needed.",
                    ),
          ),
        "MemoryStick",
      ) +
      section(
        "Leak Hunter",
        list(
          d.growth,
          (x) =>
            row(
              esc(x.name) + " · PID " + x.id,
              "+" + n(x.rate, " MiB/h") + " · n=" + x.n,
            ),
          t(
            "Нет устойчивого роста или недостаточно срезов. Нужна запись от 10 мин.",
            "No sustained growth or too few samples. Record for at least 10 minutes.",
          ),
        ) +
          hint(
            t(
              "Рост частной памяти может быть нормальным кешированием.",
              "Private byte growth may reflect normal caching.",
            ),
          ),
      ) +
      section(
        "Storage Latency",
        list(
          p.disks,
          (x) =>
            row(
              esc(x.name),
              "R " +
                n(x.read, " ms") +
                " · W " +
                n(x.write, " ms") +
                " · Q " +
                n(x.queue),
            ),
          missing,
        ) +
          hint(
            t(
              "Среднее за короткий интервал. Q — мгновенная очередь. Прочерк — нет передачи или счётчика.",
              "Short interval averages. Q is instantaneous queue depth. Dash means no transfers or missing counter.",
            ),
          ) +
          list(
            p.processes
              ?.slice()
              .sort((x, y) => y.io - x.io)
              .slice(0, 3),
            (x) => row(esc(x.name), "I/O · " + rate(x.io)),
            t(
              "Статистика процессов недоступна.",
              "Process statistics unavailable.",
            ),
          ) +
          hint(
            t(
              "I/O процессов включает сетевые операции.",
              "Process I/O includes network operations.",
            ),
          ),
      ) +
      section(
        "Fan Stability",
        list(
          d.fans,
          (x) =>
            item(
              esc(x.id) + " · " + n(x.min) + "–" + n(x.max) + " RPM",
              t(
                "Скачки ≥300 RPM / смены направления / остановки / совпадения с ΔT ≥3°C",
                "Jumps ≥300 RPM / reversals / stops / matches with ΔT ≥3°C",
              ) +
                " · " +
                [x.jumps, x.cycles, x.stops, x.hot].join(" / "),
            ),
          t(
            "Нужны запись и датчики RPM LibreHardwareMonitor.",
            "Recording and LibreHardwareMonitor RPM sensors required.",
          ),
        ),
      ) +
      section(
        "Idle Doctor",
        row(
          t("Простой от 2 минут", "Idle for 2+ minutes"),
          summary(d.idleStats),
        ) +
          list(
            d.idle,
            (x) => row(esc(x.name), t("Пик CPU · ", "CPU peak · ") + pc(x.cpu)),
            t("Нет данных процессов в простое.", "No idle process samples."),
          ),
      );
  } else if (insightTab === "watch") {
    const change = b.change,
      drift = d.trend;
    const table = (x, y) =>
      ["cpu", "gpu", "ram", "temp"]
        .map((k) =>
          row(
            k.toUpperCase(),
            n(x?.[k]) +
              " → " +
              n(y?.[k]) +
              (Number.isFinite(x?.[k]) && Number.isFinite(y?.[k])
                ? " · Δ " +
                  n(y[k] - x[k], k === "temp" ? " °C" : t(" п.п.", " pp"))
                : ""),
          ),
        )
        .join("");
    content =
      section(
        "Personal Baseline · " + mode(b.mode),
        row(t("Последний час", "Last hour"), summary(b.current)) +
          (b.normal
            ? table(b.normal, b.current)
            : hint(
                t(
                  "Для сравнения нужны 3 предыдущих дня в том же режиме. Используются медианы пятиминутных срезов.",
                  "Needs 3 previous days in this mode. Compares medians of five-minute samples.",
                ),
              )),
      ) +
      section(
        "Regression Detective · Update Watch",
        (change
          ? item(esc(change.name), time(change.t)) +
            (change.before.n >= 3 && change.after.n >= 3
              ? table(change.before, change.after)
              : hint(
                  t(
                    "Нужны хотя бы 3 среза с каждой стороны изменения.",
                    "At least three samples needed on each side.",
                  ),
                ))
          : hint(
              t(
                "Выполните проверку Windows и включите запись для сравнения.",
                "Check Windows and enable recording to compare.",
              ),
            )) +
          hint(
            t(
              "Последнее изменение NOVA, обновление или смена видеодрайвера. До трёх дней с каждой стороны. Совпадение не доказывает причину.",
              "Latest NOVA change, update or display driver change. Up to three days per side. Association does not prove cause.",
            ),
          ),
      ) +
      section(
        "Disk Drift",
        drift
          ? row(
              t("Рост данных в сутки", "Daily data growth"),
              (drift.rate < 0 ? "−" : "") + gb(Math.abs(drift.rate), 2),
            ) +
              row(
                t("Дней до остатка 20 ГиБ", "Days until 20 GiB free"),
                drift.eta == null
                  ? t("Нет роста", "No growth")
                  : String(Math.ceil(drift.eta)),
              ) +
              hint(
                t(
                  "Оценка по дневным медианам системного тома.",
                  "Estimate from daily system volume medians.",
                ),
              )
          : hint(
              t(
                "Нужно от трёх дней наблюдений за системным томом.",
                "Requires at least three days of system volume observations.",
              ),
            ),
      );
  } else if (insightTab === "logs") {
    const span = h.t ? undefined : missing;
    content =
      section(
        "Crash Interpreter",
        list(
          h.errors,
          (x) =>
            item(
              esc(x.provider) + " · " + x.id,
              time(x.t) + " · " + insightCause(x),
            ),
          span,
        ),
      ) +
      section(
        "Sleep Doctor",
        list(
          h.wakes,
          (x) =>
            item(
              time(x.t) + " · " + esc(x.source || na()),
              esc(x.sleep || "—") + " → " + esc(x.wake || "—"),
            ),
          span,
        ),
      ) +
      section(
        "Startup Timeline",
        list(
          h.boots,
          (x) =>
            x.id === 100
              ? item(
                  time(x.t),
                  t(
                    "Всего / основной этап / после входа",
                    "Total / main / post boot",
                  ) +
                    " · " +
                    [x.total, x.main, x.post]
                      .map((v) => (v ? n(Number(v) / 1000, " s") : "—"))
                      .join(" / "),
                )
              : row(
                  time(x.t) + " · " + esc(x.app),
                  x.delay ? x.delay + " ms" : "—",
                ),
          span,
        ),
      );
  } else {
    const all = [
      ...(d.changes || []).map((x) => [x.t, x.name]),
      ...(h.errors || []).map((x) => [x.t, x.provider + " · " + x.id]),
      ...(d.marks || []).map((x) => [
        x.t,
        "BlackBox · " + insightReason(x.reason),
      ]),
      ...(h.boots || [])
        .filter((x) => x.id === 100)
        .map((x) => [x.t, t("Запуск Windows", "Windows boot")]),
      ...state.history.map((x) => [x.date, "NOVA · " + x.id + " · " + x.state]),
      ...state.events.map((x) => [
        x.date,
        x.action + " · " + (x.ok ? "✓" : "×"),
      ]),
    ];
    content = section(
      "Health Journey",
      list(
        all.sort((x, y) => y[0] - x[0]).slice(0, 100),
        (x) => row(time(x[0]), x[1]),
        t(
          "Пока нет событий. Запустите проверку Windows.",
          "No events yet. Run a Windows check.",
        ),
      ),
      "History",
    );
  }
  return '<section class="stack">' + controls + top + content + "</section>";
}
async function insightsAction(key) {
  if (key.startsWith("tab-")) {
    insightTab = key.slice(4);
    insightMark = null;
    return render(true);
  }
  if (key === "back") {
    insightMark = null;
    return render();
  }
  if (key === "clear")
    return modal(
      t("Удалить историю диагностики?", "Delete diagnostic history?"),
      "<p>" +
        t(
          "Восстановить её нельзя. Новые данные продолжат поступать, если запись включена.",
          "This cannot be undone. Enabled recording will continue.",
        ) +
        "</p>",
      t("Удалить", "Delete"),
      () => insightsAction("delete-confirm"),
    );
  if (insightBusy) return;
  if (key === "mark" && insightState.status?.record === false)
    return toast(
      t("Включите BlackBox для записи.", "Enable BlackBox to record."),
    );
  insightBusy = true;
  if (page === "insights") render();
  try {
    const r = await request(
      "insights",
      key === "delete-confirm" ? "clear" : key,
    );
    if (!r?.result) return;
    if (r.result.mark) insightMark = r.result.mark;
    else {
      insightState = r.result;
      insightMark = null;
    }
    if (key === "mark") toast(t("Снимок сохранён", "Capture saved"));
  } finally {
    insightBusy = false;
    if (page === "insights") render();
  }
}
