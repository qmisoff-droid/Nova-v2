const fs = require("node:fs");
const icons = require("lucide");
const target = "ui/assets";
fs.mkdirSync(target, { recursive: true });
const names =
  "PanelsTopLeft PanelLeft LayoutDashboard Sparkles SlidersHorizontal Blocks HeartPulse Gauge History Settings Bell RefreshCw Minus Square X ChevronRight ChevronLeft ArrowUpRight ArrowRight Check Cpu MemoryStick HardDrive CircuitBoard Monitor MonitorCog Activity Wifi Laptop Info ShieldCheck Download Upload Undo2 CircleCheck TriangleAlert Search Plus Trash2 Gamepad2 Zap Palette Lock Battery ChargingStation Rocket Box AudioLines Film Archive Camera CodeXml MessageCircle Globe Package Open Eye EyeOff Shield AlertCircle Clock3 Copy ListChecks WandSparkles ScanLine AppWindow Layers Thermometer Power RotateCcw Save ClipboardList Lightbulb Database ClipboardCheck MoveRight Sun Moon Languages Menu CloudDownload ChartNoAxesCombined EthernetPort MousePointer2 Fan FileText Smartphone Factory Mouse Network Settings2 Star LaptopMinimal CircleHelp ListFilter ExternalLink Usb Plug".split(
    " ",
  );
const output = {};
for (const name of names) {
  if (!icons[name]) continue;
  output[name] = icons[name][2]
    .map(
      ([tag, attr]) =>
        "<" +
        tag +
        " " +
        Object.entries(attr)
          .map(([k, v]) => k + '="' + v + '"')
          .join(" ") +
        "/>",
    )
    .join("");
}
fs.writeFileSync(target + "/icons.js", "const paths=" + JSON.stringify(output));
for (const subset of ["latin", "cyrillic"])
  fs.copyFileSync(
    "node_modules/@fontsource-variable/manrope/files/manrope-" +
      subset +
      "-wght-normal.woff2",
    target + "/" + subset + ".woff2",
  );
for (const dep of ["lucide", "@fontsource-variable/manrope"])
  fs.copyFileSync(
    "node_modules/" + dep + "/LICENSE",
    target + "/" + dep.split("/").pop() + ".txt",
  );
require("./icon");
