import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { archiveLearningData, recoverInterruptedReset } from "./reset.ts";

function temporaryWorkspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "parallax-reset-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("archives only known learning data and SQLite companions", t => {
  const dir = temporaryWorkspace(t);
  const records = ["workbench.sqlite", "workbench.sqlite-wal", "workbench.sqlite-shm",
    "page-index.sqlite", "page-index.sqlite-journal", "pi", "sources", "视差手稿", "实验"];
  const preserved = ["model.json", "browser", "阅读原件.pdf"];
  for (const name of [...records, ...preserved]) writeFileSync(join(dir, name), name);
  const archive = archiveLearningData(dir);
  assert.deepEqual(readdirSync(archive).sort(), records.sort());
  assert.deepEqual(readdirSync(dir).sort(), [...preserved, "学习记录备份"].sort());
  for (const name of preserved) assert.equal(readFileSync(join(dir, name), "utf8"), name);
});

test("interrupted reset recovers before host startup and never overwrites a conflicting file", t => {
  const dir = temporaryWorkspace(t);
  const pending = join(dir, ".parallax-reset-in-progress");
  mkdirSync(pending);
  writeFileSync(join(pending, "workbench.sqlite"), "saved");
  recoverInterruptedReset(dir);
  assert.equal(readFileSync(join(dir, "workbench.sqlite"), "utf8"), "saved");
  mkdirSync(pending);
  writeFileSync(join(pending, "workbench.sqlite"), "other");
  assert.throws(() => recoverInterruptedReset(dir), /同名/);
  assert.equal(readFileSync(join(dir, "workbench.sqlite"), "utf8"), "saved");
  assert.equal(readFileSync(join(pending, "workbench.sqlite"), "utf8"), "other");
});
