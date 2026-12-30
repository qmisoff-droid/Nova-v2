// UI state remains local. All OS operations go through the restricted desktop bridge.
let deviceGroup = "all",
  deviceQuery = "",
  powerPreset = "Balanced",
  filter = "all",
  scenario = "balanced",
  wizard = {},
  wizardApps = new Set(),
  wizardDone = false;
const extraDefs = () => ({
  animations: [
    "Activity",
    t("Анимации панели задач", "Taskbar animations"),
    t("Эффекты", "Effects"),
    t(
      "Плавные переходы при работе с окнами. Отключение уменьшает движение, переходы станут резкими.",
      "Smooth window transitions. Disabling reduces motion but makes changes abrupt.",
    ),
  ],
  taskview: [
    "Layers",
    t("Кнопка представления задач", "Task View button"),
    t("Панель задач", "Taskbar"),
    t(
      "Освобождает место при скрытии. Для переключения остаётся Win + Tab.",
      "Hide for more room. Win + Tab remains available.",
    ),
  ],
  syncAds: [
    "Bell",
    t("Предложения поставщика синхронизации", "Sync provider notifications"),
    t("Конфиденциальность", "Privacy"),
    t(
      "Скрытие уменьшает подсказки в Проводнике, включая полезные сообщения.",
      "Hiding reduces prompts in Explorer, including useful tips.",
    ),
  ],
  systemDark: [
    "Moon",
    t("Тёмная оболочка Windows", "Windows dark shell"),
    t("Оформление", "Appearance"),
    t(
      "Меняет фон панели задач и меню. Влияет на контраст.",
      "Changes taskbar and menu colors. Affects contrast.",
    ),
    true,
  ],
  capture: [
    "Camera",
    t("Захват приложений Game Bar", "Game Bar app capture"),
    t("Игры", "Games"),
    t(
      "Отключение ограничивает запись клипов. Проверьте также параметры фоновой записи.",
      "Disabling restricts clip capture. Check background recording preferences too.",
    ),
  ],
  compactView: [
    "ListChecks",
    t("Компактный Проводник", "Compact Explorer"),
    t("Оформление", "Appearance"),
    t(
      "Больше строк на экране. Меньше места для касания.",
      "More rows on screen. Smaller touch targets.",
    ),
  ],
  seconds: [
    "Clock3",
    t("Секунды на панели задач", "Taskbar seconds"),
    t("Питание", "Power"),
    t(
      "Точнее показывает время, чаще обновляет экран.",
      "More precise clock, more frequent refreshes.",
    ),
  ],
  suggestions: [
    "Lightbulb",
    t("Предложения меню «Пуск»", "Start suggestions"),
    t("Конфиденциальность", "Privacy"),
    t(
      "Скрывает часть рекомендаций в Windows 10. Уменьшает количество подсказок.",
      "Hide some Windows 10 recommendations. Fewer tips.",
    ),
  ],
});
const recommend = {
  game: 1,
  record: 0,
  glass: 0,
  extensions: 0,
  ads: 0,
  animations: 0,
  taskview: 1,
  syncAds: 0,
  capture: 0,
  seconds: 0,
  suggestions: 0,
  startup: 0,
};
function supported(k) {
  const n = Number(state.inventory.build);
  if (k === "compactView") return n >= 22000;
  if (k === "seconds") return n >= 22631 || (n >= 14393 && n < 22000);
  if (k === "suggestions") return n > 0 && n < 22000;
  return true;
}
function metadata(k) {
  const v = state.values[k],
    reg = state.registry?.[k];
  const rec =
    recommend[k] == null
      ? t("По предпочтению", "Personal choice")
      : valueLabel(k, recommend[k]);
  const os =
    k === "compactView"
      ? "11"
      : k === "seconds"
        ? "10 / 11 23H2+"
        : k === "suggestions"
          ? "10"
          : "10 / 11";
  return (
    `<small class="meta">Windows ${os} · ${t("Рекомендация", "Suggested")} · ${rec}${!supported(k) ? " · " + t("Недоступно", "Unsupported") : ""}</small>` +
    (pref.advanced
      ? `<code>${reg ? "HKCU\\" + esc(reg.join("\\")) + " · REG_DWORD" : k === "power" ? "powercfg" : "LoginItem"} = ${esc(v === undefined ? "—" : String(v))}</code>`
      : "")
  );
}
const chips = (data, active, action) =>
  `<div class="choices wrap">${Object.entries(data)
    .map(([k, v]) =>
      btn(action + ":" + k, v, "", active === k ? "selected" : ""),
    )
    .join("")}</div>`;
