import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound } from 'lucide-react';
import { searchEndpoint, studyPresets, supportsStudyProfile, type ModelSettings } from '../../../contracts/rc2.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { SelectionPill } from '../theme/MotionShell.tsx';

const profileOptions = [
  { name: undefined, label: '自定义' },
  { name: 'study-500k', label: '学习与研究 · 500K' },
  { name: 'study-1m', label: '学习与研究 · 1M' },
] as const;

export function ModelSettingsPanel({ close, active }: { close: () => void; active: boolean }) {
  const host = useWorkbenchStore((s) => s.host);
  const refreshModelInfo = useWorkbenchStore((s) => s.refreshModelInfo);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [api, setApi] = useState<ModelSettings['api']>('openai-completions');
  const [baseUrl, setBaseUrl] = useState('');
  const [current, setCurrent] = useState<ModelSettings | null>(null);
  const [searchMode, setSearchMode] = useState<NonNullable<ModelSettings['searchMode']>>('free');
  const [contextProfile, setContextProfile] = useState<ModelSettings['contextProfile']>();
  const [model, setModel] = useState('');
  const [visionChoice, setVisionChoice] = useState<{ model: string; enabled: boolean }>();
  const [contextWindow, setContextWindow] = useState<string>('');
  const [maxTokens, setMaxTokens] = useState<string>('');
  const [hasKey, setHasKey] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');

  const visible = useRef(active);
  useEffect(() => {
    visible.current = active;
    return () => { visible.current = false; };
  }, [active]);

  useEffect(() => {
    if (!host.getModelSettings) return;
    let mounted = true;
    setLoading(true);
    setError(null);
    void host
      .getModelSettings()
      .then((res) => {
        if (!mounted) return;
        setApi(res.api ?? 'openai-completions');
        setBaseUrl(res.baseUrl ?? '');
        setCurrent(res);
        setSearchMode(res.searchMode ?? 'free');
        setModel(res.model ?? '');
        const study = supportsStudyProfile(res.model) ? res.contextProfile : undefined;
        setContextProfile(study);
        // Keep the custom draft separate so switching models never inherits preset limits.
        setContextWindow(!study && res.contextWindow ? String(res.contextWindow) : '');
        setMaxTokens(!study && res.maxTokens ? String(res.maxTokens) : '');
        setHasKey(Boolean(res.hasKey));
        setApiKeyInput('');
        setLoading(false);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : '读取模型配置失败');
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [host]);

  const preset = contextProfile && studyPresets[contextProfile];
  const trimmedBaseUrl = baseUrl.trim();
  const officialSearch = searchEndpoint(trimmedBaseUrl);
  const activeSearch = searchMode === 'zai' && !officialSearch ? 'free' : searchMode;
  const trimmedModel = model.trim();
  const vision = visionChoice?.model === trimmedModel
    ? visionChoice.enabled
    : (current?.model === trimmedModel ? current.vision : undefined) ?? supportsStudyProfile(trimmedModel);
  const baseUrlChanged = !!current && trimmedBaseUrl !== current.baseUrl.trim();
  const keyMissingAfterUrlChange = baseUrlChanged && !apiKeyInput.trim();
  const canSave =
    Boolean(host.saveModelSettings) &&
    !!current &&
    !loading &&
    !saving &&
    Boolean(trimmedBaseUrl) &&
    Boolean(trimmedModel);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.saveModelSettings || !canSave) return;
    setSaving(true);
    setError(null);
    try {
      const parsedCtx = Number(contextWindow);
      const parsedMax = Number(maxTokens);
      const payload: ModelSettings = {
        api,
        baseUrl: trimmedBaseUrl,
        searchMode: activeSearch,
        vision,
        model: trimmedModel,
        ...(Number.isFinite(parsedCtx) && parsedCtx > 0 ? { contextWindow: Math.round(parsedCtx) } : {}),
        ...(Number.isFinite(parsedMax) && parsedMax > 0 ? { maxTokens: Math.round(parsedMax) } : {}),
        ...(preset ? { contextProfile, ...preset } : {}),
      };
      const res = await host.saveModelSettings({
        ...payload,
        ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
      });
      setCurrent(payload);
      setHasKey(Boolean(res.hasKey));
      setApiKeyInput('');
      await refreshModelInfo();
      setSaving(false);
      if (visible.current) close();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存模型配置失败');
      setSaving(false);
    }
  };

  return (
    <form
      aria-label="模型与 API 配置"
      onSubmit={(e) => void handleSubmit(e)}
      style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 12,
          padding: '6px 10px',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--color-accent-soft)',
          color: 'var(--color-ink-soft)',
        }}
      >
        {hasKey ? (
          <>
            <CheckCircle2 size={14} style={{ color: 'var(--color-success)' }} />
            <span>本机已配置 API Key。地址不变时，留空即可保留密钥。</span>
          </>
        ) : (
          <>
            <KeyRound size={14} style={{ color: 'var(--color-accent-ink)' }} />
            <span>当前尚未保存 API Key，请填写下方密钥以启用真实模型对话。</span>
          </>
        )}
      </div>

      <label className="px-assess-field">
        <span>接口协议</span>
        <select
          aria-label="接口协议"
          className="px-select"
          value={api}
          disabled={loading || saving}
          onChange={(e) => setApi(e.target.value as ModelSettings['api'])}
        >
          <option value="openai-completions">OpenAI Completions 兼容接口</option>
          <option value="anthropic-messages">Anthropic Messages 接口</option>
        </select>
      </label>

      <label className="px-assess-field">
        <span>接口地址 Base URL（必填）</span>
        <input
          type="url"
          className="px-custom-instr"
          aria-label="接口地址"
          placeholder="https://api.openai.com/v1"
          value={baseUrl}
          disabled={loading || saving}
          onChange={(e) => setBaseUrl(e.target.value)}
        />
      </label>

      <label className="px-assess-field">
        <span>模型名称 Model（必填）</span>
        <input
          type="text"
          className="px-custom-instr"
          aria-label="模型名称"
          placeholder="例如：gpt-4o 或 claude-sonnet-4-5"
          value={model}
          disabled={loading || saving}
          onChange={(e) => {
            setModel(e.target.value);
            if (!supportsStudyProfile(e.target.value)) setContextProfile(undefined);
          }}
        />
      </label>

      <label className="px-assess-field">
        <span>API Key（{hasKey && !baseUrlChanged ? '留空保留当前密钥' : '填写新密钥'}）</span>
        <input
          type="password"
          autoComplete="off"
          className="px-custom-instr"
          aria-label="API Key"
          placeholder={hasKey && !baseUrlChanged ? '已配置，如需替换请重新输入…' : 'sk-...'}
          value={apiKeyInput}
          disabled={loading || saving}
          onChange={(e) => setApiKeyInput(e.target.value)}
        />
      </label>

      {keyMissingAfterUrlChange && (
        <div
          role="note"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 6,
            fontSize: 12,
            padding: '6px 10px',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(181, 114, 18, 0.1)',
            color: 'var(--color-warning)',
          }}
        >
          <AlertTriangle size={14} style={{ flex: 'none', marginTop: 2 }} />
          <span>检测到接口地址已更改。请填写新地址对应的 API Key，否则旧密钥不会自动延续到新地址。</span>
        </div>
      )}

      <label className="px-pref-row">
        <span>
          按需查看 PDF 原图
          <span id="vision-description" style={{ display: 'block', fontSize: 12, lineHeight: 1.5, color: 'var(--color-ink-soft)' }}>
            按需将整页或局部发给当前主模型。接口须支持图片。「仅使用选段」不发图。
          </span>
        </span>
        <input type="checkbox" aria-label="按需查看 PDF 原图" aria-describedby="vision-description"
          checked={vision} disabled={loading || saving || !trimmedModel} style={{ flex: 'none' }}
          onChange={e => setVisionChoice({ model: trimmedModel, enabled: e.target.checked })} />
      </label>

      {supportsStudyProfile(model) && (
        <div className="px-profile-row" role="group" aria-label="上下文预设">
          <span>上下文预设</span>
          <div className="px-segmented">
            {profileOptions.map(({ name, label }) => (
              <button key={label} type="button" className="px-segmented__btn" aria-pressed={contextProfile === name}
                disabled={loading || saving} onClick={() => setContextProfile(name)}>
                {contextProfile === name && <SelectionPill layoutId="px-profile-pill" />}
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <label className="px-assess-field">
          <span>上下文窗口（tokens）</span>
          <input
            type="number"
            className="px-custom-instr"
            aria-label="上下文窗口"
            placeholder="使用默认值"
            readOnly={!!preset}
            value={preset?.contextWindow ?? contextWindow}
            disabled={loading || saving}
            onChange={(e) => setContextWindow(e.target.value)}
          />
        </label>
        <label className="px-assess-field">
          <span>单次输出上限（tokens）</span>
          <input
            type="number"
            className="px-custom-instr"
            aria-label="单次输出上限"
            placeholder="使用默认值"
            readOnly={!!preset}
            value={preset?.maxTokens ?? maxTokens}
            disabled={loading || saving}
            onChange={(e) => setMaxTokens(e.target.value)}
          />
        </label>
      </div>

      {current && (
        <div className="px-profile-summary">
          {current.model ? '当前生效' : '默认设置'}：窗口 {current.contextWindow?.toLocaleString('en-US') ?? '默认'} · 单次上限 {current.maxTokens?.toLocaleString('en-US') ?? '默认'}
          {current.thinking && <> · 思考：{current.thinking === 'enabled' ? '已明确启用' : '由服务端决定'}</>}
          {preset && current.contextProfile !== contextProfile && (
            <strong>保存后改为 {preset.contextWindow.toLocaleString('en-US')} / {preset.maxTokens.toLocaleString('en-US')}。</strong>
          )}
          {preset && <div>请确认接口支持所选窗口和输出上限。输出预算包含思考。</div>}
        </div>
      )}

      <label className="px-assess-field">
        <span>对话中的联网查证</span>
        <select className="px-select" aria-label="联网查证" value={activeSearch}
          onChange={e=>setSearchMode(e.target.value as typeof searchMode)} disabled={loading || saving}>
          <option value="free">免费公开检索</option>
          <option value="zai" disabled={!officialSearch}>智谱 / Z.AI 网页搜索（可能按次收费）</option>
          <option value="off">关闭联网查证</option>
        </select>
        <span style={{fontSize:12, lineHeight:1.5, color:'var(--color-ink-soft)'}}>
          {activeSearch === 'off' ? '本地资料仍可查阅，已委托的后台研究单独管理。' :
            (activeSearch === 'zai' ? '网页搜索使用当前官方接口密钥，按账户规则计费。' :
              '网页搜索使用 Mwmbl，中文另查维基百科。' + (!officialSearch ? '智谱搜索需使用官方模型接口。' : ''))
              + '论文查 arXiv 和 Crossref。公开查询直接发送，私人内容需确认。'}
        </span>
      </label>

      {error && (
        <div className="px-error-box" style={{ margin: 0 }} role="alert">
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
        <button type="button" className="px-btn" onClick={close} disabled={saving}>
          取消
        </button>
        <button type="submit" className="px-btn px-btn--primary" disabled={!canSave}>
          {saving ? '保存中…' : '保存配置'}
        </button>
      </div>
    </form>
  );
}
