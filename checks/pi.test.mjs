import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager,
} from "@earendil-works/pi-coding-agent";

test("Pi can host an isolated in-memory session without coding tools", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "parallax-check-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const agentDir = join(cwd, "agent");
  const modelRuntime = await ModelRuntime.create({
    authPath: join(agentDir, "auth.json"),
    modelsPath: null,
    modelsStorePath: join(agentDir, "models"),
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  const settingsManager = SettingsManager.inMemory();
  const resourceLoader = new DefaultResourceLoader({
    cwd, agentDir, settingsManager,
    noExtensions: true, noSkills: true, noPromptTemplates: true,
    noThemes: true, noContextFiles: true,
    systemPrompt: "Parallax SDK check",
  });
  await resourceLoader.reload();
  const { session } = await createAgentSession({
    cwd, agentDir, modelRuntime, settingsManager, resourceLoader,
    sessionManager: SessionManager.inMemory(cwd),
    noTools: "all",
  });
  try {
    assert.match(session.systemPrompt, /Parallax SDK check/);
    assert.deepEqual(session.getActiveToolNames(), []);
    assert.equal(session.sessionManager.isPersisted(), false);
  } finally {
    session.dispose();
  }
});
