// Build the installer from the same published directory tested by check:workbench.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";

const root = resolve(import.meta.dirname, "..");
const {version} = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const source = join(root, "dist", "v" + version);
const app = join(source, "resources", "app");
const brand = join(app, "renderer", "brand");
const build = join(import.meta.dirname, "build", "setup");
const output = join(root, "dist", "Parallax-" + version + "-win-x64-Setup.exe");
if (JSON.parse(readFileSync(join(app, "package.json"), "utf8")).version !== version) {
  throw Error("安装包与应用版本不一致，请重新运行 npm run build:release。");
}
mkdirSync(build, {recursive:true});

// Only remove packaged files on uninstall. Extra documents in the directory survive.
const entries = readdirSync(source, {recursive:true, withFileTypes:true});
const dirs = [], files = [];
for (const entry of entries) {
  const relative = join(entry.parentPath, entry.name).slice(source.length + 1);
  const path = relative.replaceAll("$", "$$$$");
  if (entry.isDirectory()) dirs.push(path);
  else files.push(path);
}
const cleanup = [
  ...files.map(path => 'Delete "$R9\\' + path + '"'),
  ...dirs.sort((a,b) => b.length - a.length).map(path => 'RMDir "$R9\\' + path + '"')
].join("\n");
writeFileSync(join(build, "installed-files.nsh"), "\uFEFF" + cleanup + "\n");

// Modern UI uses an uncompressed 24-bit bitmap for the welcome/finish pages.
const width = 164, height = 314;
const ctx = createCanvas(width, height).getContext("2d");
const gradient = ctx.createLinearGradient(0, 0, width, height);
gradient.addColorStop(0, "#f4fdfc");
gradient.addColorStop(1, "#bfdfef");
ctx.fillStyle = gradient;
ctx.fillRect(0, 0, width, height);
const logo = await loadImage(join(brand, "parallax.png"));
ctx.globalAlpha = 0.12;
ctx.drawImage(logo, -108, 161, 314, 314);
ctx.globalAlpha = 1;
ctx.drawImage(logo, 42, 74, 80, 80);
const pixels = ctx.getImageData(0, 0, width, height).data;
const bmp = Buffer.alloc(54 + width * height * 3);
bmp.write("BM");
bmp.writeUInt32LE(bmp.length, 2);
bmp.writeUInt32LE(54, 10);
bmp.writeUInt32LE(40, 14);
bmp.writeUInt32LE(width, 18);
bmp.writeUInt32LE(height, 22);
bmp.writeUInt16LE(1, 26);
bmp.writeUInt16LE(24, 28);
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const offset = 4 * ((height - y - 1) * width + x);
    const dst = 54 + 3 * (y * width + x);
    bmp[dst] = pixels[offset + 2];
    bmp[dst+1] = pixels[offset + 1];
    bmp[dst+2] = pixels[offset];
  }
}
writeFileSync(join(build, "welcome.bmp"), bmp);

const compiler = process.env.NSISDIR ? join(process.env.NSISDIR,"makensis.exe") : "makensis.exe";
const result = spawnSync(compiler, [
  "/V3", "/INPUTCHARSET", "UTF8", "/DVERSION=" + version,
  "/DNUMERIC_VERSION=" + (version.includes("-rc.") ? version.replace("-rc.", ".") : version + ".0"),
  "/DSOURCE=" + source, "/DSTAGE=" + build, "/DOUTPUT=" + output,
  join(import.meta.dirname, "installer.nsi")
], {stdio:"inherit", windowsHide:true});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(output);
