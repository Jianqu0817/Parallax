// Port of Classic src/grounding/tts_minimax.py. Keep service credentials out of the renderer.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultVoice, voiceNodes, type VoiceHost, type VoiceSettings } from '../contracts/voice.ts';

type Vault = Pick<typeof import('electron').safeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString'>;
type Saved = Omit<VoiceSettings, 'hasKey'> & { encryptedKey?: string };
const authError = 'MiniMax 鉴权失败，请核对语音密钥、服务节点和 Group ID。';

function validated(input: VoiceSettings | Saved): Saved {
  const { endpoint, groupId, model, voiceId, speed, volume, auto } = input;
  if (!Object.hasOwn(voiceNodes, endpoint)) throw new Error('请选择 MiniMax 官方节点。');
  if (!voiceId.trim() || !model.trim()) throw new Error('请填写语音模型与音色 ID。');
  if (!(speed >= 0.5 && speed <= 2 && volume >= 0 && volume <= 1) ||
      !['manual', 'immersive', 'all'].includes(auto)) throw new Error('请检查语速、音量与朗读方式。');
  return { endpoint, groupId: groupId.trim(), model: model.trim(), voiceId: voiceId.trim(), speed, volume, auto };
}

async function* lines(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let pending = '';
  try {
    for await (const bytes of stream) {
      pending += decoder.decode(bytes, { stream: true });
      const parts = pending.split('\n');
      pending = parts.pop()!;
      yield* parts;
    }
  } catch {
    throw new Error('MiniMax 语音传输中断，请检查网络后重试。');
  }
  yield pending + decoder.decode();
}

export async function* streamMp3(config: Saved, key: string, text: string, signal: AbortSignal) {
  const settings = validated(config);
  const url = new URL('/v1/t2a_v2', settings.endpoint);
  if (settings.groupId) url.searchParams.set('GroupId', settings.groupId);
  const payload = {
    model: settings.model, text, stream: true, stream_options: { exclude_aggregated_audio: true },
    voice_setting: { voice_id: settings.voiceId, speed: settings.speed, pitch: -1, emotion: 'calm' },
    audio_setting: { format: 'mp3' },
  };
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => { throw new Error('无法连接 MiniMax，请检查语音节点与网络。'); });
  if ([401, 403].includes(response.status)) throw new Error(authError);
  if (!response.ok || !response.body) throw new Error('MiniMax 请求失败，HTTP ' + response.status);
  let received = false;
  for await (const raw of lines(response.body)) {
    const line = raw.trim().replace(/^data:\s*/, '');
    if (!line.startsWith('{')) continue;
    let frame;
    try { frame = JSON.parse(line); }
    catch { throw new Error('MiniMax 返回的语音数据格式有误。'); }
    const code = Number(frame.base_resp?.status_code ?? 0);
    if (code === 1004) throw new Error(authError);
    if (code !== 0) throw new Error('MiniMax 未能合成语音，错误码 ' + code);
    const done = frame.data?.status === 2;
    // Some nodes include the entire recording again in the terminal frame.
    const hex = frame.data?.audio;
    if (hex && !(done && received)) {
      if (typeof hex !== 'string' || hex.length % 2 || /[^a-f0-9]/i.test(hex)) throw new Error('无效的语音片段。');
      received = true;
      yield new Uint8Array(Buffer.from(hex, 'hex'));
    }
    if (done && received) return;
  }
  throw new Error('MiniMax 语音传输未完整结束。');
}

export function createVoice(dataDir: string, vault: Vault) {
  const file = join(dataDir, 'voice.json');
  let active: { id: string; abort: AbortController; stream: ReturnType<typeof streamMp3> } | undefined;
  function read(): Saved {
    if (!existsSync(file)) return validated(defaultVoice);
    const config: Saved = JSON.parse(readFileSync(file, 'utf8'));
    return { ...validated(config), encryptedKey: config.encryptedKey };
  }
  function describe(config: Saved): VoiceSettings {
    return { ...validated(config), hasKey: !!config.encryptedKey };
  }
  function stop() {
    const old = active;
    active = undefined;
    old?.abort.abort();
    void old?.stream.return(undefined).catch(() => {});
  }
  const voice: VoiceHost = {
    async settings() { return describe(read()); },
    async save(input) {
      const config = validated(input);
      const saved = read();
      if (!input.clearKey) {
        if (input.apiKey?.trim()) {
          if (!vault.isEncryptionAvailable()) throw new Error('本机加密存储不可用，密钥未保存。');
          config.encryptedKey = vault.encryptString(input.apiKey.trim()).toString('base64');
        } else if (saved.endpoint === config.endpoint) config.encryptedKey = saved.encryptedKey;
        else if (saved.encryptedKey) throw new Error('更换节点时请重新输入对应的语音密钥。');
      }
      if (!config.encryptedKey) config.auto = 'manual';
      stop();
      writeFileSync(file + '.tmp', JSON.stringify(config), { mode: 0o600 });
      renameSync(file + '.tmp', file);
      return describe(config);
    },
    async next(id, text) {
      if (text !== undefined) {
        if (!text.trim() || text.length > 2000) throw new Error('请分段提交朗读内容。');
        const config = read();
        if (!config.encryptedKey || !vault.isEncryptionAvailable()) throw new Error('请先配置 MiniMax 语音密钥。');
        const key = vault.decryptString(Buffer.from(config.encryptedKey, 'base64'));
        stop();
        const abort = new AbortController();
        active = { id, abort, stream: streamMp3(config, key, text, abort.signal) };
      }
      const current = active;
      if (!current || current.id !== id) return null;
      try {
        const result = await current.stream.next();
        if (current !== active) return null;
        if (!result.done) return result.value;
        active = undefined;
        return null;
      } catch (error) {
        if (current !== active) return null;
        stop();
        throw error;
      }
    },
    async stop(id) { if (id === active?.id) stop(); },
  };
  return { voice, stop };
}
