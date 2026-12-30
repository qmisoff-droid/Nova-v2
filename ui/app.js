const $ = (s) => document.querySelector(s);
const pref = Object.assign(
  { lang: "ru", theme: "dark", hue: 317, compact: false, advanced: false },
  (() => {
    try {
      return JSON.parse(localStorage.getItem("nova") || "{}");
    } catch {
      return {};
    }
  })(),
);
const t = (ru, en) => (pref.lang === "ru" ? ru : en);
const esc = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const icon = (name, size = 18) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name] || paths.Info}</svg>`;
const btn = (action, text, ico = "", style = "", disabled = false) =>
  `<button class="${style}" data-action="${esc(action)}" ${disabled ? "disabled" : ""}>${ico ? icon(ico) : ""}${text}</button>`;
const ib = (action, ico, label, style = "") =>
  `<button data-action="${action}" class="icon ${style}" aria-label="${esc(label)}" title="${esc(label)}">${icon(ico, 19)}</button>`;
const badge = (label, kind = "") =>
  `<span class="badge ${kind}">${label}</span>`;
const row = (label, value, ico = "") =>
  `<div class="row"><span>${ico ? icon(ico, 16) : ""}${label}</span><b title="${esc(value || na())}">${esc(value || na())}</b></div>`;
const na = () => t("Нет данных", "Unavailable");
const unit = () => t("ГБ", "GB");
const gb = (n, d = 1) =>
  n == null ? "—" : (n / 2 ** 30).toFixed(d) + " " + unit();
const rate = (n) =>
  n == null
    ? "—"
    : n >= 1048576
      ? (n / 1048576).toFixed(1) + t(" МБ/с", " MB/s")
      : Math.round(n / 1024) + t(" КБ/с", " KB/s");
const pc = (n) => (n == null ? "—" : Math.round(n) + "%");
const uptime = (n) =>
  n == null
    ? "—"
    : Math.floor(n / 3600) +
      t(" ч ", " h ") +
      (Math.floor(n / 60) % 60) +
      t(" мин", " min");
const time = (n) => new Date(n).toLocaleString(t("ru-RU", "en-GB"));
const colors = [317, 262, 205, 158, 24];
let state = { values: {}, inventory: {}, events: [], history: [], latest: {} },
  page = "home",
  samples = [],
  metric = "cpu",
  hover = null,
  step = 0,
  search = "",
  category = "all",
  profile = "balanced",
  job = null,
  toastTimer,
  confirmFn,
  sessionStart = Date.now(),
  bench = "cpu";
const selected = new Set();
const pages = () => ({
  frames: ["Gamepad2", "FrameLab"],
  insights: ["Activity", t("Наблюдение","Insights")],
  recovery: ["ShieldCheck", t("Восстановление","Recovery")],
  advisor: ["Lightbulb", t("Рекомендации","Advisor")],
  home: ["LayoutDashboard", t("Обзор", "Overview")],
  setup: ["WandSparkles", t("Мастер настройки", "Setup wizard")],
  tweaks: ["SlidersHorizontal", t("Оптимизация", "Optimization")],
  store: ["Blocks", t("Приложения", "Apps")],
  diagnostics: ["HeartPulse", t("Диагностика", "Diagnostics")],
  power: ["Zap", t("Питание", "Power")],
  driverCenter: ["CircuitBoard", t("Драйверы", "Drivers")],
  bench: ["Sparkles", t("Скоро", "Coming soon")],
  history: ["History", t("История", "History")],
  settings: ["Settings", t("Настройки", "Settings")],
});
function problems() {
  const i = state.inventory;
  return [
    ...(i.disks || [])
      .filter((d) => ["Warning", "Unhealthy"].includes(d.health))
      .map((d) => d.name + " · " + d.health),
    ...(state.drivers || []).map(
      (d) => d.Name + " · " + d.ConfigManagerErrorCode,
    ),
    ...(state.health?.smart || [])
      .filter((s) => s.predicted)
      .map((s) => "SMART · " + s.name),
    ...(i.reboot || state.reboot
      ? [t("Windows ожидает перезагрузки", "Windows requires a restart")]
      : []),
    ...(i.volumes || [])
      .filter((d) => d.size && d.free < d.size * 0.05)
      .map((d) => d.name + " " + t("осталось менее 5%", "less than 5% free")),
  ];
}
function sidebar() {
  const nav = (id) => {
    const [ico, label] = pages()[id];
    return `<button title="${label}" data-action="go:${id}" class="nav ${id === page ? "active" : ""}">${icon(ico, 19)}<span>${label}</span></button>`;
  };
  const oldScroll = $("aside").scrollTop;
  $("aside").innerHTML =
    `<div class="brand"><svg viewBox="0 0 42 36" width="38" height="34"><defs><linearGradient id="brand"><stop stop-color="#fff"/><stop offset="1" stop-color="var(--pink)"/></linearGradient></defs><path fill="url(#brand)" d="M1 32 12 4h8l10 17L36 4h6L32 32h-7L14 14 8 32Z"/><path fill="var(--pink)" d="m11 32 5-13 4 7-2 6z"/></svg><strong>NOVA</strong>${ib("fold", "PanelLeft", t("Меню", "Menu"))}</div>
 <div class="navlabel">${t("Главное", "Main")}</div>${["home","advisor","setup","tweaks","store"].map(nav).join("")}
 <div class="navlabel">${t("Инструменты", "Tools")}</div>${["frames","insights","power","driverCenter","diagnostics","recovery","history","bench"].map(nav).join("")}
 <div class="spacer"></div>${nav("settings")}
 <div class="version"><i></i><span>NOVA OS Toolkit</span><small>v3.0 RC</small></div>`;
  $("aside").scrollTop=oldScroll;
}
function heading() {
  const alert = problems().length + state.events.filter((e) => !e.ok).length;
  const scanned =
    state.inventory.windows &&
    state.inventory.disks?.length &&
    state.drivers !== null;
  $("header").innerHTML =
    `<div class="heading"><h1>${page === "home" ? t("Обзор системы", "System overview") : pages()[page][1]}</h1>
 <div class="subtitle">${esc(state.latest.host)}<em>·</em>${esc(state.inventory.windows || (state.windows ? (state.events.some((e) => e.action === "scan" && !e.ok) ? na() : t("Загрузка Windows…", "Loading Windows…")) : t("Режим просмотра", "Preview mode")))}</div></div>
 <div class="spacer"></div>
 ${alert ? btn("notifications", alert + " " + t("увед.", "alerts"), "TriangleAlert", "warn chip") : scanned ? btn("notifications", t("Нет предупреждений", "No alerts"), "ShieldCheck", "status chip") : ""}
 ${miniMode?ib("desk:mini","PanelsTopLeft",t("Развернуть","Restore"),"round"):""}
 ${ib("commands","Search",t("Поиск · Ctrl K","Search · Ctrl K"),"round")}
 ${page==="home"?ib("workspace","PanelsTopLeft",t("Виджеты","Widgets"),"round"):""}
 ${ib("scan", "RefreshCw", t("Обновить", "Refresh"), "round " + (job?.action === "scan" ? "spin" : ""))}
 ${ib("notifications", "Bell", t("Уведомления", "Notifications"), "round " + (alert ? "dot" : ""))}
 <div class="window">${ib("win:min", "Minus", t("Свернуть", "Minimize"))}${ib("win:max", "Square", t("Развернуть", "Maximize"))}${ib("win:close", "X", t("Закрыть", "Close"))}</div>`;
}
function volume() {
  const i = state.inventory;
  return state.latest.space || i.volumes?.find((d) => d.name === i.drive);
}
function stats() {
  const a = state.latest,
    i = state.inventory,
    d = volume();
  return {
    cpu: [
      "Cpu",
      t("Процессор", "Processor"),
      a.cpu,
      [
        a.mhz ? (a.mhz / 1000).toFixed(2) + t(" ГГц", " GHz") : na(),
        a.temp != null ? Math.round(a.temp) + " °C" : "— °C",
      ].join("  ·  "),
    ],
    gpu: [
      "CircuitBoard",
      t("Видеокарта", "Graphics"),
      a.gpu,
      a.vram == null ? "VRAM · " + na() : "VRAM · " + gb(a.vram),
    ],
    ram: [
      "MemoryStick",
      t("Память", "Memory"),
      a.ram,
      gb(a.used).split(" ")[0] + " / " + gb(a.capacity, 0),
    ],
    disk: [
      "HardDrive",
      t("Диск", "Disk") + (d ? " " + d.name : ""),
      d?.size ? 100 * (1 - d.free / d.size) : null,
      d ? gb(d.size - d.free, 0).split(" ")[0] + " / " + gb(d.size, 0) : na(),
    ],
  };
}
function cards() {
  return Object.entries(stats())
    .map(
      ([
        k,
        [ico, label, n, description],
      ]) => `<button class="panel metric" data-action="detail:${k}" style="--c:var(--${k})">
 <div><div class="mname">${icon(ico, 18)}${label}</div><strong>${pc(n)}</strong><small>${description}</small></div>
 <svg class="ring" width="72" height="72" viewBox="0 0 72 72"><circle cx="36" cy="36" r="30"/><circle cx="36" cy="36" r="30" pathLength="100" stroke-dasharray="${n ?? 0} 100"/></svg></button>`,
    )
    .join("");
}
function summary() {
  const a = state.latest,
    i = state.inventory;
  return (
    row("Windows", i.windows?.replace("Microsoft ", "") || na(), "AppWindow") +
    row(t("Плата", "Board"), i.board, "CircuitBoard") +
    row("BIOS", i.bios, "Database") +
    row(t("Время работы", "Uptime"), uptime(a.uptime), "Clock3") +
    `<div class="row"><span>${icon("Wifi", 16)}${t("Сеть", "Network")}</span><b class="traffic">${icon("ArrowRight", 14)}${rate(a.down)} ${icon("ArrowRight", 14)}${rate(a.up)}</b></div>`
  );
}
function home() {
  const quick = (id, ico, label) =>
    `<button class="quick" data-action="${id}">${icon(ico, 18)}${label}${icon("ChevronRight", 15)}</button>`;
  return `<section class="grid dashboard">
 <article class="panel hero"><canvas id="ribbon"></canvas><div class="heroCopy">
 <div class="kicker">${icon("Sparkles", 15)} NOVA OS TOOLKIT</div>
 <h2>${t("Настройка Windows", "Windows setup")}</h2>
 <p>${t("Подготовьте ПК к работе и играм за 6 шагов.", "Get your PC ready for work and play in 6 steps.")}</p>
 ${btn("go:setup", t("Запустить мастер", "Start setup") + icon("ArrowUpRight", 17), "", "primary")}</div></article>
 <article class="panel quicklist"><h3>${t("Быстрые действия", "Quick actions")}</h3>
 ${quick("go:diagnostics", "ScanLine", t("Проверить систему", "Check system"))}
 ${quick("open:storage", "Trash2", t("Очистка диска", "Disk cleanup"))}
 ${quick("restore", "RotateCcw", t("Точка восстановления", "Restore point"))}</article>
 <div id="metrics">${cards()}</div>
 <article class="panel plot"><div class="line"><h3>${t("Нагрузка", "Performance")}</h3><span class="live"><i></i>${t("Сейчас", "Live")}</span>
 <div class="spacer"></div><div id="tabs">${tabs()}</div></div>
 <div class="chart"><canvas id="chart"></canvas><div id="tip" hidden></div></div></article>
 <article class="panel sys"><div class="line"><h3>${t("О системе", "System info")}</h3><div class="spacer"></div>${ib("detail:all", "ArrowUpRight", t("Подробнее", "Details"))}</div><div id="summary">${summary()}</div></article>
 </section>`;
}
function tabs() {
  return ["cpu", "gpu", "ram"]
    .map((k) =>
      btn(
        "metric:" + k,
        k.toUpperCase(),
        "",
        "tab " + (metric === k ? "selected" : ""),
      ),
    )
    .join("");
}
function readings(k) {
  const a = state.latest,
    i = state.inventory;
  const info = {
    cpu:
      row("CPU", a.model) +
      row(
        t("Ядра / потоки", "Cores / threads"),
        count(i.cores) + " / " + count(i.threads),
      ) +
      row(
        "NOVA · CPU / RAM",
        count(a.novaCPU?.toFixed(1), "%") + " / " + count(a.novaMB, " MB"),
      ) +
      row(t("Частота", "Frequency"), a.mhz ? a.mhz + " MHz" : na()) +
      row(
        t("Температура", "Temperature"),
        a.temp != null ? a.temp + " °C" : na(),
      ),
    gpu:
      row("GPU", i.gpuModels?.join(", ")) +
      row(t("Температура ядра", "Core temperature"), count(a.gpuTemp, " °C")) +
      (i.video || [])
        .map(
          (d) =>
            row(esc(d.Name), d.DriverVersion) +
            row(
              t("Экран", "Display"),
              d.CurrentHorizontalResolution
                ? d.CurrentHorizontalResolution +
                    " × " +
                    d.CurrentVerticalResolution +
                    " · " +
                    count(d.CurrentRefreshRate, " Hz")
                : na(),
            ),
        )
        .join("") +
      row(t("Макс. загрузка движка", "Busiest engine"), pc(a.gpu)) +
      row(t("Занято VRAM, всего", "VRAM in use, total"), gb(a.vram)),
    ram:
      row("RAM", gb(a.capacity)) +
      (i.modules || [])
        .map((d) =>
          row(
            esc(d.Manufacturer || "DIMM"),
            gb(d.Capacity) +
              " · " +
              count(d.ConfiguredClockSpeed, " MT/s") +
              " · " +
              esc(d.PartNumber || ""),
          ),
        )
        .join("") +
      row(t("Занято", "Used"), gb(a.used)),
    disk: diskInfo(),
  };
  return k === "all"
    ? Object.values(info).join("") +
        summary() +
        row(t("Сборка", "Build"), i.build) +
        row(t("Поиск обновлений", "Last update search"), i.lastUpdate)
    : row(
        k === "disk"
          ? t("Занято на диске", "Space used")
          : t("Нагрузка", "Utilization"),
        pc(stats()[k][2]),
      ) + info[k];
}
function detail(k) {
  modal(
    k === "all" ? t("Сведения о ПК", "PC details") : stats()[k][1],
    (k === "all" ? "" : '<canvas id="liveChart"></canvas><div hidden></div>') +
      '<div id="liveData" data-key="' +
      k +
      '"></div>',
  );
  updateDetails();
}
function updateDetails() {
  const target = $("dialog[open] #liveData");
  if (!target) return;
  const k = target.dataset.key;
  target.innerHTML = readings(k);
  if (k !== "all") chart($("#liveChart"), samples, k, null);
}
function draw() {
  if ($("#chart")) chart($("#chart"), samples, metric, hover);
}
function render(reset = false) {
  document.documentElement.lang = pref.lang;
  document.body.className = pref.theme + (pref.compact ? " compact" : "");
  document.body.style.setProperty("--hue", pref.hue);
  sidebar();
  heading();
  const root = $("#content");
  root.innerHTML = {
    home,
    frames: framesView,
    insights: insightsView,
    recovery: recoveryView,
    advisor: advisorView,
    setup: wizardView,
    tweaks: tuning,
    power: powerPage,
    driverCenter,
    store,
    diagnostics,
    bench: future,
    history: historyView,
    settings,
  }[page]();
  root.querySelectorAll(".toggle").forEach((control) => {
    const id = control.dataset.action.split(":")[1];
    control.setAttribute("role", "switch");
    control.setAttribute(
      "aria-label",
      id ? definitions()[id][1] : t("Расширенный режим", "Advanced mode"),
    );
    control.setAttribute(
      "aria-checked",
      String(control.classList.contains("on")),
    );
  });
  if (reset) {
    root.scrollTop = 0;
    root.animate(
      [
        { opacity: 0.3, transform: "translateY(5px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 225 },
    );
  }
  if (page === "home") {
    arrangeWidgets();
    ribbon($("#ribbon"));
    draw();
    $("#chart").onmousemove = (e) => {
      hover = e.offsetX;
      draw();
    };
    $("#chart").onmouseleave = () => {
      hover = null;
      draw();
    };
  }
}

const section = (title, body, ico = "") =>
  `<article class="panel block"><h3>${ico ? icon(ico, 19) : ""}${title}</h3>${body}</article>`;
const item = (title, sub, actions = "") =>
  `<div class="item"><div><h4>${title}</h4><p>${sub}</p></div><div class="actions">${actions}</div></div>`;
const openBtn = (target, label) =>
  btn("open:" + target, label || t("Открыть", "Open"), "ArrowUpRight");
const undoBtn = (uid) => btn("undo:" + uid, t("Отменить", "Undo"), "Undo2");
const profileNames = () => ({
  balanced: t("Сбалансированный", "Balanced"),
  gaming: t("Игровой", "Gaming"),
  laptop: t("Ноутбук", "Laptop"),
});
function definitions() {
  return {
    ...extraDefs(),
    glass: [
      "Monitor",
      t("Прозрачность", "Transparency"),
      t("Внешний вид", "Appearance"),
      t(
        "Добавляет глубину панелям Windows. Увеличивает нагрузку на графику.",
        "Adds depth to Windows panels. Uses more GPU resources.",
      ),
    ],
    dark: [
      "Moon",
      t("Тёмный режим приложений", "Dark apps"),
      t("Внешний вид", "Appearance"),
      t(
        "Снижает яркость фона. Поддерживается не всеми приложениями.",
        "Dims app backgrounds. Some apps ignore this preference.",
      ),
      true,
    ],
    extensions: [
      "FileText",
      t("Расширения файлов", "File extensions"),
      t("Проводник", "Explorer"),
      t(
        "Показывает тип файла. При переименовании можно случайно изменить расширение.",
        "Shows file types. Extensions can be accidentally renamed.",
      ),
      true,
    ],
    ads: [
      "Lock",
      t("Рекламный идентификатор", "Advertising ID"),
      t("Конфиденциальность", "Privacy"),
      t(
        "Разрешает персонализацию рекламы. Снижает приватность.",
        "Enables personalized advertising. Reduces privacy.",
      ),
    ],
    game: [
      "Gamepad2",
      t("Игровой режим", "Game Mode"),
      t("Игры", "Gaming"),
      t(
        "Приоритет ресурсам игры. Возможна задержка фоновых задач.",
        "Prioritizes gaming. May delay background tasks.",
      ),
    ],
    record: [
      "Camera",
      t("Запись игр Game DVR", "Game DVR recording"),
      t("Производительность", "Performance"),
      t(
        "Позволяет сохранять клипы. При записи расходует память и ресурсы GPU.",
        "Allows capturing clips. Recording uses storage and GPU resources.",
      ),
    ],
    power: [
      "Zap",
      t("Схема питания", "Power plan"),
      t("Энергопотребление", "Energy"),
      t(
        "Высокая производительность увеличивает нагрев. Экономия энергии ограничивает скорость. Доступность зависит от ПК.",
        "High performance increases heat. Power saver limits speed. Availability depends on your PC.",
      ),
    ],
    startup: [
      "Rocket",
      t("Запуск NOVA при входе", "Start NOVA at sign-in"),
      t("Автозагрузка", "Startup"),
      t(
        "Мониторинг сразу после входа. Увеличивает время запуска. Доступно в собранном приложении.",
        "Start monitoring at sign-in. Adds startup load. Packaged app only.",
      ),
    ],
  };
}
function valueLabel(key, value) {
  if (value === undefined) return na();
  if (value === null) return t("По умолчанию", "Default");
  if (key === "power" && state.power?.available.some((p) => p.id === value))
    return state.power.available.find((p) => p.id === value).name;
  if (key === "power")
    return (
      {
        balanced: t("Баланс", "Balanced"),
        gaming: t("Высокая производительность", "High performance"),
        laptop: t("Экономия энергии", "Power saver"),
      }[Object.keys(state.schemes).find((k) => state.schemes[k] === value)] ||
      t("Другая схема", "Other plan")
    );
  return Boolean(value) !== !!definitions()[key][4]
    ? t("Вкл.", "On")
    : t("Выкл.", "Off");
}
function tweakRows(keys) {
  return keys
    .map((k) => {
      const [ico, name, group, desc, reverse] = definitions()[k],
        v = supported(k) ? state.values[k] : undefined;
      const last = state.history.find(
        (e) => e.id === k && e.state === "done" && !e.undoId,
      );
      const controls =
        k === "power"
          ? btn("plans", t("Выбрать", "Choose"), "", "", v === undefined)
          : btn(
              "toggle:" + k,
              `<span></span>`,
              "",
              "toggle " + (v != null && Boolean(v) !== !!reverse ? "on" : ""),
              v === undefined,
            );
      return item(
        `<span class="titleico">${icon(ico, 17)}${name}</span> ${badge(esc(valueLabel(k, v)))}`,
        group + " · " + desc + metadata(k),
        (last && last.value === v
          ? ib("undo:" + last.uid, "Undo2", t("Отменить", "Undo"))
          : "") + controls,
      );
    })
    .join("");
}
function changeRows(obj) {
  return Object.entries(obj)
    .map(([k, v]) =>
      row(
        definitions()[k][1],
        valueLabel(k, state.values[k]) + " → " + valueLabel(k, v),
      ),
    )
    .join("");
}
function filteredProfile() {
  return Object.fromEntries(
    Object.entries(state.profiles[profile]).filter(
      ([k, v]) =>
        k !== "power" || state.power?.available.some((x) => x.id === v),
    ),
  );
}
function profiles() {
  return section(
    t("Профили", "Profiles"),
    `<div class="choices">${Object.entries(profileNames())
      .map(([k, v], i) =>
        btn(
          "profile:" + k,
          v,
          ["SlidersHorizontal", "Gamepad2", "Laptop"][i],
          profile === k ? "selected" : "",
        ),
      )
      .join("")}</div>
 ${changeRows(filteredProfile())}<div class="actions end">${btn("review", t("Проверить и применить", "Review and apply"), "ListChecks", "primary")}</div>`,
    "Layers",
  );
}
function appGrid() {
  const entries = state.catalog.filter(
    ([id, name, , , group]) =>
      (category === "all" ||
        category === group ||
        (category === "favorites" && pref.favorites?.includes(id)) ||
        (category === "installed" && state.apps?.installed[id]) ||
        (category === "upgrades" && state.apps?.upgrades?.[id])) &&
      (name + " " + id).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    entries
      .map(
        ([id, name, ico, c, group]) =>
          `<div class="appbox"><button class="app ${selected.has(id) ? "selected" : ""}" data-action="pick:${id}" aria-pressed="${selected.has(id)}"><span class="tile" style="--c:${c}">${brands[id] ? '<svg width="23" height="23" viewBox="0 0 24 24" fill="currentColor"><path d="' + brands[id] + '"/></svg>' : icon(ico, 23)}</span><div>${name}<small>${state.apps?.upgrades?.[id] ? t("Обновить", "Upgrade") : esc(state.apps?.installed[id] || (pref.advanced ? id : groups()[group]))}</small></div>${icon(selected.has(id) ? "Check" : "Plus")}</button><div class="appmeta">${btn("site:" + id, esc(state.licenses?.[id]?.license || id), "ExternalLink", "terms")}${ib("favorite:" + id, "Star", t("Избранное", "Favorite"), pref.favorites?.includes(id) ? "starred" : "")}</div></div>`,
      )
      .join("") || `<p>${t("Ничего не найдено", "No matches")}</p>`
  );
}
function groups() {
  return {
    all: t("Все", "All"),
    monitor: t("Мониторинг", "Monitoring"),
    favorites: t("Избранное", "Favorites"),
    installed: t("Установлены", "Installed"),
    upgrades: t("Обновления", "Updates"),
    web: t("Браузеры", "Browsers"),
    tools: t("Утилиты", "Tools"),
    chat: t("Общение", "Chat"),
    play: t("Игры", "Gaming"),
    media: t("Медиа", "Media"),
    runtime: t("Компоненты", "Runtimes"),
  };
}
function installable() {
  return [...selected].filter((id) => !state.apps?.installed[id]);
}
function store() {
  return `<section class="panel block"><div class="line"><label class="search">${icon("Search")}<input id="search" value="${esc(search)}" placeholder="${t("Найти приложение", "Find an app")}"></label><div class="spacer"></div>
 ${btn("apps", t("Проверить", "Check"), "RefreshCw")}${page === "store" && [...selected].some((id) => state.apps?.upgrades?.[id]) ? btn("upgrade", t("Обновить", "Upgrade"), "Upload") : ""}
 ${btn("install", t("Установить", "Install") + " · " + installable().length, "Download", "primary", !installable().length || state.inventory.winget === false)}</div>
 ${state.inventory.winget === false ? "<p>" + t("WinGet не найден. Установите «Установщик приложений» из Microsoft Store.", "WinGet missing. Install App Installer from Microsoft Store.") + "</p>" : ""}
 <div class="choices wrap">${Object.entries(groups())
   .map(([k, v]) =>
     btn("category:" + k, v, "", category === k ? "selected" : ""),
   )
   .join("")}</div>
 ${!state.apps && ["installed", "upgrades"].includes(category) ? note(t("Нажмите «Проверить» для поиска через WinGet.", "Select Check to query WinGet.")) : ""}${state.apps && state.apps.upgrades === null ? note(t("Не удалось получить обновления.", "Upgrade list unavailable.")) : ""}<div id="apps">${appGrid()}</div><div class="line wrap end"><small>${t("На сайте издателя", "Publisher downloads")}</small>${btn("site:rtss", "RTSS", "ArrowUpRight")}${btn("site:mark", "3DMark", "ArrowUpRight")}${btn("site:battle", "Battle.net", "ArrowUpRight")}</div></section>`;
}
function diskInfo() {
  const i = state.inventory;
  return (
    ((i.disks || [])
      .map((d) =>
        row(
          esc(d.name) + " · " + esc(d.type),
          gb(d.size, 0) + " · " + (d.health || na()),
          "HardDrive",
        ),
      )
      .join("") || row(t("Состояние дисков", "Disk health"), na())) +
    (i.volumes || [])
      .map((v) => (v.name === i.drive ? volume() : v))
      .map((d) =>
        row(
          esc(d.name),
          gb(d.free) + t(" свободно из ", " free of ") + gb(d.size),
        ),
      )
      .join("")
  );
}
function updates() {
  return (
    item(
      "Windows Update",
      state.inventory.reboot
        ? t("Ожидается перезагрузка", "Restart pending")
        : t("Последний успешный поиск · ", "Last successful search · ") +
            esc(state.inventory.lastUpdate || na()),
      openBtn("updates"),
    ) +
    item(
      t("Необязательные обновления", "Optional updates"),
      t(
        "Проверьте доступные драйверы в Windows Update.",
        "Check Windows Update for drivers.",
      ),
      openBtn("optional"),
    ) +
    item(
      t("Устройства с ошибками", "Device errors"),
      state.drivers === null
        ? t("Проверка ещё не проводилась", "Not checked yet")
        : String(state.drivers.length),
      btn("drivers", t("Проверить", "Scan"), "ScanLine"),
    ) +
    (state.drivers || [])
      .map((d) => row(esc(d.Name), String(d.ConfigManagerErrorCode)))
      .join("")
  );
}
function diagnostics() {
  return `<section class="stack">${healthPanel()}${panel("DISM · SFC", item("DISM", t("Хранилище компонентов", "Component store"), btn("dism", t("Анализ", "Analyze"), "ScanLine") + btn("repair", t("Восстановить", "Repair"), "RotateCcw")) + item("SFC /scannow", t("Сначала выполните SFC /verifyonly ниже.", "Run SFC /verifyonly below first."), btn("fixSfc", t("Исправить", "Repair"), "ShieldCheck")), "ShieldCheck")}${section(t("Накопители", "Storage"), diskInfo() + `<div class="end">${btn("scan", t("Обновить", "Refresh"), "RefreshCw")}</div>`, "HardDrive")}
 ${section(t("Обновления и драйверы", "Updates and drivers"), updates(), "Download")}
 ${section(
   t("Системные инструменты", "System tools"),
   item(
     t("Целостность системных файлов", "System file integrity"),
     t(
       "SFC /verifyonly · результат в окне Windows, без исправлений.",
       "SFC /verifyonly · results in the Windows console, no repairs.",
     ),
     btn("sfc", t("Проверить", "Verify"), "ShieldCheck"),
   ) +
     item(
       t("Точка восстановления", "Restore point"),
       t(
         "Создайте перед изменениями. Требуется включённая защита системы.",
         "Create before making changes. System Protection must be on.",
       ),
       btn("restore", t("Создать", "Create"), "RotateCcw"),
     ) +
     item(
       t("Отчёт JSON", "JSON report"),
       t(
         "Включает имя ПК, оборудование, проверки и журнал изменений. Хранится локально.",
         "Includes PC name, hardware, scans and change history. Saved locally.",
       ),
       btn("export", t("Экспорт", "Export"), "Save"),
     ),
   "ShieldCheck",
 )}</section>`;
}
const actions = () => ({
  ...moreActions(),
  scan: t("Сведения о системе", "System information"),
  settings: t("Настройки", "Settings"),
  drivers: t("Проверка устройств", "Device check"),
  restore: t("Точка восстановления", "Restore point"),
  sfc: "SFC /verifyonly",
  apply: t("Применение настроек", "Apply settings"),
  undo: t("Откат", "Undo"),
  install: t("Установка приложений", "Install apps"),
  package: "WinGet",
});
const errors = () => ({
  Unsupported: t("Параметр недоступен на этом ПК.", "Unsupported on this PC."),
  Range: t(
    "Проверьте диапазоны и минимальное значение CPU.",
    "Check input ranges and CPU minimum.",
  ),
  Rejected: t(
    "INF отклонён. Проверьте класс, Hardware ID, подпись CAT и целостность копии.",
    "INF rejected. Check class, Hardware ID, CAT signature and backup integrity.",
  ),
  WinGet: t(
    "Проверьте Установщик приложений, источник winget, сеть и журнал WinGet.",
    "Check App Installer, the winget source, connectivity and WinGet logs.",
  ),
  UpdateFailed: t(
    "Проверьте подключение и Центр обновления. Обновите список драйверов.",
    "Check connectivity and Windows Update. Refresh driver offers.",
  ),
  DriverFailed: t(
    "Проверьте доступ к локальной копии и журнал SetupAPI в Windows.",
    "Check local backup access and the Windows SetupAPI log.",
  ),
  PlanFailed: t(
    "Windows не подтвердила параметры схемы. Обновите список и проверьте ограничения питания.",
    "Plan not verified. Refresh plans and check power policy restrictions.",
  ),
  Analyze: t(
    "Сначала запустите соответствующую проверку SFC или DISM.",
    "Run the matching SFC or DISM scan first.",
  ),
  timeout: t(
    "Превышено время ожидания. Повторите проверку.",
    "Timed out. Retry the check.",
  ),
  Windows: t(
    "Доступно в приложении для Windows",
    "Available in the Windows app",
  ),
  Busy: t("Дождитесь завершения операции", "Wait for the task to finish"),
  conflict: t(
    "Значение изменилось. Проверьте текущие настройки.",
    "A value changed. Check the current settings.",
  ),
  failed: t("Не удалось выполнить операцию", "Operation failed"),
  missing: t("Компонент не найден", "Component missing"),
  cancelled: t("Остановлено", "Cancelled"),
});
function eventsSince(n) {
  return (
    state.events
      .filter((e) => e.date >= n)
      .map((e) =>
        row(
          time(e.date) + " · " + esc(actions()[e.action] || e.action),
          e.action === "package"
            ? e.detail
            : e.ok
              ? t("Завершено", "Completed")
              : errors()[e.detail] || errors().failed,
          e.ok ? "CircleCheck" : "TriangleAlert",
        ),
      )
      .join("") || `<p>${t("Пока нет действий", "No actions yet")}</p>`
  );
}
function changeHistory(n = 0) {
  return (
    state.history
      .filter((e) => e.date >= n)
      .map((e) =>
        item(
          esc(definitions()[e.id]?.[1]) +
            " " +
            badge(
              {
                failed: t("Ошибка", "Failed"),
                pending: t("Не проверено", "Unverified"),
                done: e.undoId
                  ? t("Откат", "Rollback")
                  : t("Применено", "Applied"),
                undone: t("Отменено", "Undone"),
              }[e.state],
            ),
          time(e.date) +
            " · " +
            valueLabel(e.id, e.before) +
            " → " +
            valueLabel(e.id, e.value),
          e.state === "done" && !e.undoId ? undoBtn(e.uid) : "",
        ),
      )
      .join("") || `<p>${t("Нет изменений", "No changes")}</p>`
  );
}
function historyView() {
  return `<section class="stack">${section(t("История изменений", "Changes"), changeHistory(), "History")}${section(t("В этом сеансе", "This session"), eventsSince(0), "Activity")}</section>`;
}
function settings() {
  return section(
    t("Интерфейс", "Interface"),
    item(
      t("Тема", "Theme"),
      t("Оформление NOVA", "NOVA appearance"),
      ["dark", "light"]
        .map((v, i) =>
          btn(
            "theme:" + v,
            i ? t("Светлая", "Light") : t("Тёмная", "Dark"),
            i ? "Sun" : "Moon",
            v === pref.theme ? "selected" : "",
          ),
        )
        .join(""),
    ) +
      item(
        t("Акцент", "Accent"),
        t("Цвет элементов и подсветки", "Controls and lighting"),
        colors
          .map(
            (v) =>
              `<button class="color" aria-label="Hue ${v}" style="--swatch:${v}" data-action="hue:${v}">${v === pref.hue ? icon("Check") : ""}</button>`,
          )
          .join(""),
      ) +
      item(
        t("Язык", "Language"),
        "Русский / English",
        btn("lang:ru", "Русский", "", pref.lang === "ru" ? "selected" : "") +
          btn("lang:en", "English", "", pref.lang === "en" ? "selected" : ""),
      ) +
      item(
        t("Расширенный режим", "Advanced mode"),
        t(
          "Идентификаторы пакетов и исходные значения настроек",
          "Package IDs and raw preference values",
        ),
        btn(
          "advanced",
          "<span></span>",
          "",
          "toggle " + (pref.advanced ? "on" : ""),
        ),
      ) +
      item(
        "NOVA OS Toolkit · 3.0.0-rc.1",
        t(
          "Настройки и журнал сохраняются на этом ПК. Телеметрия не отправляется.",
          "Preferences and history stay on this PC. No telemetry is sent.",
        ),
      ),
    "Palette",
  );
}
function toast(text) {
  const element = $("#toast");
  clearTimeout(toastTimer);
  element.textContent = text;
  element.classList.add("show");
  toastTimer = setTimeout(() => element.classList.remove("show"), 4600);
}
function modal(title, body, ok, fn) {
  const d = $("dialog");
  confirmFn = fn;
  d.innerHTML = `<div class="line"><h3>${title}</h3><div class="spacer"></div>${ib("dismiss", "X", t("Закрыть", "Close"))}</div><div class="modalbody">${body}</div>${ok ? `<div class="actions end">${btn("dismiss", t("Отмена", "Cancel"))}${btn("confirm", ok, "", "primary")}</div>` : ""}`;
  if (!d.open) d.showModal();
}
async function request(action, arg) {
  const result = await window.nova.request(action, arg);
  if (result.error) {
    const more =
      result.error === "failed" && action === "restore"
        ? t(
            ". Проверьте защиту системы и дату последней точки.",
            ". Check System Protection and the last restore point.",
          )
        : result.error === "failed" && action === "apply"
          ? t(
              ". Проверьте частичные изменения в истории.",
              ". Check history for partial changes.",
            )
          : "";
    toast(
      (actions()[action] ? actions()[action] + " · " : "") +
        (errors()[result.error] || errors().failed) +
        more,
    );
    return ["insights","frames","recovery"].includes(action) ? null : false;
  }
  if (["insights","frames","recovery"].includes(action)) return result.data;
  if (action === "export" && !result.data) return false;
  if (!["open", "site", "pagefile", "window", "cancel"].includes(action))
    toast(
      action === "importDriver" || action === "restoreDriver"
        ? t(
            "PnPUtil завершён. Проверьте версию драйвера.",
            "PnPUtil finished. Check the active version.",
          )
        : t("Готово", "Done"),
    );
  return true;
}
function review(data) {
  const changed = Object.fromEntries(
    Object.entries(data).filter(([k, v]) => state.values[k] !== v),
  );
  if (!Object.keys(changed).length)
    return toast(t("Уже применено", "Already applied"));
  if (Object.keys(changed).some((k) => state.values[k] === undefined))
    return toast(na());
  const expected = { ...state.values };
  modal(
    t("Применить изменения?", "Apply changes?"),
    changeRows(changed) + recoveryTrialControls(changed) +
      `<p>${t("Для части настроек потребуется повторный вход. Откат доступен в истории.", "Some changes require signing in again. Undo is available in History.")}</p><label><input id="checkpoint" type="checkbox"> ${t("Сначала создать точку восстановления (UAC)", "Create a restore point first (UAC)")}</label>`,
    t("Применить", "Apply"),
    async () => {
      if ($("#checkpoint").checked && !(await request("restore"))) return;
      await recoveryApply(changed, expected);
    },
  );
}
function showTask() {
  $("#task").innerHTML = job
    ? `<div>${actions()[job.action]} ${esc(definitions()[job.label]?.[1] || job.label)} · ${job.i + 1}/${job.total}<progress ${job.total > 1 ? 'value="' + job.i + '" max="' + job.total + '"' : ""}></progress></div>${!["scanBackup", "scan", "devices", "apps", "offers", "network", "drivers", "health", "install", "upgrade", "apply"].includes(job.action) ? "" : btn("cancel", ["install", "upgrade", "apply"].includes(job.action) ? t("После текущего", "Stop after current") : t("Отменить", "Cancel"))}`
    : "";
}
function refresh() {
  if ($("#content input:focus, #content select:focus, #content textarea:focus")) {
    heading();
    return;
  }
  render();
}
function incoming(channel, data) {
  if (channel === "sample") {
    state.latest = data;
    samples.push({ ...data, disk: stats().disk[2] });
    updateDetails();
    if (samples.length > 64) samples.shift();
    if (page === "home" && $("#metrics")) {
      const next = document.createElement("template");
      next.innerHTML = cards();
      [...$("#metrics").children].forEach((el, i) => {
        el.innerHTML = next.content.children[i].innerHTML;
      });
      $("#summary").innerHTML = summary();
      draw();
    }
  } else if (channel === "state") {
    Object.assign(state, data);
    if (data.apps?.installed)
      for (const id of Object.keys(data.apps.installed)) {
        wizardApps.delete(id);
        if (!data.apps.upgrades?.[id]) selected.delete(id);
      }
    refresh();
  } else if (channel === "event") {
    state.events.unshift(data);
    if (data.action === "package" && data.ok) {
      selected.delete(data.detail);
      wizardApps.delete(data.detail);
    }
    if (!data.ok) heading();
  } else if (channel === "progress") {
    job = data;
    showTask();
    heading();
  } else if (channel === "busy") toast(errors().Busy);
}
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    search = e.target.value;
    $("#apps").innerHTML = appGrid();
  }
});
document.addEventListener("click", async (e) => {
  const button = e.target.closest("button[data-action]");
  if (!button || button.disabled) return;
  const [action, arg] = button.dataset.action.split(":");
  const close = () => $("dialog").close();
  const key = button.dataset.action.slice(action.length + 1);
  switch (action) {
    case "frame": return framesAction(key);
    case "insight": return insightsAction(key);
    case "recover": return recoveryAction(key);
    case "commands": return commandMenu();
    case "workspace": return widgetMenu();
    case "desk": return deskAction(key);
    case "go":
      if (arg === "setup" && !wizardDone) {
        chooseScenario(scenario);
        wizardDone = true;
        sessionStart = Date.now();
      }
      page = arg;
      if (
        arg === "driverCenter" &&
        state.devices == null &&
        state.windows &&
        !job
      )
        request("devices");
      hover = null;
      render(true);
      if (state.windows && arg==="insights") return insightsAction("refresh");
      return;
    case "win":
      return request("window", arg);
    case "dismiss":
      return close();
    case "confirm":
      close();
      return confirmFn?.();
    case "detail":
      return detail(arg);
    case "metric":
      metric = arg;
      $("#tabs").innerHTML = tabs();
      return draw();
    case "notifications": {
      const notices = [
        ...problems(),
        ...state.events
          .filter((e) => !e.ok)
          .map(
            (e) =>
              (actions()[e.action] || esc(e.action)) +
              " · " +
              (errors()[e.detail] || e.detail || errors().failed),
          ),
      ];
      return modal(
        t("Уведомления", "Notifications"),
        notices.map((s) => `<p>${esc(s)}</p>`).join("") ||
          `<p>${t("Новых уведомлений нет", "No notifications")}</p>`,
      );
    }
    case "lang":
    case "theme":
      pref[action] = arg;
      break;
    case "hue":
      pref.hue = Number(arg);
      break;
    case "fold":
      pref.compact = !pref.compact;
      break;
    case "advanced":
      pref.advanced = !pref.advanced;
      break;
    case "step":
      step = Number(arg);
      return render(true);
    case "finish":
      wizardDone = false;
      step = 0;
      page = "home";
      sessionStart = Date.now();
      return render(true);
    case "profile":
      profile = arg;
      return render();
    case "bench":
      bench = arg;
      return render();
    case "category":
      category = arg;
      return render();
    case "pick":
      selected.has(arg) ? selected.delete(arg) : selected.add(arg);
      return render();
    case "review":
      return review(filteredProfile());
    case "plans":
      page = "power";
      return render(true);
    case "toggle": {
      const v = state.values[arg];
      return review({
        [arg]:
          v == null
            ? (recommend[arg] ?? Number(!definitions()[arg][4]))
            : 1 - v,
      });
    }
    case "undo": {
      const entry = state.history.find((e) => e.uid === arg);
      return modal(
        t("Отменить изменение?", "Undo change?"),
        changeRows({ [entry.id]: entry.before }),
        t("Восстановить", "Restore"),
        () => request("undo", arg),
      );
    }
    case "install": {
      const ids = installable();
      return modal(
        t("Установка через WinGet", "Install via WinGet"),
        ids
          .map((id) => row(esc(state.catalog.find((a) => a[0] === id)[1]), id))
          .join("") +
          `<p>${t("Продолжая, вы принимаете лицензионные соглашения выбранных программ и источника winget. Установка требует интернета. Остановка очереди не удаляет уже установленные программы.", "By continuing you accept the selected package and winget source agreements. Internet required. Stopping the queue keeps installed apps.")}</p>`,
        t("Принимаю и устанавливаю", "Accept and install"),
        () => request("install", ids),
      );
    }
    case "restore":
    case "sfc":
      return modal(
        actions()[action],
        `<p>${t("Windows запросит права администратора.", "Windows will request administrator access.")} ${action === "sfc" ? t("Дождитесь отчёта в отдельном окне и нажмите Enter.", "Wait for the report in the console and press Enter.") : t("Если точка уже создавалась за последние 24 часа, Windows может отклонить запрос.", "Windows may refuse if a point was made within 24 hours.")}</p>`,
        t("Продолжить", "Continue"),
        () => request(action),
      );
    case "export":
      return modal(t("Полный отчёт","Full report"),
        "<p>"+t("В отчёте могут быть имя ПК, устройства, процессы и события. Для передачи другим людям выберите обезличенную сводку.","The report can contain host, device, process and event data. Use the private summary for sharing.")+"</p>"+btn("recover:preview",t("Обезличенная сводка","Private summary"),"Lock"),
        t("Сохранить полный JSON","Save full JSON"),()=>request("export", page === "setup" ? sessionStart : 0));
    case "scan":
    case "open":
    case "cancel":
    case "drivers":
      return request(action, arg);
    default:
      return customAction(action, arg);
  }
  try {
    localStorage.setItem("nova", JSON.stringify(pref));
  } catch {}
  showTask();
  render();
});
const observer = new ResizeObserver(() => {
  ribbon($("#ribbon"));
  draw();
});
observer.observe($("main"));
async function init() {
  if (window.nova) {
    const result = await window.nova.request("init");
    Object.assign(state, result.data);
    if (["ru", "en"].includes(state.language)) pref.lang = state.language;
    window.nova.listen(incoming);
  } else {
    window.nova = { request: async () => ({ error: "Windows" }) };
    state.catalog = [];
    state.schemes = {};
    state.profiles = { balanced: {}, gaming: {}, laptop: {} };
  }
  render();
  if (
    state.windows &&
    state.latest.host &&
    $("#metrics")?.children.length === 4
  )
    document.title = "NOVA · " + pages().home[1];
}
init();