const panel = (title, body, ico) => section(title, body, ico);
const note = (s) => `<p class="note">${s}</p>`;
const count = (n, unit = "") => (n == null ? na() : String(n) + unit);
function driverKind(d) {
  const name = (d.Name || "") + " " + (d.class || "");
  for (const [key, re] of Object.entries({
    gpu: /display|geforce|radeon/i,
    bt: /bluetooth/i,
    sound: /audio|media|sound|звук/i,
    net: /\bnet\b|wi-fi|ethernet|wireless|network|сетев/i,
    usb: /usb/i,
    storage: /nvme|scsi|diskdrive|hdc|sata/i,
    chip: /system|chipset|smbus/i,
  }))
    if (re.test(name)) return key;
  return "other";
}
function deviceRows() {
  const devices = (state.devices || []).filter(
    (d) =>
      (deviceGroup === "all" ||
        (deviceGroup === "error"
          ? d.ConfigManagerErrorCode > 0
          : driverKind(d) === deviceGroup)) &&
      [d.Name, d.vendor, d.provider, d.class, ...(d.ids || [])]
        .join(" ")
        .toLowerCase()
        .includes(deviceQuery.toLowerCase()),
  );
  return (
    devices
      .map((d) => {
        const update = state.offers?.find((o) =>
          d.ids?.some((id) => id?.toLowerCase() === o.hardware?.toLowerCase()),
        );
        return `<details><summary>${icon({ gpu: "Monitor", net: "Wifi", sound: "AudioLines", storage: "HardDrive", usb: "Usb" }[driverKind(d)] || "CircuitBoard")}<span>${esc(d.Name || d.class || na())}</span>${badge(d.ConfigManagerErrorCode > 0 ? "⚠ " + d.ConfigManagerErrorCode : update ? t("Обновление", "Update") : esc(d.version || na()))}</summary>${row(t("Производитель", "Vendor"), d.vendor)}${row(t("Драйвер", "Driver"), [d.provider, d.version, d.inf].filter(Boolean).join(" · "))}${row(t("Подпись", "Signed"), d.signed == null ? na() : d.signed ? t("Да", "Yes") : t("Нет", "No"))}${row("PnP", count(d.ConfigManagerErrorCode))}<code>${esc(d.ids?.join(" · ") || na())}</code>${update ? offerRow(update) : ""}</details>`;
      })
      .join("") ||
    note(
      state.devices
        ? t("Нет совпадений", "No matches")
        : t("Запустите проверку устройств.", "Scan for devices to begin."),
    )
  );
}
function offerRow(o) {
  return item(
    esc(o.title),
    esc(o.hardware),
    o.accepted
      ? btn("driver:" + o.id, t("Установить", "Install"), "Download")
      : openBtn("optional", t("Условия в Windows", "Terms in Windows")),
  );
}
function driverCenter() {
  const list = state.devices || [];
  return `<section class="stack">${panel(t("Оборудование", "Hardware"), `<div class="line wrap">${btn("devices", t("Проверить устройства", "Scan devices"), "ScanLine", "primary")}${btn("offers", t("Поиск обновлений", "Find updates"), "CloudDownload")}${openBtn("optional", "Windows Update")}</div>` + note(state.devices ? list.length + t(" устройств · с ошибками ", " devices · errors ") + (state.drivers || []).length : t("Сведения о драйверах читаются локально.", "Driver inventory is read locally.")) + (state.reboot ? note(t("Требуется перезагрузка", "Restart required")) : "") + (state.offers ? state.offers.map(offerRow).join("") || note(t("Совместимых предложений не найдено", "No matching offers")) : ""), "CircuitBoard")}
 ${panel(t("Резервная копия и восстановление", "Backup and restore"), note(t("Сохраните сторонние драйверы до переустановки. Без сети выберите INF из распакованной копии для Wi-Fi, Ethernet или аудио.", "Export third-party drivers before reinstalling. Offline, select a Wi-Fi, Ethernet or audio INF from the extracted backup.")) + `<div class="line wrap">${btn("backupDrivers", t("Экспорт в папку", "Export folder"), "Save")}${btn("scanBackup", t("Найти в папке", "Scan folder"), "Search")}${btn("importDriver", t("Выбрать INF", "Select INF"), "Upload")}</div>` + (state.backup ? state.backup.map((x) => item(esc(x.kind + " · " + x.name), esc(x.hardware), btn("restoreDriver:" + x.uid, t("Установить", "Install"), "Download"))).join("") || note(t("Подходящие пакеты с доверенным каталогом не найдены.", "No matching packages with a trusted catalog.")) : ""), "HardDrive")}
 ${panel(t("Устройства", "Devices"), `<label class="search">${icon("Search")}<input id="deviceSearch" placeholder="Hardware ID · ${t("модель", "model")}" value="${esc(deviceQuery)}"></label>` + chips({ all: t("Все", "All"), error: t("Ошибки", "Errors"), net: t("Сеть", "Network"), sound: t("Звук", "Audio"), gpu: "GPU", chip: t("Чипсет", "Chipset"), bt: "Bluetooth", usb: "USB", storage: "NVMe / SATA", other: t("Прочие", "Other") }, deviceGroup, "group") + `<div id="devices">${deviceRows()}</div>`, "Monitor")}
 ${panel(t("Поддержка производителей", "Vendor support"), `<div class="line wrap">${["Intel", "AMD", "NVIDIA", "Realtek", "Dell", "HP", "Lenovo", "ASUS"].map((v) => btn("site:" + v.toLowerCase(), v, "ArrowUpRight")).join("")}</div>`, "Globe")}</section>`;
}
const planNames = ["Balanced", "Gaming", "Battery Saver", "Custom"];
const planLabels = () => ({
  min: t("Минимум CPU, %", "CPU minimum, %"),
  max: t("Максимум CPU, %", "CPU maximum, %"),
  boost: t("Режим Boost", "Boost mode"),
  display: t("Экран, мин", "Display, min"),
  sleep: t("Сон, мин", "Sleep, min"),
});
function presetValues() {
  const values = structuredClone(state.power.values);
  const defaults = {
    Balanced: { display: [600, 300], sleep: [1800, 900] },
    Gaming: { display: [1800, 300], sleep: [3600, 900] },
    "Battery Saver": { display: [300, 120], sleep: [900, 600] },
  };
  for (const [k, v] of Object.entries(defaults[powerPreset] || {}))
    if (values[k]) values[k] = v;
  if (values.max && values.min && powerPreset === "Battery Saver")
    values.max[1] = Math.max(values.min[1], Math.min(values.max[1], 85));
  if (values.max && powerPreset === "Gaming") values.max[0] = 100;
  return values;
}
function powerPage() {
  const p = state.power;
  if (!p)
    return panel(
      t("Схемы питания", "Power plans"),
      note(na()) +
        btn("powerInfo", t("Загрузить схемы", "Load plans"), "RefreshCw"),
    );
  const current = state.values.power;
  const existing = p.available.find((x) => x.id === p.id);
  const last = state.history.find(
    (e) => e.id === "power" && e.state === "done" && !e.undoId,
  );
  const controls = Object.entries(presetValues())
    .map(
      ([k, pair]) =>
        `<div class="planrow"><span>${planLabels()[k]}</span>${pair.map((v, i) => (k === "boost" ? `<select aria-label="Boost ${i ? "DC" : "AC"}" data-field="${k}">${["Off", "On", "Aggressive", "Efficient", "Efficient aggressive", "At guaranteed", "Efficient at guaranteed"].map((l, n) => `<option value="${n}" ${v === n ? "selected" : ""}>${l}</option>`).join("")}</select>` : `<input aria-label="${planLabels()[k]} ${i ? "DC" : "AC"}" type="number" min="0" step="${["sleep", "display"].includes(k) ? "any" : "1"}" max="${["sleep", "display"].includes(k) ? 1440 : 100}" data-field="${k}" value="${["sleep", "display"].includes(k) ? v / 60 : v}">`)).join("")}</div>`,
    )
    .join("");
  return `<section class="stack">${panel(t("Схемы Windows", "Windows plans"), p.available.map((x) => item(esc(x.name) + (x.id === current ? " " + badge(t("Активна", "Active")) : ""), esc(x.id), btn("powerInfo:" + x.id, t("Выбрать", "Select"), "", x.id === p.id ? "selected" : "") + btn("activate:" + x.id, t("Включить", "Activate"), "Power", "", x.id === current))).join("") + `<div class="line wrap end">${last ? undoBtn(last.uid) : ""}${btn("importPlan", t("Импорт .pow", "Import .pow"), "Upload")}${btn("exportPlan", t("Экспорт .pow", "Export .pow"), "Download")}</div>`, "Zap")}
 ${panel(t("Новая схема NOVA", "New NOVA plan"), note(t("Основа · ", "Based on · ") + esc(existing?.name)) + chips(Object.fromEntries(planNames.map((n) => [n, "NOVA " + n])), powerPreset, "preset") + `<div class="planrow"><span>${t("Параметр", "Setting")}</span><b>${t("От сети", "AC")}</b><b>${t("От батареи", "DC")}</b></div>${controls}` + note(t("Ноль минут отключает таймер. Повышение частоты может увеличить нагрев и расход батареи. Доступны только параметры выбранной схемы. Новую копию нужно включить отдельно.", "Zero minutes disables a timer. Boost may increase heat and battery drain. Only exposed settings are shown. Activate the new copy separately.")) + btn("createPlan", t("Создать копию", "Create copy"), "Plus", "primary"), "Battery")}</section>`;
}
function planReview() {
  const values = {};
  for (const input of document.querySelectorAll("[data-field]")) {
    if (!input.checkValidity() || input.value === "")
      return toast(errors().Range);
    const k = input.dataset.field;
    (values[k] ??= []).push(
      Math.round(
        Number(input.value) * (["sleep", "display"].includes(k) ? 60 : 1),
      ),
    );
  }
  if (values.min?.some((v, i) => v > values.max?.[i]))
    return toast(errors().Range);
  const data = { base: state.power.id, name: powerPreset, values };
  modal(
    "NOVA " + powerPreset,
    Object.entries(values)
      .map(([k, v]) =>
        row(
          planLabels()[k],
          v
            .map((n) => (["sleep", "display"].includes(k) ? n / 60 : n))
            .join(" / "),
        ),
      )
      .join(""),
    t("Создать", "Create"),
    () => request("createPlan", data),
  );
}
function healthPanel() {
  const h = state.health,
    net = state.network;
  const entries = (arr, fn) =>
    arr?.length ? arr.map(fn).join("") : note(na());
  return (
    panel(
      t("Состояние компьютера", "Computer health"),
      `<div class="line wrap">${btn("health", t("Анализ системы", "Analyze system"), "Activity", "primary")}${btn("network", "DNS · " + t("Задержка", "Latency"), "Wifi")}</div>` +
        (net
          ? row(
              "DNS · www.microsoft.com",
              net.dns ? "OK" : t("Ошибка", "Failed"),
            ) +
            row(
              t("Шлюз · 4 запроса", "Gateway · 4 probes"),
              net.latency.length ? net.latency.join(" / ") + " ms" : na(),
            )
          : "") +
        (h
          ? entries(h.net, (n) =>
              row(esc(n.name), n.status + " · " + n.speed),
            ) +
            row(t("Аккумулятор", "Battery"), count(h.battery, "%")) +
            row(
              t("Полная / проектная ёмкость", "Full / design capacity"),
              count(h.full) + " / " + count(h.design),
            ) +
            row(
              t("Подкачка · МБ", "Paging · MB"),
              count(h.pageMB) +
                " · " +
                (h.automatic == null
                  ? na()
                  : h.automatic
                    ? t("Авто", "Auto")
                    : t("Вручную", "Manual")),
            )
          : ""),
      "HeartPulse",
    ) +
    (h
      ? virtualizationPanels(h) +
        panel(
          "SMART · " + t("Счётчики накопителей", "Storage counters"),
          entries(
            h.storage,
            (d) =>
              row(
                esc(d.name),
                count(d.temp, " °C") +
                  " · " +
                  t("износ ", "wear ") +
                  count(d.wear, "%") +
                  " · " +
                  count(d.hours, " h"),
              ) +
              row(
                t("Ошибки чтения / записи", "Read / write errors"),
                count(d.readErrors) + " / " + count(d.writeErrors),
              ),
          ) +
            entries(h.smart, (d) =>
              row(
                esc(d.name),
                d.predicted
                  ? t("Риск отказа", "Failure predicted")
                  : t("Отказ не предсказан", "No failure predicted"),
              ),
            ),
          "Database",
        ) +
        panel(
          t("Активные процессы", "Active processes"),
          entries(h.processes, (p) =>
            row(
              esc(p.name),
              Number(p.cpu).toFixed(1) + "% CPU · " + gb(p.ram, 2),
            ),
          ),
          "Cpu",
        ) +
        panel(
          t("Системные ошибки за 72 часа", "System errors · 72 hours"),
          entries(h.logs, (e) => row(esc(e.source) + " · " + e.id, e.time)),
          "History",
        )
      : "")
  );
}
function future() {
  const items = [
    [
      "Configs",
      "SlidersHorizontal",
      "Импорт, экспорт, просмотр и обмен конфигурациями Windows",
      "Import, export, preview and share Windows configurations",
    ],
    [
      "Benchmarks",
      "Gauge",
      "Тесты CPU, GPU, RAM и дисков",
      "CPU, GPU, RAM and disk tests",
    ],
    [
      "Stress Testing",
      "Thermometer",
      "Контроль температуры под нагрузкой",
      "Temperature limits under load",
    ],
    [
      "Game Profiles",
      "Gamepad2",
      "Индивидуальные настройки игр",
      "Per-game preferences",
    ],
    [
      "Windows Setup",
      "Usb",
      "Пакет настройки новой системы",
      "Fresh install setup kit",
    ],
    [
      "Backup",
      "Database",
      "Общая копия драйверов, программ и настроек",
      "Unified driver, app and settings backup",
    ],
    [
      "Network Analyzer",
      "Wifi",
      "История задержек и потерь пакетов",
      "Latency and packet loss history",
    ],
    [
      "Software Updater",
      "Download",
      "Централизованные обновления программ",
      "Central software updates",
    ],
  ];
  return `<div class="roadmap">${items.map(([name, ic, ru, en]) => `<article class="panel"><div class="line">${icon(ic, 24)}${badge(t("В разработке", "Coming soon"))}</div><h3>NOVA ${name}</h3><p>${t(ru, en)}</p></article>`).join("")}</div>`;
}

