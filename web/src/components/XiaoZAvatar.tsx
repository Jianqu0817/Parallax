import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { LangCorePackage } from '../theme/langcoreAvatar.ts';
import '../theme/avatar.css';

const LangCoreAvatarEngine = lazy(() => import('../theme/LangCoreAvatarEngine.tsx'));

interface CharacterPackage {
  name: string;
  rig_type: string;
  sprites: Record<string, string> & { neutral: string };
  portrait: string;
  langcore?: LangCorePackage;
}

const CHARACTER_DIR = './assets/personas/zhipu_xiaoz/';
let cachedCharacter: Promise<CharacterPackage> | null = null;

function loadXiaoZ(): Promise<CharacterPackage> {
  if (!cachedCharacter) {
    cachedCharacter = fetch(`${CHARACTER_DIR}character.json`, { cache: 'no-cache' }).then((res) => {
      if (!res.ok) throw new Error('Xiao Z character.json unavailable');
      return res.json() as Promise<CharacterPackage>;
    });
  }
  return cachedCharacter;
}

export type XiaoZFraming = 'full' | 'half' | 'avatar';

export interface XiaoZAvatarProps {
  emotion?: string;
  pose?: string;
  pointing?: boolean;
  compact?: boolean;
  closeup?: boolean;
  framing?: XiaoZFraming;
  speaking?: boolean;
  beat?: number;
  question?: boolean;
  className?: string;
}

const spriteByEmotion: Record<string, string> = {
  neutral: 'sprites/neutral.webp',
  explaining: 'sprites/explaining.webp',
  curious: 'sprites/curious.webp',
  encouraging: 'sprites/encouraging.webp',
  empathetic: 'sprites/empathetic.webp',
  focused: 'sprites/explaining.webp',
  point_board: 'sprites/point_board.webp',
  listening: 'sprites/neutral.webp',
};

export function XiaoZAvatar({
  emotion = 'neutral',
  pose = 'idle',
  pointing = false,
  compact = false,
  closeup = false,
  framing,
  speaking = false,
  beat,
  question = false,
  className,
}: XiaoZAvatarProps) {
  const [pkg, setPkg] = useState<CharacterPackage | null>(null);
  const [liveStatus, setLiveStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [fallbackIndex, setFallbackIndex] = useState(0);

  useEffect(() => {
    let active = true;
    void loadXiaoZ()
      .then((data) => {
        if (active) setPkg(data);
      })
      .catch(() => {
        if (active) setLiveStatus('failed');
      });
    return () => {
      active = false;
    };
  }, []);

  const onReady = useCallback(() => setLiveStatus('ready'), []);
  const onLoading = useCallback(() => setLiveStatus('loading'), []);
  const onFallback = useCallback(() => setLiveStatus('failed'), []);

  const resolvedFraming: XiaoZFraming =
    framing ?? (compact ? 'avatar' : closeup ? 'half' : 'full');
  const isAvatar = resolvedFraming === 'avatar';
  const useHalfCamera = resolvedFraming === 'half' || (!framing && closeup);

  const candidates = isAvatar
    ? [
        `${CHARACTER_DIR}${pkg?.portrait ?? 'langcore/characters/nemuri/avatar.png'}`,
        './xiaoz-icon.png',
      ]
    : [
        `${CHARACTER_DIR}${pointing ? 'sprites/point_board.webp' : spriteByEmotion[emotion] ?? 'sprites/neutral.webp'}`,
        `${CHARACTER_DIR}sprites/neutral.webp`,
        `${CHARACTER_DIR}langcore/neutral.png`,
        './xiaoz-icon.png',
      ];

  const imgSrc = candidates[Math.min(fallbackIndex, candidates.length - 1)];
  const liveReady = !isAvatar && liveStatus === 'ready';
  const langcoreModel = !isAvatar && liveStatus !== 'failed' ? pkg?.langcore : undefined;

  return (
    <span
      className={['lesson-avatar', isAvatar && 'lesson-avatar--compact', className]
        .filter(Boolean)
        .join(' ')}
      data-framing={resolvedFraming}
      data-closeup={(useHalfCamera && !!langcoreModel) || undefined}
      data-rig={langcoreModel && liveReady ? 'langcore' : 'sprite'}
      data-persona="zhipu_xiaoz"
      data-emotion={emotion}
      data-speaking={speaking}
      data-pose={pointing ? 'point' : pose}
    >
      {(isAvatar || !liveReady) && (
        <span className="lesson-avatar__layers" style={{ gridArea: '1 / 1' }}>
          <img
            className="lesson-avatar__image"
            src={imgSrc}
            alt="小Z"
            draggable={false}
            onError={() => setFallbackIndex((i) => Math.min(i + 1, candidates.length - 1))}
          />
        </span>
      )}
      {langcoreModel && (
        <Suspense fallback={null}>
          <LangCoreAvatarEngine
            model={langcoreModel}
            directory={CHARACTER_DIR}
            expression={emotion}
            pose={pose}
            pointing={pointing}
            closeup={useHalfCamera}
            speaking={speaking}
            beat={beat}
            question={question}
            name={pkg?.name ?? '小Z'}
            ready={liveReady}
            onReady={onReady}
            onLoading={onLoading}
            onFallback={onFallback}
          />
        </Suspense>
      )}
    </span>
  );
}
