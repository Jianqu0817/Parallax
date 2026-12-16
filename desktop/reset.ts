import { existsSync, lstatSync, mkdirSync, renameSync, rmdirSync } from "node:fs";
import { join } from "node:path";

// Only runtime-owned entries. model.json and the browser profile (safeStorage)
// must stay together, and source grants never imply permission to move originals.
const learningEntries = [
  "pi", "sources", "视差手稿", "实验",
  ...["workbench.sqlite", "page-index.sqlite", "file-journal.sqlite"].flatMap(database =>
    ["", "-journal", "-wal", "-shm"].map(suffix => database + suffix)),
];
const stagingName = ".parallax-reset-in-progress";

// The final directory rename commits the reset. Before that, including after
// a power interruption, restore every staged entry before opening either DB.
export function recoverInterruptedReset(dataDir: string) {
  const staging = join(dataDir, stagingName);
  if (!existsSync(staging)) return;
  if (lstatSync(staging).isSymbolicLink()) throw new Error("备份暂存目录不能是链接。");
  for (const name of learningEntries) {
    const source = join(staging, name);
    if (!existsSync(source)) continue;
    const target = join(dataDir, name);
    if (existsSync(target)) throw new Error("发现同名学习记录，已停止自动恢复。");
    renameSync(source, target);
  }
  rmdirSync(staging);
}

export function archiveLearningData(dataDir: string) {
  const backups = join(dataDir, "学习记录备份");
  mkdirSync(backups, { recursive: true });
  if (lstatSync(backups).isSymbolicLink()) throw new Error("备份目录不能是链接。");
  const archive = join(backups, new Date().toISOString().replaceAll(":", "-"));
  const staging = join(dataDir, stagingName);
  mkdirSync(staging);
  try {
    for (const name of learningEntries) {
      const source = join(dataDir, name);
      if (existsSync(source)) renameSync(source, join(staging, name));
    }
    renameSync(staging, archive);
    return archive;
  } catch (error) {
    recoverInterruptedReset(dataDir);
    throw error;
  }
}
