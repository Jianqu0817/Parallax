export const voiceNodes = {
  'https://api.minimax.cn': '国内 · minimax.cn',
  'https://api.minimaxi.com': '国内 · minimaxi.com',
  'https://api.minimax.io': '国际 · minimax.io',
} as const;

export interface VoiceSettings {
  endpoint: keyof typeof voiceNodes;
  groupId: string;
  model: string;
  voiceId: string;
  speed: number;
  volume: number;
  auto: 'manual' | 'immersive' | 'all';
  hasKey: boolean;
}

export const defaultVoice: VoiceSettings = {
  endpoint: 'https://api.minimax.cn', groupId: '', model: 'speech-2.8-turbo',
  voiceId: 'Chinese (Mandarin)_Warm_Girl', speed: 0.96, volume: 0.8,
  auto: 'manual', hasKey: false,
};

export interface VoiceHost {
  settings(): Promise<VoiceSettings>;
  save(input: VoiceSettings & { apiKey?: string; clearKey?: boolean }): Promise<VoiceSettings>;
  // First pull starts synthesis. Later pulls return the next MP3 chunk, null at EOF.
  next(id: string, text?: string): Promise<Uint8Array | null>;
  stop(id: string): Promise<void>;
}
