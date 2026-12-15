import type { VoiceHost, VoiceSettings } from '../../../contracts/voice.ts';
import type { WorkbenchState } from '../state/workbenchStore.ts';
import { ClassroomAudioEngine } from './audioEngine.ts';
import { speechParts, spokenProse } from './speech.ts';

export interface Playback {
  id: string;
  phase: 'loading' | 'playing' | 'waiting' | 'error';
  message?: string;
}

export const previewId = 'voice-preview';
export function voiceError(error: unknown) {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : '语音播放失败。';
}

export class Narration {
  private classroomTurn?: string;
  private engine = new ClassroomAudioEngine();
  private settings?: VoiceSettings;
  private active?: AbortController;
  private wake?: () => void;
  private playback?: Playback;
  private listeners = new Set<() => void>();

  constructor(readonly host: VoiceHost) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  snapshot = () => this.playback;
  private update(value?: Playback) {
    this.playback = value;
    this.listeners.forEach(listener => listener());
  }

  configure(settings: VoiceSettings) {
    this.classroomTurn = undefined;
    this.stop();
    this.engine.clear();
    this.settings = settings;
  }

  stop = () => {
    this.active?.abort();
    this.active = undefined;
    this.wake?.();
    this.wake = undefined;
    if (this.playback) this.update();
  };

  onChange = (state: WorkbenchState, prev: WorkbenchState) => {
    if (state.displayMode !== prev.displayMode || state.conversationId !== prev.conversationId) {
      this.classroomTurn = undefined;
    }
    if (state.conversationId !== prev.conversationId) {
      this.stop();
      this.engine.clear();
      return;
    }
    if (state.displayMode !== prev.displayMode) this.stop();
    const id = state.activeTurnId;
    if (id && id !== prev.activeTurnId) {
      this.stop();
      this.classroomTurn = undefined;
      const settings = this.settings;
      if (!settings?.hasKey || !settings.volume || settings.auto === 'manual') return;
      if (document.hidden) return;
      if (state.displayMode === 'immersive') {
        this.classroomTurn = id;
        return;
      }
      if (settings.auto === 'immersive') return;
      void this.read(id, '', false);
    }
    if (!this.active || this.playback?.id !== (id ?? prev.activeTurnId)) return;
    const record = state.turns.at(-1);
    if (!record || record.turn.turnId !== this.playback.id || (!id && record.status !== 'completed')) {
      this.stop();
      return;
    }
    // The immersive player owns one visible beat, not the accumulating answer.
    if (state.displayMode !== 'immersive' && !this.final && state.turns !== prev.turns) {
      this.text = record.text;
      this.final = record.status === 'completed';
      this.wake?.();
    }
  };

  readBeat(id: string, text: string) {
    if (this.classroomTurn === id && !document.hidden) void this.read(id, text);
  }

  private text = '';
  private final = true;

  async read(id: string, text: string, final = true) {
    this.stop();
    this.text = text;
    this.final = final;
    const controller = new AbortController();
    this.active = controller;
    const { signal } = controller;
    const show = (phase: Playback['phase']) => {
      if (!signal.aborted) this.update({ id, phase });
    };
    let index = 0;
    try {
      const volume = this.settings?.volume ?? 0.8;
      if (!volume) throw new Error('朗读音量为零，请在语音设置中调高音量。');
      while (!signal.aborted) {
        const part = speechParts(spokenProse(this.text), this.final)[index];
        if (!part) {
          if (this.final) {
            if (!index && final) throw new Error('没有适合朗读的正文。');
            break;
          }
          if (this.playback?.phase !== 'waiting') show('waiting');
          await new Promise<void>(resolve => { this.wake = resolve; });
          if (!signal.aborted) this.wake = undefined;
          continue;
        }
        show('loading');
        await this.engine.play(this.host, part, volume, signal, () => show('playing'));
        index++;
      }
      if (!signal.aborted) this.update();
    } catch (error) {
      if (!signal.aborted) {
        controller.abort();
        this.update({ id, phase: 'error', message: voiceError(error) });
      }
    } finally {
      if (this.active === controller) this.active = undefined;
    }
  }
}
