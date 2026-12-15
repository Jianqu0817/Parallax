import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { defaultVoice } from "../contracts/voice.ts";
import { createVoice, streamMp3 } from "./voice.ts";

// Same two MP3 fragments and aggregated final frame as Classic tests/test_minimax_tts.py.
const first = 'data: {"data":{"status":1,"audio":"494433"}}\r\n\r\n';
const second = 'data: {"data":{"status":1,"audio":"ffee"}}\n\n';
const final = 'data: {"data":{"status":2,"audio":"494433ffee"}}';
const denied = 'data: {"base_resp":{"status_code":1004,"status_msg":"private detail"}}';
const sample = "你好，小Z。";

function temporaryHost(t) {
  const dir = mkdtempSync(join(tmpdir(), "parallax-voice-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const keys = new Map();
  const vault = {
    isEncryptionAvailable: () => true,
    encryptString(key) {
      const token = String(keys.size);
      keys.set(token, key);
      return Buffer.from(token);
    },
    decryptString: token => keys.get(token.toString()),
  };
  return { dir, voice: createVoice(dir, vault).voice };
}

test("MiniMax request streams split SSE frames without replaying the final recording", async t => {
  const chunks = [": ping\r\n", first.slice(0, 17), first.slice(17) + second + final];
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(controller) {
      for (const part of chunks) controller.enqueue(Buffer.from(part));
      controller.close();
    },
  })));
  const { voice } = temporaryHost(t);
  await voice.save({ ...defaultVoice, apiKey: "test-only", groupId: "team + 1" });
  assert.deepEqual(await voice.next("a", sample), Uint8Array.of(0x49, 0x44, 0x33));
  assert.deepEqual(await voice.next("a"), Uint8Array.of(0xff, 0xee));
  assert.equal(await voice.next("a"), null);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, request] = fetch.mock.calls[0].arguments;
  assert.equal(url.pathname, "/v1/t2a_v2");
  assert.equal(url.searchParams.get("GroupId"), "team + 1");
  assert.equal(request.method, "POST");
  assert.equal(request.redirect, "error");
  assert.equal(request.headers.Authorization, "Bearer test-only");
  const body = JSON.parse(request.body);
  assert.equal(body.text, sample);
  assert.equal(body.stream, true);
  assert.equal(body.stream_options.exclude_aggregated_audio, true);
  assert.equal(body.audio_setting.format, "mp3");
  assert.equal(body.model, defaultVoice.model);
  assert.equal(body.voice_setting.voice_id, defaultVoice.voiceId);
});

test("auth errors before or after audio, invalid hex and truncated streams are not successful EOF", async t => {
  const replies = [
    new Response(null, { status: 401 }), new Response(denied), new Response(first + denied),
    new Response(first), new Response('data: {"data":{"status":2,"audio":"fg"}}'),
  ];
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  const pull = () => streamMp3(defaultVoice, "test-only", sample, new AbortController().signal);
  const authError = error => /鉴权失败/.test(error.message) && !error.message.includes("private detail");
  await assert.rejects(pull().next(), authError);
  await assert.rejects(pull().next(), authError);
  const rejected = pull();
  assert.equal((await rejected.next()).done, false);
  await assert.rejects(rejected.next(), authError);
  const interrupted = pull();
  assert.equal((await interrupted.next()).done, false);
  await assert.rejects(interrupted.next(), /未完整结束/);
  await assert.rejects(pull().next(), /无效/);
});

test("a broken response body reports a network interruption to the renderer", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(controller) { controller.error(new TypeError("terminated")); },
  })));
  const { voice } = temporaryHost(t);
  await voice.save({ ...defaultVoice, apiKey: "test-only" });
  await assert.rejects(voice.next("a", sample), /传输中断.*网络/);
  assert.equal(await voice.next("a"), null);
});

test("switching nodes requires a new key; clearing it disables automatic speech", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(final));
  const { dir, voice } = temporaryHost(t);
  const original = await voice.save({ ...defaultVoice, apiKey: "old-test-key", auto: "all" });
  assert.deepEqual(original, { ...defaultVoice, auto: "all", hasKey: true });
  assert.doesNotMatch(readFileSync(join(dir, "voice.json"), "utf8"), /old-test-key/);
  const changed = { ...original, endpoint: "https://api.minimax.io" };
  await assert.rejects(voice.save(changed), /重新输入/);
  assert.deepEqual(await voice.settings(), original);
  await voice.save({ ...changed, apiKey: "new-test-key" });
  assert.deepEqual(await voice.next("b", sample), Uint8Array.of(0x49, 0x44, 0x33, 0xff, 0xee));
  assert.equal(await voice.next("b"), null);
  const [url, request] = fetch.mock.calls[0].arguments;
  assert.equal(url.origin, changed.endpoint);
  assert.equal(url.search, "");
  assert.equal(request.headers.Authorization, "Bearer new-test-key");
  assert.deepEqual(await voice.save({ ...changed, clearKey: true }), { ...changed, hasKey: false, auto: "manual" });
  await assert.rejects(voice.next("c", sample), /语音密钥/);
  assert.equal(fetch.mock.callCount(), 1);
});

test("stopping cancels the matching in-flight request and suppresses its late result", async t => {
  const pending = Promise.withResolvers();
  const fetch = t.mock.method(globalThis, "fetch", () => pending.promise);
  const { voice } = temporaryHost(t);
  await voice.save({ ...defaultVoice, apiKey: "test-only" });
  const result = voice.next("active", sample);
  const [, { signal }] = fetch.mock.calls[0].arguments;
  await voice.stop("stale");
  assert.equal(signal.aborted, false);
  await voice.stop("active");
  assert.equal(signal.aborted, true);
  pending.resolve(new Response(final));
  assert.equal(await result, null);
  assert.equal(await voice.next("active"), null);
});
