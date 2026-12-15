import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Monitor, X } from 'lucide-react';
import type { ModelSettings } from '../../../contracts/rc2.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { SelectionPill } from '../theme/MotionShell.tsx';

const studyProfile = { contextProfile: 'study-500k', contextWindow: 500000, maxTokens: 65536 } as const;

function supportsStudyProfile(model: string) {
  return model.trim().toLowerCase() === 'glm-5.3-flash';
}

export function ModelSettingsModal() {
  const host = useWorkbenchStore((s) => s.host);
  const open = useWorkbenchStore((s) => s.modelSettingsOpen);
  const setOpen = useWorkbenchStore((s) => s.setModelSettingsOpen);
  const refreshModelInfo = useWorkbenchStore((s) => s.refreshModelInfo);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [api, setApi] = useState<ModelSettings['api']>('openai-completions');
  const [baseUrl, setBaseUrl] = useState('');
  const [current, setCurrent] = useState<ModelSettings | null>(null);
  const [useStudyProfile, setUseStudyProfile] = useState(false);
  const [model, setModel] = useState('');
  const [contextWindow, setContextWindow] = useState<string>('');
  const [maxTokens, setMaxTokens] = useState<string>('');
  const [hasKey, setHasKey] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');

  useEffect(() => {
    if (!open) {
      setApiKeyInput('');
      setCurrent(null);
      setError(null);
      return;
    }
    if (!host.getModelSettings) return;
    let active = true;
    setLoading(true);
    setError(null);
    void host
      .getModelSettings()
      .then((res) => {
        if (!active) return;
        setApi(res.api ?? 'openai-completions');
        setBaseUrl(res.baseUrl ?? '');
        setCurrent(res);
        setModel(res.model ?? '');
        const study = supportsStudyProfile(res.model) && res.contextProfile === 'study-500k';
        setUseStudyProfile(study);
        // Keep the custom draft separate so switching models never inherits preset limits.
        setContextWindow(!study && res.contextWindow ? String(res.contextWindow) : '');
        setMaxTokens(!study && res.maxTokens ? String(res.maxTokens) : '');
        setHasKey(Boolean(res.hasKey));
        setApiKeyInput('');
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : '读取模型配置失败');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [host, open]);

  if (!open) return null;

  const trimmedBaseUrl = baseUrl.trim();
  const trimmedModel = model.trim();
  const baseUrlChanged = !!current && trimmedBaseUrl !== current.baseUrl.trim();
  const keyMissingAfterUrlChange = baseUrlChanged && !apiKeyInput.trim();
  const canSave =
    Boolean(host.saveModelSettings) &&
    !!current &&
    !loading &&
    !saving &&
    Boolean(trimmedBaseUrl) &&
    Boolean(trimmedModel);

  const handleClose = () => {
    setApiKeyInput('');
    setError(null);
    setOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.saveModelSettings || !canSave) return;
    setSaving(true);
    setError(null);
    try {
      const parsedCtx = Number(contextWindow);
      const parsedMax = Number(maxTokens);
      const payload: ModelSettings & { apiKey?: string } = {
        api,
        baseUrl: trimmedBaseUrl,
        model: trimmedModel,
        ...(Number.isFinite(parsedCtx) && parsedCtx > 0 ? { contextWindow: Math.round(parsedCtx) } : {}),
        ...(Number.isFinite(parsedMax) && parsedMax > 0 ? { maxTokens: Math.round(parsedMax) } : {}),
        ...(useStudyProfile ? studyProfile : {}),
        ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
      };
      const res = await host.saveModelSettings(payload);
      setHasKey(Boolean(res.hasKey));
      setApiKeyInput('');
      await refreshModelInfo();
      setSaving(false);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存模型配置失败');
      setSaving(false);
    }
  };

  return (
    <div
      className="px-modal-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="模型与 API 配置"
      onClick={handleClose}
    >
      <div className="px-modal px-settings" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Monitor size={16} style={{ color: 'var(--color-accent-ink)' }} />
            <strong style={{ fontSize: 15 }}>模型与接口配置</strong>
          </div>
          <button
            type="button"
            className="px-icon-btn"
            aria-label="关闭模型配置"
            onClick={handleClose}
          >
            <X size={15} />
          </button>
        </div>

        <form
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
                if (!supportsStudyProfile(e.target.value)) setUseStudyProfile(false);
              }}
            />
          </label>

          {supportsStudyProfile(model) && (
            <div className="px-profile-row" role="group" aria-label="上下文预设">
              <span>上下文预设</span>
              <div className="px-segmented">
                <button type="button" className="px-segmented__btn" aria-pressed={!useStudyProfile}
                  disabled={loading || saving} onClick={() => setUseStudyProfile(false)}>
                  {!useStudyProfile && <SelectionPill layoutId="px-profile-pill" />}
                  自定义
                </button>
                <button type="button" className="px-segmented__btn" aria-pressed={useStudyProfile}
                  disabled={loading || saving} onClick={() => setUseStudyProfile(true)}>
                  {useStudyProfile && <SelectionPill layoutId="px-profile-pill" />}
                  学习与研究 · 500K
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label className="px-assess-field">
              <span>上下文窗口（tokens）</span>
              <input
                type="number"
                className="px-custom-instr"
                aria-label="上下文窗口"
                placeholder="使用默认值"
                readOnly={useStudyProfile}
                value={useStudyProfile ? studyProfile.contextWindow : contextWindow}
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
                readOnly={useStudyProfile}
                value={useStudyProfile ? studyProfile.maxTokens : maxTokens}
                disabled={loading || saving}
                onChange={(e) => setMaxTokens(e.target.value)}
              />
            </label>
          </div>

          {current && (
            <div className="px-profile-summary">
              {current.model ? '当前生效' : '默认设置'}：窗口 {current.contextWindow?.toLocaleString('en-US') ?? '默认'} · 单次上限 {current.maxTokens?.toLocaleString('en-US') ?? '默认'}
              {current.thinking && <> · 思考：{current.thinking === 'enabled' ? '已明确启用' : '由服务端决定'}</>}
              {useStudyProfile && current.contextProfile !== 'study-500k' && (
                <strong>保存后改为 500,000 / 65,536，输出预算包含思考。</strong>
              )}
            </div>
          )}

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

          {error && (
            <div className="px-error-box" style={{ margin: 0 }} role="alert">
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button type="button" className="px-btn" onClick={handleClose} disabled={saving}>
              取消
            </button>
            <button type="submit" className="px-btn px-btn--primary" disabled={!canSave}>
              {saving ? '保存中…' : '保存配置'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