function tuning() {
  const groups = {
    all: t("Все", "All"),
    game: t("Игры", "Gaming"),
    visual: t("Внешний вид", "Appearance"),
    privacy: t("Приватность", "Privacy"),
    speed: t("Производительность", "Performance"),
  };
  const keys = {
    game: ["game", "capture", "record"],
    visual: [
      "glass",
      "dark",
      "systemDark",
      "extensions",
      "compactView",
      "taskview",
      "seconds",
    ],
    privacy: ["ads", "syncAds", "suggestions"],
    speed: ["animations", "startup", "power"],
  };
  const shortcuts = [
    [
      "graphics",
      "HAGS · VRR · GPU",
      t(
        "Назначение GPU по приложениям, оптимизация оконных игр и аппаратное планирование при поддержке Windows и драйвера.",
        "Per-app GPU, windowed game optimizations and scheduling where supported by Windows and the driver.",
      ),
    ],
    [
      "dvr",
      "Game DVR",
      t(
        "Фоновая запись и параметры клипов.",
        "Background recording and clip preferences.",
      ),
    ],
    [
      "effects",
      t("Визуальные эффекты", "Visual effects"),
      t(
        "Анимации Windows и доступность.",
        "Windows animations and accessibility.",
      ),
    ],
    [
      "startup",
      t("Автозагрузка", "Startup"),
      t(
        "Проверьте влияние программ на вход в систему.",
        "Review sign-in impact.",
      ),
    ],
    [
      "background",
      t("Фоновые приложения", "Background apps"),
      t(
        "Откройте дополнительные параметры приложения, если они доступны.",
        "Open advanced options for the selected app where available.",
      ),
    ],
    [
      "indexing",
      t("Индекс поиска", "Search index"),
      t(
        "Исключение папок сокращает индексацию, но ограничивает поиск.",
        "Exclusions reduce indexing and limit search.",
      ),
    ],
    [
      "notifications",
      t("Уведомления", "Notifications"),
      t("Настройка по приложениям.", "Configure individual apps."),
    ],
    [
      "pagefile",
      t("Виртуальная память", "Virtual memory"),
      t(
        "Дополнительно → Виртуальная память. Рекомендуется автоматическое управление.",
        "Advanced → Virtual memory. System management recommended.",
      ),
    ],
    [
      "storage",
      t("Временные файлы", "Temporary files"),
      t("Проверьте список до удаления.", "Review before deletion."),
    ],
  ];
  return `<section class="stack">${profiles()}${panel(t("Параметры Windows", "Windows preferences"), chips(groups, filter, "filter") + tweakRows(filter === "all" ? Object.keys(definitions()) : keys[filter]), "SlidersHorizontal")}${panel(t("Открыть в Windows", "Open in Windows"), note(t("Изменения в системных окнах не входят в историю NOVA.", "Changes made outside NOVA are not tracked.")) + shortcuts.map(([k, a, b]) => item(a, b, k === "pagefile" ? btn("pagefile", t("Открыть", "Open"), "ArrowUpRight") : openBtn(k))).join(""), "ExternalLink")}</section>`;
}
const scenarioNames = () => ({
  balanced: t("Универсальный", "Universal"),
  gaming: t("Игровой", "Gaming"),
  work: t("Рабочий", "Work"),
  laptop: t("Ноутбук", "Laptop"),
  custom: t("Свой", "Custom"),
});
function chooseScenario(k) {
  scenario = k;
  const proposals = {
    work: { ads: 0, extensions: 0, record: 0 },
    custom: {},
    ...state.profiles,
  };
  wizard = { ...proposals[k] };
  if (!state.power?.available.some((p) => p.id === wizard.power))
    delete wizard.power;
  wizardApps = new Set(
    {
      work: ["7zip.7zip", "Microsoft.PowerToys"],
      gaming: [
        "Valve.Steam",
        "Discord.Discord",
        "Microsoft.VCRedist.2015+.x64",
      ],
      balanced: ["7zip.7zip"],
      laptop: ["7zip.7zip"],
      custom: [],
    }[k].filter((id) => !state.apps?.installed[id]),
  );
  wizardDone = true;
}
function wizardView() {
  const title = [
    t("Выберите сценарий", "Choose a scenario"),
    t("Оборудование и лицензия", "Hardware and activation"),
    t("Программы и компоненты", "Apps and runtimes"),
    t("Параметры", "Preferences"),
    t("План изменений", "Review changes"),
    t("Итоги", "Summary"),
  ][step];
  const plan = Object.fromEntries(
    Object.entries(wizard).filter(([k, v]) => v !== state.values[k]),
  );
  const i = state.inventory;
  const body = [
    () =>
      panel(
        title,
        chips(scenarioNames(), scenario, "scenario") +
          note(
            t(
              "Проверьте предложенные параметры и программы на следующих шагах. Применение только после подтверждения.",
              "Review proposed settings and apps in the next steps. Confirmation required.",
            ),
          ) +
          row("CPU", state.latest.model) +
          row("GPU", i.gpuModels?.join(" · ")) +
          row("RAM", gb(state.latest.capacity)) +
          btn("scan", t("Обновить", "Refresh"), "RefreshCw"),
      ),
    () =>
      panel(
        title,
        updates() +
          item(
            t("Лицензия Windows", "Windows license"),
            i.license === 1
              ? t("Активирована", "Activated")
              : i.license == null
                ? na()
                : t("Проверьте активацию", "Check activation"),
            openBtn("activation"),
          ) +
          btn(
            "offers",
            t("Проверить обновления драйверов", "Check driver updates"),
            "Download",
          ) +
          (state.offers
            ? row(
                t("Предложения в разделе «Драйверы»", "Offers in Drivers"),
                String(state.offers.length),
              )
            : ""),
      ),
    () =>
      panel(
        title,
        btn(
          "apps",
          t("Проверить установленные", "Check installed apps"),
          "RefreshCw",
        ) +
          `<div class="picks">${state.catalog.map(([id, n]) => `<label><input type="checkbox" data-wapp="${id}" ${state.apps?.installed[id] ? "disabled" : ""} ${wizardApps.has(id) ? "checked" : ""}> ${n} ${state.apps?.installed[id] ? badge(esc(state.apps.installed[id])) : ""}</label>`).join("")}</div>`,
      ),
    () =>
      panel(
        title,
        Object.keys(definitions())
          .filter((k) => supported(k) && state.values[k] !== undefined)
          .map((k) =>
            item(
              definitions()[k][1],
              definitions()[k][3],
              `<select aria-label="${definitions()[k][1]}" data-wkey="${k}"><option value="">${t("Без изменений", "Keep current")}</option>${(k === "power" ? (state.power?.available || []).map((x) => x.id) : [0, 1]).map((v) => `<option value="${v}" ${wizard[k] === v ? "selected" : ""}>${esc(valueLabel(k, v))}</option>`).join("")}</select>`,
            ),
          )
          .join(""),
      ),
    () =>
      panel(
        title,
        changeRows(plan) +
          [...wizardApps]
            .map((id) =>
              row(
                esc(state.catalog.find((a) => a[0] === id)[1]),
                state.licenses?.[id]?.license || id,
              ),
            )
            .join("") +
          note(
            t(
              "WinGet использует интернет. Подтверждая, вы принимаете условия выбранных программ и источника winget. Уже установленные программы не удаляются при откате.",
              "WinGet requires internet. Confirming accepts selected package and source agreements. Rollback does not remove installed software.",
            ),
          ) +
          `<label><input id="wizardRestore" type="checkbox"> ${t("Сначала создать точку восстановления", "Create restore point first")}</label><div class="end">${btn("executeWizard", t("Подтвердить план", "Confirm plan"), "Check", "primary", !Object.keys(plan).length && !wizardApps.size)}</div>`,
      ),
    () =>
      panel(
        title,
        eventsSince(sessionStart) +
          changeHistory(sessionStart) +
          btn("export", t("Сохранить отчёт", "Save report"), "Save"),
      ),
  ][step]();
  return `<section class="stack"><div class="panel block"><div class="steps">${Array.from({ length: 6 }, (_, n) => btn("step:" + n, String(n + 1), "", step === n ? "selected" : "")).join("")}</div><div class="line"><strong>${scenarioNames()[scenario]}</strong><div class="spacer"></div>${step ? btn("step:" + (step - 1), t("Назад", "Back"), "ChevronLeft") : ""}${btn(step === 5 ? "finish" : "step:" + (step + 1), step === 5 ? t("Завершить", "Finish") : step === 4 ? t("Пропустить", "Skip") : t("Далее", "Next"), "ArrowRight", "primary")}</div></div>${body}</section>`;
}
const moreActions = () => ({
  devices: t("Устройства", "Devices"),
  offers: "Windows Update",
  installDriver: t("Установка драйвера", "Driver installation"),
  backupDrivers: t("Экспорт драйверов", "Export drivers"),
  scanBackup: t("Поиск INF в папке", "Scan driver folder"),
  restoreDriver: t("Восстановление драйвера", "Restore driver"),
  importDriver: t("Установка INF", "Install INF"),
  powerInfo: t("Параметры питания", "Power settings"),
  createPlan: t("Создание схемы", "Create plan"),
  exportPlan: t("Экспорт схемы", "Export plan"),
  importPlan: t("Импорт схемы", "Import plan"),
  health: t("Диагностика", "Diagnostics"),
  network: "DNS · LAN",
  apps: "WinGet",
  upgrade: t("Обновление", "Upgrade"),
  dism: "DISM /ScanHealth",
  repair: "DISM /RestoreHealth",
  fixSfc: "SFC /scannow",
});
function confirmOp(action, arg) {
  const details = {
    offers: t(
      "Запросить совместимые драйверы через Windows Update? Потребуется интернет.",
      "Query Windows Update for compatible drivers? Internet required.",
    ),
    installDriver:
      esc(state.offers?.find((x) => x.id === arg)?.title) +
      t(
        " · Создайте резервную копию. Сеть может временно отключиться. Возможна перезагрузка.",
        " · Back up drivers first. Network may disconnect. A restart may be required.",
      ),
    restoreDriver:
      esc(state.backup?.find((x) => x.uid === arg)?.name) +
      " · " +
      esc(state.backup?.find((x) => x.uid === arg)?.hardware) +
      t(
        " · Проверьте происхождение копии. Возможны потеря сети и перезагрузка. Windows выбирает драйвер по рангу.",
        " · Use a trusted backup. Network may disconnect and a reboot may be required. Windows chooses by driver rank.",
      ),
    backupDrivers: t(
      "Выберите локальную папку для сторонних драйверов. Потребуется UAC.",
      "Select a local folder for third-party packages. Requires UAC.",
    ),
    importDriver: t(
      "Выберите INF из доверенной копии. Windows проверит пакет и ранг драйвера. Добавление в хранилище не гарантирует смену активного драйвера. Возможен разрыв сети.",
      "Select a trusted INF. Windows checks package and rank. Staging may not replace an active driver. Network may disconnect.",
    ),
    apps: t(
      "Запросить список через WinGet и принять условия источника winget?",
      "List apps through WinGet and accept winget source terms?",
    ),
    network: t(
      "Проверить DNS для www.microsoft.com и задержку до локального шлюза?",
      "Resolve www.microsoft.com and measure local gateway latency?",
    ),
    dism: t(
      "Проверка хранилища компонентов. Посмотрите результат в консоли и нажмите Enter.",
      "Scan component store. Read console results and press Enter.",
    ),
    repair: t(
      "Продолжайте только если DISM обнаружил повреждения. Windows может скачать файлы и заменить компоненты.",
      "Proceed only if DISM found corruption. Windows may download files and replace components.",
    ),
    fixSfc: t(
      "Продолжайте только если проверка SFC нашла нарушения. Повреждённые файлы могут быть заменены.",
      "Proceed only if SFC found violations. Damaged files may be replaced.",
    ),
    importPlan: t(
      "Выберите доверенный файл .pow. Импорт не активирует схему.",
      "Choose a trusted .pow file. Import does not activate it.",
    ),
    upgrade: t(
      "Обновить выбранные пакеты с принятием условий программ и источника winget?",
      "Upgrade selected packages and accept package and winget source terms?",
    ),
  };
  modal(
    actions()[action],
    note(details[action]) +
      (action === "upgrade"
        ? arg.map((id) => row(esc(id), state.licenses[id]?.license)).join("")
        : ""),
    t("Продолжить", "Continue"),
    () => request(action, arg),
  );
}
async function customAction(action, arg) {
  switch (action) {
    case "scenario":
      chooseScenario(arg);
      break;
    case "executeWizard": {
      const changes = Object.fromEntries(
        Object.entries(wizard).filter(([k, v]) => state.values[k] !== v),
      );
      const expected = { ...state.values },
        ids = [...wizardApps],
        checkpoint = $("#wizardRestore").checked;
      return modal(
        t("Применить выбранный план?", "Apply selected plan?"),
        changeRows(changes) + ids.map((id) => row(esc(id), "WinGet")).join(""),
        t("Применить", "Apply"),
        async () => {
          if (checkpoint && !(await request("restore"))) return;
          if (
            Object.keys(changes).length &&
            !(await request("apply", { changes, expected }))
          )
            return;
          if (ids.length && !(await request("install", ids))) return;
          step = 5;
          page = "setup";
          render(true);
        },
      );
    }
    case "filter":
      filter = arg;
      break;
    case "group":
      deviceGroup = arg;
      break;
    case "preset":
      powerPreset = arg;
      break;
    case "activate":
      return review({ power: arg });
    case "createPlan":
      return planReview();
    case "exportPlan":
      return request(action, state.power.id);
    case "scanBackup":
      return request(action);
    case "restoreDriver":
      return confirmOp(action, arg);
    case "driver":
      return confirmOp("installDriver", arg);
    case "site":
    case "devices":
    case "health":
    case "powerInfo":
    case "pagefile":
      return request(action, arg);
    case "offers":
    case "backupDrivers":
    case "importDriver":
    case "network":
    case "apps":
    case "dism":
    case "repair":
    case "fixSfc":
    case "importPlan":
      return confirmOp(action);
    case "upgrade":
      return confirmOp(
        action,
        [...selected].filter((id) => state.apps?.upgrades?.[id]),
      );
    case "favorite": {
      const favorites = new Set(pref.favorites || []);
      favorites.has(arg) ? favorites.delete(arg) : favorites.add(arg);
      pref.favorites = [...favorites];
      try {
        localStorage.setItem("nova", JSON.stringify(pref));
      } catch {}
      break;
    }
  }
  render();
}
document.addEventListener("change", (e) => {
  const { wkey, wapp } = e.target.dataset;
  if (wapp) e.target.checked ? wizardApps.add(wapp) : wizardApps.delete(wapp);
  if (wkey) {
    if (e.target.value === "") delete wizard[wkey];
    else
      wizard[wkey] = wkey === "power" ? e.target.value : Number(e.target.value);
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "deviceSearch") {
    deviceQuery = e.target.value;
    $("#devices").innerHTML = deviceRows();
  }
});

