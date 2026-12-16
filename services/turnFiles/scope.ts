import { lstat, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";

export type Root = { path: string; kind: "directory" | "file" | "new" };
export const note = /^\.(?:txt|md|markdown)$/i;
const outOfScope = "不在本轮指定范围内。请在这条消息中粘贴文件或文件夹的完整路径，含空格时可加引号。";
const windows = process.platform === "win32";
const unsafe = "不能访问系统、应用数据、凭证或链接；请指定普通资料目录或文件。";

const quotes = new Map([['"', '"'], ["'", "'"], ["`", "`"], ["“", "”"], ["‘", "’"], ["「", "」"], ["『", "』"]]);

// Scope comes from the student's current message alone. Parse path boundaries, not the requested action.
function* mentions(text: string) {
  text = text.replace(/(?:https?|file):\/\/[^\s，。；！？、<>“”]+/gi, "\n");
  const start = windows ? /(?<![\w/\\:])[a-z]:[\\/]/gi : /(?<![\w/:])\/(?!\/)/g;
  const matches = [...text.matchAll(start)];
  for (const [index, match] of matches.entries()) {
    const chunk = text.slice(match.index, matches[index + 1]?.index);
    const close = quotes.get(text[match.index - 1]);
    if (close) {
      const end = chunk.indexOf(close);
      if (end > 0) yield { raw: chunk.slice(0, end), quoted: true };
      continue;
    }
    let raw = chunk.split(/[\r\n\t<>|"?*`“”‘’「」『』，。；：！？、,;【】]/u, 1)[0].trimEnd().replace(/\.$/, "");
    if (/[（(]/.test(text[match.index - 1])) raw = raw.replace(/[）)]$/, "").trimEnd();
    yield { raw, quoted: false };
  }
}

// Only trim prose from the final component. Never turn a missing child into a grant for its parent.
function* candidates(raw: string, quoted: boolean) {
  yield raw;
  if (quoted) return;
  const leaf = basename(raw);
  const offset = raw.lastIndexOf(leaf);
  const suffix = /(?<!\s)\.(?:pdf|txt|md|markdown|csv|tsv|tex|bib|rst|jsonl?|png|jpe?g|webp|gif|bmp)(?=\s|\p{Script=Han}|$)/giu;
  const extension = [...leaf.matchAll(suffix)].at(-1);
  if (extension) {
    yield raw.slice(0, offset + extension.index + extension[0].length);
    return;
  }
  const boundaries = [...leaf.matchAll(/\s+|[里下中内的]|这个|这份|这篇/gu)];
  for (const { index } of boundaries.reverse()) {
    const prefix = leaf.slice(0, index).trimEnd();
    if (prefix) yield raw.slice(0, offset) + prefix;
  }
}

export function inside(root: string, path: string) {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}

const privateName = /^(?:\.(?:env(?:rc|\..*)?|ssh|gnupg|aws|azure|git|config|kube|docker|codex|npmrc|netrc|pypirc)|id_(?:rsa|ed25519|ecdsa)(?:\..*)?|(?:auth|credentials?|secrets?|passwords?|api[-_]?keys?|tokens?|密钥|密码)(?:[._-].*)?|.*\.(?:pem|p12|pfx|key|kdbx|ppk))$/i;
const device = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i;
const system = windows
  ? /^(?:windows|program files(?: \(x86\))?|programdata|system volume information|\$recycle\.bin|recovery|boot)$/i
  : /^(?:etc|proc|sys|dev|root|var|usr|boot|bin|sbin)$/;

function safeName(name: string) {
  return !!name && !privateName.test(name) && !device.test(name) && !/[:*?"<>|\x00-\x1f]|[. ]$/u.test(name);
}

function permitted(path: string, protectedRoots: readonly string[]) {
  const parts = path.slice(parse(path).root.length).split(sep);
  if (!parts.every(safeName) || system.test(parts[0])) return false;
  if (windows && /^users$/i.test(parts[0]) && parts.length <= 2) return false;
  if (windows && /\\appdata(?:\\|$)/i.test(path) && !/\\appdata\\local\\temp\\/i.test(path)) return false;
  return relative(homedir(), path) !== "" && !protectedRoots.some(root => inside(root, path));
}

function absolutePath(input: string, base?: string) {
  if (windows && (isAbsolute(input) && !/^[a-z]:[\\/]/i.test(input) || input.slice(2).includes(":"))) {
    throw new Error(unsafe);
  }
  if (!input || input.split(/[\\/]/).includes("..") || (!isAbsolute(input) && (!base || input.includes(":")))) {
    throw new Error(outOfScope);
  }
  return base ? resolve(base, input) : resolve(input);
}

export async function openScope(text: string, signal: AbortSignal, protectedRoots: readonly string[], workspace?: string) {
  const roots: Root[] = [];
  const issues = new Set<string>();
  const protectedPaths = [...protectedRoots];
  const visible = (path: string) => permitted(path, protectedPaths);
  async function inspect(path: string) {
    signal.throwIfAborted();
    if (!visible(path)) throw new Error(unsafe);
    // Do not traverse a junction even when the user names the path directly.
    let current = parse(path).root;
    for (const part of path.slice(current.length).split(sep)) {
      current = join(current, part);
      const stat = await lstat(current, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT" && current === path) return undefined;
        throw new Error("无法访问该路径，请检查父目录及读取权限。");
      });
      if (!stat) return;
      if (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink > 1n))) throw new Error(unsafe);
      if (current === path || current === dirname(path)) {
        const canonical = await realpath(current);
        const target = current === path ? canonical : join(canonical, basename(path));
        if (!visible(target) || relative(basename(current), basename(canonical)) !== "") throw new Error(unsafe);
        if (current === path) return stat;
      }
      if (!stat.isDirectory()) throw new Error("父路径不是文件夹。");
    }
  }

  signal.throwIfAborted();
  const paths = [...mentions(text)];
  if (paths.length || workspace) {
    for (const root of protectedRoots) protectedPaths.push(await realpath(root).catch(() => root));
  }
  // Only the host can supply this grant. Do not parse a directory name as prose.
  if (workspace !== undefined) {
    const path = absolutePath(workspace);
    if (!(await inspect(path))?.isDirectory()) throw new Error("受托工作区已不可用，请重新选择文件夹。");
    roots.push({ path, kind: "directory" });
  }
  for (const { raw, quoted } of paths) {
    try {
      let root: Root | undefined;
      for (const candidate of new Set(candidates(raw, quoted))) {
        const path = absolutePath(candidate);
        const stat = await inspect(path);
        if (stat) root = { path, kind: stat.isDirectory() ? "directory" : "file" };
        else if (note.test(extname(path))) root = { path, kind: "new" };
        if (root) break;
      }
      if (!root) issues.add("未找到指定路径。请核对路径，或用引号框出完整路径。新笔记请指定 .md 或 .txt 文件名。");
      else if (!roots.some(item => relative(item.path, root!.path) === "")) roots.push(root);
    } catch (error) {
      signal.throwIfAborted();
      issues.add(error instanceof Error ? error.message : outOfScope);
    }
  }
  const directories = roots.filter(root => root.kind === "directory");
  function locate(input: string, directory = false) {
    signal.throwIfAborted();
    if (!workspace && !isAbsolute(input) && directories.length > 1) throw new Error("本轮指定了多个目录，请使用完整路径。");
    const path = absolutePath(input, directories[0]?.path);
    if (!roots.some(root => root.kind === "directory" ? inside(root.path, path) : !directory && relative(root.path, path) === "")) {
      throw new Error(outOfScope);
    }
    return path;
  }
  return { roots, issues: [...issues], locate, inspect, visible };
}
