import { useLayoutEffect, useState } from 'react';
import type { TurnRecord } from '../host/eventReducer.ts';

// Bridge gaps between streamed tokens, never the end of a turn.
const speechGapMs = 650;

export function useXiaoZCue(latest: TurnRecord | undefined, activeTurnId: string | null) {
  const active = latest?.turn.turnId === activeTurnId ? latest : undefined;
  const thinking = active?.status === 'streaming';
  const lastTextAt = thinking && !active.compacting &&
    !active.activities.some((operation) => operation.state === 'running')
    ? active.lastTextAt : undefined;
  const [recentOutput, setRecentOutput] = useState(false);

  useLayoutEffect(() => {
    const remaining = lastTextAt === undefined ? 0 : lastTextAt + speechGapMs - performance.now();
    setRecentOutput(remaining > 0);
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setRecentOutput(false), remaining);
    return () => window.clearTimeout(timer);
  }, [lastTextAt]);

  const speaking = lastTextAt !== undefined && recentOutput;
  const question = speaking && active?.turn.action === 'compare';
  const emotion = speaking
    ? question ? 'curious' : 'explaining'
    : thinking ? 'thinking' : 'neutral';
  return { speaking, emotion, question };
}
