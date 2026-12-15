import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { defaultVoice, voiceNodes, type VoiceSettings } from '../../../contracts/voice.ts';
import { WorkbenchStoreContext, useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import type { TurnRecord } from '../host/eventReducer.ts';
import { Narration, previewId, voiceError, type Playback } from './narration.ts';
import './voice.css';

const VoiceContext = createContext<{
  player: Narration;
  playback?: Playback;
  settings: VoiceSettings;
  loadError: string;
  saved(value: VoiceSettings): void;
  open(): void;
} | null>(null);

export function VoiceProvider({ children }: { children: ReactNode }) {
  const store = useContext(WorkbenchStoreContext)!;
  const host = useWorkbenchStore(s => s.host.voice);
  const player = useMemo(() => host && new Narration(host), [host]);
  const [settings, setSettings] = useState(defaultVoice);
  const setSettingsPage = useWorkbenchStore(s => s.setSettingsPage);
  const [loadError, setLoadError] = useState('');
  const playback = useSyncExternalStore(player?.subscribe ?? noSubscription, player?.snapshot ?? noPlayback);
  useEffect(() => {
    if (!player) return;
    let alive = true;
    void player.host.settings().then(value => {
      if (!alive) return;
      player.configure(value);
      setSettings(value);
    }).catch(error => { if (alive) setLoadError(voiceError(error)); });
    const unsubscribe = store.subscribe(player.onChange);
    const onHide = () => { if (document.hidden) player.stop(); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      alive = false;
      unsubscribe();
      document.removeEventListener('visibilitychange', onHide);
      player.stop();
    };
  }, [player, store]);

  useEffect(() => {
    if (playback?.phase === 'error') setSettingsPage('voice');
  }, [playback, setSettingsPage]);

  if (!player) return children;
  const saved = (value: VoiceSettings) => {
    player.configure(value);
    setSettings(value);
    setLoadError('');
  };
  return <VoiceContext.Provider value={{
    player, settings, playback, loadError, saved, open: () => setSettingsPage('voice'),
  }}>
    {children}
  </VoiceContext.Provider>;
}
const noSubscription = () => () => {};
const noPlayback = () => undefined;

export function useClassroomVoice(turnId: string | undefined, index: number, line: string | undefined, paused: boolean) {
  const player = useContext(VoiceContext)?.player;
  const last = useRef<string | null>(null);
  useEffect(() => {
    const key = turnId + ':' + index;
    if (last.current !== key) last.current = null;
    if (!player || !turnId || !line || paused) return;
    if (last.current !== key) {
      last.current = key;
      player.readBeat(turnId, line);
    }
    return () => {
      if (player.snapshot()?.id === turnId) player.stop();
    };
  }, [player, turnId, index, line, paused]);
}

export function ReadAloud({ record, line }: { record: TurnRecord; line?: string }) {
  const voice = useContext(VoiceContext);
  if (!voice) return null;
  const { playback, player, settings } = voice;
  const id = record.turn.turnId;
  const busy = playback?.id === id && playback.phase !== 'error';
  if (!busy && (line !== undefined ? !line : record.status !== 'completed' || !record.text.trim())) return null;
  const label = busy ? '停止朗读' : '朗读';
  return <button type="button" className="px-cite-btn px-read-aloud" aria-label={label}
    title={busy ? label : '用 MiniMax 朗读这条回答'}
    onClick={() => {
      if (busy) player.stop();
      else if (!settings.hasKey) voice.open();
      else void player.read(id, line ?? record.text);
    }}>
    {busy ? <Square size={12} /> : <Volume2 size={14} />}
    <span>{busy && playback.phase === 'loading' ? '合成中' : label}</span>
  </button>;
}

const voiceChoices = [
  ['Chinese (Mandarin)_Warm_Girl', '温暖少女'],
  ['Chinese (Mandarin)_Warm_Bestie', '温暖闺蜜'],
  ['Chinese (Mandarin)_Wise_Women', '阅历姐姐'],
  ['Chinese (Mandarin)_Gentleman', '温润男声'],
  ['female-shaonv', '少女音色'],
];

export function VoiceSettingsPanel({ close, active }: { close: () => void; active: boolean }) {
  const { settings, player, playback, saved, loadError } = useContext(VoiceContext)!;
  const visible = useRef(active);
  useLayoutEffect(() => {
    if (!active) return;
    visible.current = true;
    if (player.snapshot()?.phase !== 'error') player.stop();
    return () => {
      visible.current = false;
      if (player.snapshot()?.id === previewId) player.stop();
    };
  }, [active, player]);

  const [changes, setDraft] = useState<VoiceSettings>();
  const draft = changes ?? settings;
  const [apiKey, setKey] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [customChoice, setCustom] = useState<boolean>();
  const custom = customChoice ?? !voiceChoices.some(([id]) => id === draft.voiceId);
  const preview = playback?.id === previewId && playback.phase !== 'error';
  const retained = settings.hasKey && draft.endpoint === settings.endpoint;
  const update = (fields: Partial<VoiceSettings>) => {
    player.stop();
    setError('');
    setDraft({ ...draft, ...fields });
  };
  async function save(action: 'save' | 'preview' | 'clear') {
    if (action === 'preview' && preview) return player.stop();
    if (action !== 'clear' && !retained && !apiKey.trim()) {
      setError('请先填写该节点的 MiniMax 语音密钥。');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const value = await player.host.save(action === 'clear'
        ? { ...settings, clearKey: true } : { ...draft, apiKey });
      saved(value);
      setDraft(value);
      setKey('');
      if (!visible.current) return;
      if (action === 'preview') void player.read(previewId, '你好，我是小Z。我们从你最感兴趣的问题开始吧。');
      if (action === 'save') close();
    } catch (err) {
      setError(voiceError(err));
    } finally {
      setSaving(false);
    }
  }

  const message = error || playback?.message || loadError;
  return <form className="px-voice" aria-label="语音设置"
    onSubmit={e => { e.preventDefault(); void save('save'); }}>
    <label>朗读方式
      <select value={draft.auto} onChange={e => update({ auto: e.target.value as VoiceSettings['auto'] })}>
        <option value="manual">手动 · 点击回答旁的朗读</option>
        <option value="immersive">仅在沉浸课堂自动朗读</option>
        <option value="all">所有对话自动朗读</option>
      </select>
    </label>
    <div className="px-voice-grid">
      <label>服务节点<select value={draft.endpoint} onChange={e => {
        setKey(''); update({ endpoint: e.target.value as VoiceSettings['endpoint'] });
      }}>
        {Object.entries(voiceNodes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>语音模型<input list="px-voice-models" required value={draft.model} onChange={e => update({ model: e.target.value })} /></label>
      <datalist id="px-voice-models"><option value="speech-2.8-turbo"/><option value="speech-2.8-hd"/></datalist>
    </div>
    <label>MiniMax API Key
      <input type="password" autoComplete="off" value={apiKey} onChange={e => { setKey(e.target.value); setError(''); }}
        placeholder={retained ? '本机已加密保存，留空保留' : '使用语音服务的独立密钥'} />
    </label>
    <label>音色<select value={custom ? '' : draft.voiceId} onChange={e => {
      setCustom(!e.target.value); update({ voiceId: e.target.value });
    }}>
      {voiceChoices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      <option value="">自定义音色 ID</option>
    </select></label>
    {custom && <label>音色 ID<input required placeholder="粘贴你的 MiniMax 音色 ID" value={draft.voiceId}
      onChange={e => update({ voiceId: e.target.value })}/></label>}
    <div className="px-voice-grid">
      <label>语速 · {draft.speed.toFixed(2)} 倍<input type="range" min="0.5" max="2" step="0.01"
        value={draft.speed} onChange={e => update({ speed: +e.target.value })}/></label>
      <label>音量 · {Math.round(draft.volume * 100)}%<input type="range" min="0" max="1" step="0.01"
        value={draft.volume} onChange={e => update({ volume: +e.target.value })}/></label>
    </div>
    <details><summary>更多设置</summary>
      <label>Group ID（选填）<input value={draft.groupId} onChange={e => update({ groupId: e.target.value })}/></label>
      {settings.hasKey && <button type="button" className="px-btn" disabled={saving}
        onClick={() => void save('clear')}>移除本机语音密钥并关闭自动朗读</button>}
    </details>
    <p>试听和朗读会将要读的文字发送给 MiniMax，按账户规则计费。自动朗读只读新回答；沉浸课堂随翻页逐段朗读。</p>
    {message && <div className="px-error-box" role="alert">{message}</div>}
    <footer>
      <button className="px-btn" type="button" disabled={saving} onClick={() => void save('preview')}>
        {preview ? <Square size={13}/> : <Volume2 size={15}/>}
        {preview ? '停止试听' : '保存并试听'}
      </button>
      <button className="px-btn" disabled={saving} type="button" onClick={close}>取消</button>
      <button className="px-btn px-btn--primary" disabled={saving} type="submit">保存</button>
    </footer>
  </form>;
}
