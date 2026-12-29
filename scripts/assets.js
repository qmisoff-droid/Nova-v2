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
const brands = require("simple-icons");
const map = {
  "Google.Chrome": "Googlechrome",
  "Mozilla.Firefox": "Firefox",
  "Brave.Brave": "Brave",
  "Discord.Discord": "Discord",
  "Telegram.TelegramDesktop": "Telegram",
  "Valve.Steam": "Steam",
  "EpicGames.EpicGamesLauncher": "Epicgames",
  "OBSProject.OBSStudio": "Obsstudio",
  "VideoLAN.VLC": "Vlcmediaplayer",
  "Audacity.Audacity": "Audacity",
  "Microsoft.VisualStudioCode": "Visualstudiocode",
  "Guru3D.Afterburner": "Msi",
  "GOG.Galaxy": "Gogdotcom",
  "Microsoft.DotNet.Runtime.10": "Dotnet",
  "Microsoft.DotNet.DesktopRuntime.10": "Dotnet",
  "Microsoft.DotNet.DesktopRuntime.8": "Dotnet",
  "7zip.7zip": "7zip",
  "Notepad++.Notepad++": "Notepadplusplus",
};
const brandPaths = {};
for (const [id, key] of Object.entries(map))
  if (brands["si" + key]) brandPaths[id] = brands["si" + key].path;
fs.appendFileSync(
  target + "/icons.js",
  ";const brands=" + JSON.stringify(brandPaths) + ";",
);
fs.copyFileSync(
  "node_modules/simple-icons/LICENSE.md",
  target + "/simple-icons.txt",
);
