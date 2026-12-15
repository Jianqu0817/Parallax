type SoundKind = 'full' | 'short' | 'done';

const SOUND_PATHS: Record<SoundKind, string> = {
  full: './brand/full.wav',
  short: './brand/short.wav',
  done: './brand/done.wav',
};

const playedDoneTaskIds = new Set<string>();
const activeAudios = new Set<HTMLAudioElement>();

export function playBrandSound(kind: SoundKind, enabled: boolean): () => void {
  if (!enabled || typeof window === 'undefined' || typeof Audio === 'undefined') {
    return () => {};
  }
  try {
    const audio = new Audio(SOUND_PATHS[kind]);
    audio.volume = kind === 'done' ? 0.45 : 0.5;
    activeAudios.add(audio);

    const cleanup = () => {
      audio.onended = null;
      audio.onerror = null;
      activeAudios.delete(audio);
    };

    audio.onended = cleanup;
    audio.onerror = cleanup;

    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(() => {
        cleanup();
      });
    }

    return () => {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // ignore audio teardown errors
      }
      cleanup();
    };
  } catch {
    return () => {};
  }
}

export function playTaskDoneSound(taskId: string, enabled: boolean): void {
  if (!taskId || playedDoneTaskIds.has(taskId)) return;
  playedDoneTaskIds.add(taskId);
  playBrandSound('done', enabled);
}

export function resetPlayedTaskSoundsForTests(): void {
  playedDoneTaskIds.clear();
}

export function stopAllBrandSounds(): void {
  for (const audio of Array.from(activeAudios)) {
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // ignore
    }
    activeAudios.delete(audio);
  }
}
