// Adapted from LearnHarness Classic web/src/multimodal/audioEngine.ts.
// Keep incremental MP3 playback; don't drive the Live2D mouth from the audio bus.
import type { VoiceHost } from '../../../contracts/voice.ts';

function mediaEvent(target: EventTarget, event: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    function cleanup() {
      target.removeEventListener(event, success);
      target.removeEventListener('error', failure);
      signal.removeEventListener('abort', abort);
    }
    function success() { cleanup(); resolve(); }
    function failure() { cleanup(); reject(new Error('语音无法解码或播放。')); }
    function abort() { cleanup(); reject(signal.reason); }
    signal.throwIfAborted();
    target.addEventListener(event, success, { once: true });
    target.addEventListener('error', failure, { once: true });
    signal.addEventListener('abort', abort, { once: true });
  });
}

async function appendMp3(media: MediaSource, chunks: AsyncIterable<Uint8Array<ArrayBuffer>>, signal: AbortSignal) {
  await mediaEvent(media, 'sourceopen', signal);
  const buffer = media.addSourceBuffer('audio/mpeg');
  for await (const chunk of chunks) {
    signal.throwIfAborted();
    buffer.appendBuffer(chunk);
    await mediaEvent(buffer, 'updateend', signal);
  }
  if (media.readyState === 'open') media.endOfStream();
}

export class ClassroomAudioEngine {
  // Successful clips can be replayed without a second charge in the current conversation.
  private cache = new Map<string, Blob>();
  private bytes = 0;
  clear() {
    this.cache.clear();
    this.bytes = 0;
  }

  private async *synthesize(host: VoiceHost, text: string, signal: AbortSignal) {
    const id = crypto.randomUUID();
    const stop = () => void host.stop(id).catch(() => {});
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    signal.throwIfAborted();
    signal.addEventListener('abort', stop, { once: true });
    try {
      let chunk = await host.next(id, text);
      while (chunk) {
        signal.throwIfAborted();
        const bytes = Uint8Array.from(chunk);
        chunks.push(bytes);
        yield bytes;
        chunk = await host.next(id);
      }
      signal.throwIfAborted();
      if (!chunks.length) throw new Error('没有收到可播放的声音。');
      const blob = new Blob(chunks, { type: 'audio/mpeg' });
      if (this.bytes + blob.size > 24 * 1024 * 1024) this.clear();
      this.cache.set(text, blob);
      this.bytes += blob.size;
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }

  async play(host: VoiceHost, text: string, volume: number, signal: AbortSignal, onPlaying: () => void) {
    const cached = this.cache.get(text);
    const media = !cached && typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/mpeg')
      ? new MediaSource() : null;
    if (!cached && !media) {
      for await (const _ of this.synthesize(host, text, signal)) { /* buffer the complete clip */ }
    }
    signal.throwIfAborted();
    const url = URL.createObjectURL(media ?? this.cache.get(text)!);
    const player = new Audio();
    player.volume = volume;
    player.addEventListener('playing', onPlaying, { once: true });
    try {
      const buffered = media ? appendMp3(media, this.synthesize(host, text, signal), signal) : Promise.resolve();
      const ended = mediaEvent(player, 'ended', signal);
      player.src = url;
      await Promise.all([buffered, player.play(), ended]);
    } finally {
      player.pause();
      player.removeEventListener('playing', onPlaying);
      player.removeAttribute('src');
      player.load();
      URL.revokeObjectURL(url);
    }
  }
}
