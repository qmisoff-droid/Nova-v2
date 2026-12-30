// Browser-only adapter. No IPC, shell, or OS APIs are used.
(function () {
  const gib = 2 ** 30,
    capacity = 32 * gib;
  let counter = 0,
    listener;
  const clamp = (x) => Math.max(3, Math.min(96, x));
  function sample(timestamp, index) {
    const cpu = clamp(
      34 +
        9 * Math.sin(index * 0.24) +
        8 * Math.sin(index * 0.68) +
        4 * Math.cos(index * 1.67),
    );
    const gpu = clamp(
      24 + 7 * Math.sin(index * 0.29) + 10 * Math.cos(index * 0.52),
    );
    const ram = clamp(46 + 2 * Math.sin(index * 0.18));
    return {
      time: timestamp,
      novaMB: 328,
      novaCPU: 0.6,
      disk: (100 * 543) / 953,
      gpuTemp: 52,
      cpu,
      gpu,
      ram,
      model: "AMD Ryzen 7 7800X3D",
      mhz: 4200 + Math.round(250 * Math.sin(index * 0.21)),
      temp: 47 + Math.round(3 * Math.sin(index * 0.34)),
      capacity,
      used: (capacity * ram) / 100,
      vram: 3.2 * gib,
      up: 24000 + Math.round(9000 * Math.sin(index * 0.6)),
      down: 170000 + Math.round(70000 * Math.cos(index * 0.24)),
      uptime: 15720,
      host: "NOVA · DEMO",
    };
  }
  const now = Date.now();
  const historySamples = Array.from({ length: 60 }, (_, i) =>
    sample(now - (59 - i) * 1000, i),
  );
  counter = 59;
  const state = {
    windows: false,
    registry: preview.registry,
    licenses: preview.licenses,
    power: {
      available: [
        {
          id: preview.schemes.balanced,
          name: "Windows Balanced",
          active: true,
        },
        { id: preview.schemes.gaming, name: "High Performance" },
        { id: preview.schemes.laptop, name: "Power Saver" },
      ],
      id: preview.schemes.balanced,
      values: {
        min: [5, 5],
        max: [100, 95],
        display: [900, 300],
        sleep: [3600, 900],
        boost: [1, 1],
      },
    },
    network: { dns: true, latency: [2, 1, 1, 2] },
    health: {
      automatic: true,
      pageMB: 8192,
      pageFiles: [
        {
          path: "C:\\pagefile.sys",
          allocated: 8192,
          used: 768,
          peak: 1536,
          temporary: false,
        },
      ],
      virtualization: {
        processors: [
          { id: "CPU0", extensions: true, firmware: true, slat: true },
        ],
        hypervisor: true,
        vbs: 2,
        memoryIntegrity: true,
      },
      storage: [
        {
          name: "NVMe SSD",
          temp: 38,
          wear: 4,
          hours: 1782,
          readErrors: 0,
          writeErrors: 0,
        },
      ],
      smart: [{ name: "NVMe SSD", predicted: false }],
      net: [{ name: "Realtek Ethernet", status: "Up", speed: "2.5 Gbps" }],
      processes: [
        { name: "obs64", cpu: 8.2, ram: 0.72 * gib },
        { name: "Discord", cpu: 2.1, ram: 0.49 * gib },
        { name: "NOVA", cpu: 0.6, ram: 328 * 1024 ** 2 },
      ],
      logs: [
        {
          source: "Service Control Manager",
          id: 7000,
          time: "2026-12-29 11:52",
        },
      ],
    },
    apps: {
      installed: {
        "CPUID.CPU-Z": "2.15",
        "7zip.7zip": "24.09",
        "Microsoft.PowerToys": "0.92.0",
      },
      upgrades: { "7zip.7zip": "24.09", "Microsoft.PowerToys": "0.92.0" },
    },
    offers: [
      {
        id: "wifi",
        hardware: "DEMO-WIFI",
        title: "Intel · Wi-Fi 6E · 23.110",
        accepted: true,
      },
    ],
    backup: [
      {
        uid: "audio",
        kind: "Audio",
        name: "RealtekHD.inf",
        hardware: "DEMO-AUDIO",
      },
      {
        uid: "net",
        kind: "Ethernet",
        name: "rt640x64.inf",
        hardware: "DEMO-LAN",
      },
    ],
    devices: [
      ["Display", "GeForce RTX 4070", "NVIDIA"],
      ["Net", "Ethernet Controller", "Realtek"],
      ["Net", "Wi-Fi 6E", "Intel"],
      ["Media", "High Definition Audio", "Realtek"],
      ["Bluetooth", "Bluetooth Adapter", "Intel"],
      ["System", "B650 Chipset", "AMD"],
      ["USB", "USB Host Controller", "AMD"],
      ["SCSIAdapter", "Standard NVMe Controller", "Microsoft"],
    ].map(([cls, Name, vendor], index) => ({
      Name,
      class: cls,
      vendor,
      provider: vendor,
      version: "DEMO · 1.0",
      ids: [
        "DEMO-" +
          ["GPU", "LAN", "WIFI", "AUDIO", "BT", "CHIP", "USB", "NVME"][index],
      ],
      signed: true,
      ConfigManagerErrorCode: 0,
    })),

    catalog: preview.catalog,
    schemes: preview.schemes,
    profiles: preview.profiles,
    values: {
      animations: 1,
      compactView: 0,
      systemDark: 0,
      taskview: 1,
      syncAds: 0,
      capture: 0,
      seconds: 0,
      glass: 1,
      dark: 0,
      extensions: 1,
      ads: 0,
      game: 1,
      record: 1,
      power: preview.schemes.balanced,
      startup: 0,
    },
    latest: historySamples.at(-1),
    inventory: {
      windows: "Windows 11 Pro",
      build: "26100",
      board: "ASUS TUF B650-PLUS",
      bios: "3024",
      drive: "C:",
      cores: 8,
      threads: 16,
      modules: [1, 2].map((n) => ({
        Manufacturer: "DIMM " + n,
        Capacity: 16 * gib,
        ConfiguredClockSpeed: 6000,
      })),
      video: [
        {
          Name: "GeForce RTX 4070",
          DriverVersion: "DEMO",
          CurrentHorizontalResolution: 2560,
          CurrentVerticalResolution: 1440,
          CurrentRefreshRate: 144,
        },
      ],
      gpuModels: ["NVIDIA GeForce RTX 4070"],
      disks: [
        { name: "NVMe SSD", type: "SSD", health: "Healthy", size: 1024 * gib },
      ],
      volumes: [{ name: "C:", size: 953 * gib, free: 410 * gib }],
      winget: true,
      license: 1,
      reboot: false,
      lastUpdate: "2026-12-29",
    },
    drivers: [],
    events: [],
    history: [
      {
        uid: "demo1",
        id: "extensions",
        before: 1,
        value: 0,
        date: now - 120000,
        state: "done",
      },
      {
        uid: "demo2",
        id: "ads",
        before: null,
        value: 0,
        date: now - 240000,
        state: "done",
      },
      {
        uid: "demo3",
        id: "power",
        before: preview.schemes.gaming,
        value: preview.schemes.balanced,
        date: now - 360000,
        state: "done",
      },
    ],
  };
  window.nova = {
    async request(action, arg) {
      if (action === "init") return { data: state };

      return { error: "preview" };
    },
    listen(fn) {
      listener = fn;
      setTimeout(() => {
        samples = historySamples.slice(0, -1);
        listener("sample", historySamples.at(-1));
      }, 0);
      setInterval(
        () => listener("sample", sample(Date.now(), ++counter)),
        1000,
      );
    },
  };
})();
