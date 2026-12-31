require("./assets");
const { chromium } = require("playwright-core");
const fs = require("node:fs"),
  path = require("node:path");
const { pathToFileURL } = require("node:url");
const { schemes, profiles } = require("../src/core");
const { registry } = require("../src/windows");
const catalog = require("../src/catalog.json"),
  licenses = require("../src/licenses.json");
const read = (file) => fs.readFileSync(file, "utf8");
const dir = process.env.NOVA_PREVIEW_DIR || "dist/preview";
fs.mkdirSync(dir, { recursive: true });
const name = dir + "/NOVA-3.0.0-rc.1.html";
const url = pathToFileURL(path.resolve(name)).href;
const demo =
  "const preview=" +
  JSON.stringify({ schemes, profiles, registry, catalog, licenses }) +
  ";\n" +
  read("scripts/demo.js");
const css =
  read("ui/style.css").replace(
    /url\(assets\/(\w+).woff2\)/g,
    (_, font) =>
      "url(data:font/woff2;base64," +
      fs.readFileSync("ui/assets/" + font + ".woff2").toString("base64") +
      ")",
  ) + read("scripts/mobile.css");
const js = ["assets/icons", "visuals", "centers", "workspace", "frames","insights","recovery","app"]
  .map((n) => read("ui/" + n + ".js"))
  .join("\n;\n")
  .replace(
    "const errors = () => ({",
    'const errors = () => ({preview:t("Только в приложении Windows","Windows app only"),',
  )
  .replace(
    "${esc(state.latest.host)}",
    '<span class="preview-mark">${t("ДЕМО · ПРИМЕР ДАННЫХ","DEMO · SAMPLE DATA")}</span>',
  )
  .replace('t("Сейчас", "Live")', 't("Демо", "Demo")')
  .replaceAll('"nova"', '"nova-preview"');
const html =
  read("ui/index.html")
    .replace(
      "script-src 'self';",
      "script-src 'unsafe-inline'; font-src data:; img-src data:;",
    )
    .replace(/<script defer.*?<\/script>/g, "")
    .replace(/<link rel="stylesheet".*?\/>/, () => "<style>" + css + "</style>")
    .replace(
      "</body>",
      () =>
        "<script>" +
        demo +
        "\n;" +
        js +
        '\n;new MutationObserver((_,obs)=>{if(document.querySelector("#metrics .metric")){document.querySelector("#gallery")?.remove();obs.disconnect()}}).observe(document.body,{childList:true,subtree:true});</script></body>',
    ) +
  "<!-- " +
  ["lucide", "manrope", "simple-icons"]
    .map((n) => read("ui/assets/" + n + ".txt"))
    .join("\n")
    .replaceAll("-->", "-- >") +
  " -->";
fs.writeFileSync(name, html);
async function run() {
  const browser = await chromium.launch(
    process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : { channel: "msedge" },
  );
  try {
    const p = await browser.newPage({ viewport: { width: 1366, height: 840 } });
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e);
    });
    p.setDefaultTimeout(10000);
    await p.goto(url);
    await p.waitForSelector("#metrics .metric");
    await p.evaluate(() => document.fonts.ready);
    const click = (key) =>
      p
        .locator('[data-action="' + key + '"]')
        .first()
        .click();
    const shots = [];
    for (const key of [
      "home",
      "advisor","frames","insights","recovery",
      "setup",
      "tweaks",
      "power",
      "driverCenter",
      "store",
      "diagnostics",
      "bench",
      "history",
      "settings",
    ]) {
      await click("go:" + key);
      if (key === "store") await click("category:monitor");
      if (key === "power") await click("preset:Gaming");
      await p.mouse.move(0, 0);
      await p.waitForTimeout(360);
      const file = dir + "/NOVA-" + key + ".png";
      await p.screenshot({ path: file });
      if (key === "diagnostics") {
        for (const label of [
          "Виртуализация",
          "Файлы подкачки",
          "pagefile.sys",
          "SMART",
        ]) {
          if (!(await p.locator("#content").innerText()).includes(label))
            throw Error("Missing " + label);
        }
      }
      const extra = await p
        .locator("#content")
        .evaluate((el) => el.scrollHeight - el.clientHeight);
      if (extra > 0)
        await p.setViewportSize({ width: 1366, height: 850 + extra });
      const jpeg = await p.screenshot({ type: "jpeg", quality: 85 });
      if (extra > 0) await p.setViewportSize({ width: 1366, height: 840 });
      shots.push(
        '<img alt="' +
          key +
          '" style="width:100%;margin-bottom:14px" src="data:image/jpeg;base64,' +
          jpeg.toString("base64") +
          '">',
      );
    }
    await click("go:home");
    await p.keyboard.press("Control+k");
    await p.locator("#cmdInput").fill("fps");
    await p.keyboard.press("Enter");
    await p.waitForSelector('aside .active[data-action="go:frames"]');
    await click("go:home");
    await click("workspace");
    await click("desk:layout:focus");
    await click("dismiss");
    await click("workspace");
    await click("desk:layout:default");
    await click("dismiss");
    for (const key of ["cpu", "gpu", "ram", "disk", "all"]) {
      await click("detail:" + key);
      if (!(await p.locator("dialog #liveData .row").count()))
        throw Error("Details missing " + key);
      await click("dismiss");
    }
    await click("go:insights");
    for (const id of ["system","resources","watch","logs","history","record"]) await click("insight:tab-"+id);
    await click("go:frames");
    for (const id of ["history","proof","launch","capture"]) await click("frame:tab-"+id);
    await click("go:advisor");
    await p.locator('[data-action^="desk:vote:"]').first().click();
    await click("desk:forget");
    await click("go:settings");
    await click("theme:light");
    await click("lang:en");
    await click("go:driverCenter");
    await click("group:net");
    if ((await p.locator("#devices details").count()) !== 2)
      throw Error("Network grouping");
    await click("go:power");
    await click("createPlan");
    await click("dismiss");
    await click("go:tweaks");
    await click("filter:game");
    await click("toggle:game");
    await click("dismiss");
    await click("go:store");
    await click("category:all");
    if ((await p.locator("#apps .app").count()) !== catalog.length)
      throw Error("Catalog");
    await click("favorite:Valve.Steam");
    await click("category:favorites");
    await click("pick:Valve.Steam");
    await click("install");
    await click("confirm");
    if (!(await p.locator("#toast").innerText()).includes("Windows app only"))
      throw Error("Unexpected demo action");
    await click("go:setup");
    await click("scenario:gaming");
    for (let n = 1; n < 6; n++) await click("step:" + n);
    await p.setViewportSize({ width: 390, height: 844 });
    await click("go:home");
    const gallery =
      '<div id="gallery" style="position:fixed;inset:0;z-index:99;overflow:auto;background:#18161a">' +
      shots.join("") +
      "</div>";
    fs.writeFileSync(
      name,
      html.replace("<body>", () => "<body>" + gallery),
    );
    await p.reload();
    await p.waitForSelector("#gallery", { state: "detached" });
    const staticPage = await browser.newPage({ javaScriptEnabled: false });
    await staticPage.goto(url);
    if ((await staticPage.locator("#gallery img").count()) !== 14)
      throw Error("Static gallery missing");
    if (errors.length) throw Error(errors.join("\n"));
    console.log(
      "14 screens, offline gallery, RU/EN, wizard, store, power and devices OK",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
