import { open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { parseFrontmatter } from "@earendil-works/pi-coding-agent";
import { decodeText, fileIO } from "../turnFiles/io.ts";
import { openScope } from "../turnFiles/scope.ts";

export interface ProjectResources {
  instruction: string;
  skills: { name: string; description: string }[];
  issue?: string;
}

// Pi's default discovery follows links and scans subdirectories. Parse only
// the metadata at the approved, fixed location; never load a project plugin.
async function readHeader(path: string, inspect: Awaited<ReturnType<typeof openScope>>["inspect"]) {
  const stat = await inspect(path);
  if (!stat?.isFile()) throw new Error("缺少 SKILL.md。");
  const file = await open(path, "r");
  try {
    const actual = await file.stat({ bigint: true });
    if (actual.ino !== stat.ino || actual.dev !== stat.dev) throw new Error("文件已变更。");
    const { bytesRead, buffer } = await file.read(Buffer.alloc(8192));
    const headerEnd = buffer.subarray(0, bytesRead).indexOf("\n---");
    if (headerEnd < 0) throw new Error("缺少技能描述。");
    return parseFrontmatter(decodeText(buffer.subarray(0, headerEnd + 4))).frontmatter;
  } finally {
    await file.close();
  }
}

/** Called by the host only for a binding with explicit project instruction trust. */
export async function projectResources(root: string, signal: AbortSignal): Promise<ProjectResources> {
  const { inspect } = await openScope("", signal, [], root);
  const { read } = fileIO(inspect, signal);
  const resources: ProjectResources = { instruction: "", skills: [] };
  const issues: string[] = [];
  const instruction = join(root, "PARALLAX.md");
  try {
    if (await inspect(instruction)) resources.instruction = decodeText((await read(instruction, 32768)).bytes).trim();
  } catch (error) {
    signal.throwIfAborted();
    issues.push("未载入 PARALLAX.md：" + (error instanceof Error ? error.message : "无法读取。"));
  }
  const project = join(root, ".parallax");
  const skills = join(project, "skills");
  try {
    if ((await inspect(project))?.isDirectory() && (await inspect(skills))?.isDirectory()) {
      const entries = await readdir(skills, { withFileTypes: true });
      let remaining = 16384;
      for (const { name } of entries.filter(entry => entry.isDirectory())) {
        try {
          const header = await readHeader(join(skills, name, "SKILL.md"), inspect);
          if (header["disable-model-invocation"] === true) continue;
          if ((header.name ?? name) !== name || name.length > 64 ||
              typeof header.description !== "string" || !header.description.trim() || header.description.length > 1024) {
            throw new Error("技能名称或说明不正确。");
          }
          remaining -= name.length + header.description.length;
          if (remaining < 0) {
            issues.push("技能目录过长，未载入其余技能。");
            break;
          }
          resources.skills.push({ name, description: header.description.trim() });
        } catch {
          signal.throwIfAborted();
          issues.push("未载入技能 " + name + "，请检查 SKILL.md 的名称、说明和访问权限。");
        }
      }
    }
  } catch {
    signal.throwIfAborted();
    issues.push("无法访问 .parallax/skills，请检查目录权限及链接。");
  }
  signal.throwIfAborted();
  if (issues.length) resources.issue = issues.join(" ");
  return resources;
}
