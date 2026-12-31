require("./assets");
async function build() {
  const { packager } = await import("@electron/packager");
  const [folder] = await packager({
    dir: ".",
    out: "dist",
    name: "NOVA",
    platform: "win32",
    arch: "x64",
    electronVersion: require("electron/package.json").version,
    icon: "ui/assets/nova.ico",
    asar: true,
    overwrite: true,
    prune: false,
    ignore:
      /^\/(?:node_modules|test|scripts|\.github|dist|\.git|docs|README\.md|package-lock\.json)(\/|$)/,
  });
  require("node:fs").copyFileSync("scripts/NOVA-Rescue.cmd", folder+"/NOVA-Rescue.cmd");
  console.log(folder);
}
build().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