// Preserve null values. A guest Windows instance may not see the host's CPU flags.
function virtualizationPanels(h) {
  const v = h.virtualization;
  if (!v) return "";
  const yesNo = (value) =>
    value === true ? t("Да", "Yes") : value === false ? t("Нет", "No") : na();
  const flag = (value) =>
    v.hypervisor && value === false
      ? t("Не сообщается", "Not exposed")
      : yesNo(value);
  const statuses = [
    t("Отключена", "Disabled"),
    t("Настроена, не запущена", "Configured, not running"),
    t("Работает", "Running"),
  ];
  const cpu = v.processors
    .map(
      (p) =>
        row(esc(p.id || "CPU") + " · VT-x / AMD-V", flag(p.extensions)) +
        row(t("Включено в прошивке", "Enabled in firmware"), flag(p.firmware)) +
        row("SLAT", flag(p.slat)),
    )
    .join("");
  const files =
    h.pageFiles == null
      ? note(na())
      : h.pageFiles.length === 0
        ? note(
            t(
              "Windows не сообщает об активных файлах подкачки.",
              "Windows reported no active page files.",
            ),
          )
        : h.pageFiles
            .map(
              (f) =>
                row(esc(f.path || na()), count(f.allocated, " MB")) +
                row(
                  t("Используется / пик", "In use / peak"),
                  count(f.used, " MB") + " / " + count(f.peak, " MB"),
                ) +
                row(t("Временный файл", "Temporary file"), yesNo(f.temporary)),
            )
            .join("");
  return (
    panel(
      t("Виртуализация", "Virtualization"),
      row(
        t("Обнаружен гипервизор", "Hypervisor present"),
        yesNo(v.hypervisor),
      ) +
        row(
          t(
            "Защита на основе виртуализации (VBS)",
            "Virtualization-based security (VBS)",
          ),
          statuses[v.vbs] ?? na(),
        ) +
        row(
          t("Целостность памяти активна", "Memory integrity running"),
          yesNo(v.memoryIntegrity),
        ) +
        (cpu || note(na())) +
        note(
          t(
            "Гипервизор может скрыть возможности процессора. Эти данные не определяют, установлен ли компонент Hyper-V. NOVA не меняет параметры UEFI или защиты.",
            "A hypervisor may mask CPU flags. These readings cannot determine whether the Hyper-V feature is installed. NOVA leaves UEFI and security settings unchanged.",
          ),
        ),
      "Cpu",
    ) +
    panel(
      t("Файлы подкачки", "Page files"),
      files +
        note(
          t(
            "Показаны текущие значения Windows. Для большинства ПК оставьте автоматический выбор размера.",
            "Current Windows readings. Keep system-managed sizing for most PCs.",
          ),
        ) +
        btn(
          "pagefile",
          t("Открыть параметры Windows", "Open Windows settings"),
          "ArrowUpRight",
        ),
      "Database",
    )
  );
}
