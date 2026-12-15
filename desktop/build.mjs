import { build } from "esbuild";
import { setTimeout as pause } from "node:timers/promises";
import electron from "electron";
import { Data, NtExecutable, NtExecutableResource, Resource } from "resedit";
import { writeBrandIcons } from "../web/brand-icon.mjs";
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
const legacyVersion = process.argv.find(arg => arg.startsWith("--version="))?.slice(10);
const rc2=process.argv.includes("--rc2");
const release = rc2 || process.argv.includes("--release");
if (legacyVersion !== undefined && (!/^v0\.[1-5]$/.test(legacyVersion) || release)) {
  throw new Error("历史版本参数仅支持 v0.1 至 v0.5，当前发布包请用 npm run build:release。");
}
const candidate = process.argv.includes("--second") ? "1.0.0-rc2.2" : "1.0.0-rc2";
const productVersion = rc2 ? candidate : legacyVersion ? legacyVersion.slice(1) + ".0" : lock.version;
const version = release ? "v" + productVersion : legacyVersion;

export async function buildRenderer(outDir, workbench) {
  mkdirSync(outDir, { recursive: true });
  let html = readFileSync(join(import.meta.dirname, "index.html"), "utf8");
  if (workbench) {
    const publicDir = join(root, "web", "public");
    if (existsSync(publicDir)) cpSync(publicDir, outDir, { recursive: true });
    await writeBrandIcons(join(outDir, "brand"));
    const contents = [
      'import { mount } from "./desktop/renderer.ts";',
      'import * as workbench from "workbench-entry";',
      'await mount(workbench);',
    ].join("\n");
    await build({
      stdin: { contents, resolveDir: root },
      alias: { "workbench-entry": workbench },
      outfile: join(outDir, "workbench.js"),
      platform: "browser", format: "esm", bundle: true, jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"', "import.meta.env.BASE_URL": '"./"' },
      loader: {
        ".woff": "file", ".woff2": "file", ".ttf": "file", ".svg": "file",
        ".jpg": "file", ".png": "file", ".webp": "file", ".wav":"file",
      },
    });
    const css = existsSync(join(outDir, "workbench.css"))
      ? '<link rel="stylesheet" href="workbench.css">' : "";
    html = html.replace("<!-- assets -->", css + '<script type="module" src="workbench.js"></script>');
  } else {
    const notice = readFileSync(join(import.meta.dirname, "pending.html"), "utf8");
    html = html.replace('<div id="root"></div>', notice);
  }
  html = html.replace("<title>Parallax · 视差</title>", `<title>Parallax · 视差 ${productVersion}</title>`);
  writeFileSync(join(outDir, "index.html"), html);
}

export async function buildApp(outDir, { workbench } = {}) {
  mkdirSync(outDir, { recursive: true });
  const manifest = { name: "parallax", version: productVersion, type: "module", main: "main.mjs" };
  writeFileSync(join(outDir, "package.json"), JSON.stringify(manifest));
  cpSync(join(root,"knowledge-base","MANIFEST.yaml"),join(outDir,"MANIFEST.yaml"));
  const settings = { absWorkingDir: root, bundle: true, platform: "node", packages: "external" };
  await build({
    ...settings, entryPoints: ["runtime/index.ts"],
    format: "esm", outfile: join(outDir, "host.mjs"),
  });
  await build({
    ...settings, entryPoints: ["desktop/main.ts"], format: "esm", outfile: join(outDir, "main.mjs"),
  });
  await build({
    ...settings, entryPoints: ["desktop/preload.ts"], format: "cjs", outfile: join(outDir, "preload.cjs"),
  });
  await buildRenderer(join(outDir, "renderer"), workbench);
}

// Windows Explorer and pinned shortcuts use PE resources, not the window icon.
function brandExecutable(path, iconPath) {
  const exe = NtExecutable.from(readFileSync(path));
  const res = NtExecutableResource.from(exe);
  const icons = Data.IconFile.from(readFileSync(iconPath)).icons.map(item => item.data);
  const [group] = Resource.IconGroupEntry.fromEntries(res.entries);
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icons);
  const [info] = Resource.VersionInfo.fromEntries(res.entries);
  const numeric = productVersion.replace(/-(?:rc|beta)\.?/, ".");
  info.setFileVersion(numeric, group.lang);
  info.setProductVersion(numeric, group.lang);
  info.setStringValues({ lang: group.lang, codepage: 1200 }, {
    CompanyName: "Jianqu0817", ProductName: "Parallax", FileDescription: "Parallax · 视差",
    InternalName: "Parallax", OriginalFilename: "Parallax.exe", ProductVersion: productVersion,
  });
  info.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  writeFileSync(path, Buffer.from(exe.generate()));
}

function copyRuntime(outDir) {
  cpSync(dirname(electron), outDir, {
    recursive: true, filter: source => basename(source) !== "default_app.asar",
  });
  renameSync(join(outDir, "electron.exe"), join(outDir, "Parallax.exe"));
  // Copy locked production packages, including their licenses and nested versions.
  const app = join(outDir, "resources", "app");
  for (const [path, info] of Object.entries(lock.packages)) {
    if (!path || info.dev) continue;
    const source = join(root, path);
    if (info.optional && !existsSync(source)) continue;
    cpSync(source, join(app, path), {
      recursive: true, filter: file => basename(file) !== "node_modules",
    });
  }
  cpSync(join(root, "dist", "math-worker"), join(outDir, "math-worker"), { recursive: true });
}

if (import.meta.main) {
  const output = process.argv.find(arg => arg.startsWith("--output="))?.slice(9);
  const dist = output ? resolve(output) : join(root, "dist");
  const destination = join(dist, version ?? "Parallax");
  if (process.platform !== "win32" || process.arch !== "x64") throw new Error("需要 Windows x64");
  if (!existsSync(join(root, "dist", "math-worker", "math-worker.exe"))) {
    throw new Error("请先运行 pwsh -NoProfile -File services/math/build.ps1");
  }
  const workbench = process.argv.includes("--web") && join(root, "web", "src", "mount.tsx");
  if (release && !workbench) throw new Error("发布包必须包含工作台。");
  mkdirSync(dist, { recursive: true });
  const stage = mkdtempSync(join(dist, "desktop-"));
  try {
    await buildApp(join(stage, "resources", "app"), { workbench });
    copyRuntime(stage);
    if (workbench) brandExecutable(join(stage, "Parallax.exe"),
      join(stage, "resources", "app", "renderer", "brand", "parallax.ico"));
    if (release) {
      cpSync(join(root, "desktop", "quickstart.txt"), join(stage, "使用说明.txt"));
      cpSync(join(root, "desktop", "model.example.json"), join(stage, "model.example.json"));
    }
    const previous = stage + ".previous";
    if (existsSync(destination)) {
      renameSync(destination, previous);
      console.log("已保留原包:", previous);
    }
    try {
      try {
        renameSync(stage, destination);
      } catch (error) {
        // A just-written Windows executable can briefly prevent a directory rename.
        if (error.code !== "EPERM" && error.code !== "EBUSY") throw error;
        await pause(1000);
        renameSync(stage, destination);
      }
    } catch (error) {
      if (existsSync(previous) && !existsSync(destination)) renameSync(previous, destination);
      throw error;
    }
    console.log(join(destination, "Parallax.exe"), {
      workbench: Boolean(workbench), pedagogy: true,
    });
  } finally {
    if (existsSync(stage)) rmSync(stage, { recursive: true });
  }
}
