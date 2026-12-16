import { useLayoutEffect, useRef, useState } from 'react';
import { AudioLines, Check, Database, FolderOpen, Info, Monitor, Moon, Palette, Presentation, Sun, X } from 'lucide-react';
import { BRAND_MOTTO } from '../brand/brandData.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import type { SettingsPage } from '../state/workbenchStore.ts';
import { VoiceSettingsPanel } from '../voice/VoiceControls.tsx';
import { DemoPreferences } from './DemoPreferences.tsx';
import { ModelSettingsPanel } from './ModelSettingsModal.tsx';
import { ResetLearningDialog } from './ResetLearningDialog.tsx';
import { WorkspaceSettings } from './WorkspaceSettings.tsx';
import './settings.css';

const pages = [
  { id: 'general', label: '外观与偏好', icon: Palette },
  { id: 'model', label: '模型配置', icon: Monitor },
  { id: 'voice', label: '语音设置', icon: AudioLines },
  { id: 'classroom', label: '课堂场景', icon: Presentation },
  { id: 'workspace', label: '工作区', icon: FolderOpen },
  { id: 'data', label: '学习数据', icon: Database },
  { id: 'about', label: '关于 Parallax', icon: Info },
] as const;

export function SettingsCenter() {
  const page = useWorkbenchStore(s => s.settingsPage);
  return page && <SettingsDialog page={page} />;
}

function SettingsDialog({ page }: { page: SettingsPage }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const host = useWorkbenchStore(s => s.host);
  const conversationId = useWorkbenchStore(s => s.conversationId);
  const setPage = useWorkbenchStore(s => s.setSettingsPage);
  const close = () => setPage(null);
  const [visited, setVisited] = useState<SettingsPage[]>([page]);
  const current = pages.find(item => item.id === page)!;
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const visible = pages.filter(item => {
    if (item.id === 'model') return host.getModelSettings || host.saveModelSettings;
    if (item.id === 'voice') return host.voice;
    if (item.id === 'workspace') return host.agentWorkspace && host.changeAgentWorkspace;
    if (item.id === 'data') return host.resetLearningData || host.setExitPolicy;
    return true;
  });

  return (
    <dialog ref={dialog} className="px-center" aria-label="设置"
      onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.target === dialog.current) close(); }}
      onKeyDown={event => event.stopPropagation()}>
      <div className="px-center__body">
        <nav aria-label="设置分类">
          <strong>设置</strong>
          {visible.map(({ id, label, icon: Icon }) => (
            <button type="button" key={id} aria-current={page === id ? 'page' : undefined}
              onClick={() => {
                if (!visited.includes(id)) setVisited([...visited, id]);
                setPage(id);
              }}>
              <Icon size={16}/>{label}
            </button>
          ))}
        </nav>
        <div className="px-center__main">
          <header><strong>{current.label}</strong>
            <button type="button" className="px-icon-btn" aria-label="关闭设置" onClick={close}><X size={17}/></button>
          </header>
          {page === 'general' && <General />}
          {visited.includes('model') && <section hidden={page !== 'model'} className="px-settings">
            <ModelSettingsPanel active={page === 'model'} close={close} />
          </section>}
          {visited.includes('voice') && <section hidden={page !== 'voice'}>
            <VoiceSettingsPanel active={page === 'voice'} close={close} />
          </section>}
          {page === 'classroom' && <Classroom />}
          {page === 'workspace' && <WorkspaceSettings key={conversationId} />}
          {page === 'data' && <LearningData />}
          {page === 'about' && <About close={close}/>}
        </div>
      </div>
    </dialog>
  );
}

function General() {
  const theme = useWorkbenchStore(s => s.theme);
  const setTheme = useWorkbenchStore(s => s.setTheme);
  const palette = useWorkbenchStore(s => s.palette);
  const setPalette = useWorkbenchStore(s => s.setPalette);
  const fontScale = useWorkbenchStore(s => s.fontScale);
  const setFontScale = useWorkbenchStore(s => s.setFontScale);
  const reducedMotion = useWorkbenchStore(s => s.reducedMotion);
  const setReducedMotion = useWorkbenchStore(s => s.setReducedMotion);
  const soundEnabled = useWorkbenchStore(s => s.soundEnabled);
  const setSoundEnabled = useWorkbenchStore(s => s.setSoundEnabled);
  const splashEnabled = useWorkbenchStore(s => s.splashEnabled);
  const setSplashEnabled = useWorkbenchStore(s => s.setSplashEnabled);

  return <section className="px-prefs">
    <div className="px-prefs__pair">
      {([['light', '澄明浅色', Sun], ['dark', '深海夜色', Moon]] as const).map(([value, label, Icon]) =>
        <button key={value} type="button" className="px-prefs__sample" data-sample={value}
          aria-pressed={theme === value} onClick={() => setTheme(value)}>
          <i aria-hidden="true"><b/><b/><b/></i>
          <span><Icon size={15} />{label}{theme === value && <Check size={15}/>}</span>
        </button>)}
    </div>
    <div className="px-pref-row"><span>主题色板</span>
      <div className="stage-palettes">
        {([['clair', '澄明'], ['ether', '以太'], ['celadon', '月白'], ['twilight', '暮星']] as const).map(([id, name]) =>
          <button key={id} data-palette={id} type="button" aria-pressed={id === palette} onClick={() => setPalette(id)}>
            <i>{id === palette && <Check size={10}/>}</i>{name}
          </button>)}
      </div>
    </div>
    <div className="px-pref-row"><span>字号</span>
      <div className="px-pref-options">
        {([['sm', '紧凑'], ['md', '标准'], ['lg', '舒展']] as const).map(([id, label]) =>
          <button key={id} type="button" aria-pressed={fontScale === id} onClick={() => setFontScale(id)}>{label}</button>)}
      </div>
    </div>
    <label className="px-pref-row">减少动态效果<input type="checkbox" checked={reducedMotion} onChange={e => setReducedMotion(e.target.checked)} /></label>
    <label className="px-pref-row">启动与任务完成音<input type="checkbox" checked={soundEnabled} onChange={e => setSoundEnabled(e.target.checked)} /></label>
    <label className="px-pref-row">启动品牌动画<input type="checkbox" checked={splashEnabled} onChange={e => setSplashEnabled(e.target.checked)} /></label>
    <DemoPreferences />
  </section>;
}

function Classroom() {
  const scene = useWorkbenchStore(s => s.scene);
  const setScene = useWorkbenchStore(s => s.setScene);
  const framing = useWorkbenchStore(s => s.immersiveFraming);
  const setFraming = useWorkbenchStore(s => s.setImmersiveFraming);
  return <section className="px-prefs">
    <div className="px-prefs__pair">
      {([['clean_white', '澄明净白'], ['seminar_day', '研讨日光'], ['study_warm', '暮色书房']] as const).map(([id, label]) =>
        <button key={id} type="button" className="px-prefs__sample" aria-pressed={scene === id} onClick={() => setScene(id)}>
          {id === 'clean_white' ? <i/> : <img src={'./assets/scenes/' + id + '.webp'} alt="" />}
          <span>{label}{scene === id && <Check size={15}/>}</span>
        </button>)}
    </div>
    <div className="px-pref-row">小Z 的课堂视角
      <div className="px-pref-options">
        <button type="button" aria-pressed={framing === 'half'} onClick={() => setFraming('half')}>半身</button>
        <button type="button" aria-pressed={framing === 'full'} onClick={() => setFraming('full')}>全身</button>
      </div>
    </div>
    <p>窄窗口下，小Z 会自动切换为头像，给板书和阅读留出空间。</p>
  </section>;
}

function LearningData() {
  const host = useWorkbenchStore(s => s.host);
  const policy = useWorkbenchStore(s => s.backgroundExitPolicy);
  const setPolicy = useWorkbenchStore(s => s.setBackgroundExitPolicy);
  const researchError = useWorkbenchStore(s => s.researchError);
  const [confirm, setConfirm] = useState(false);
  return <section className="px-prefs">
    {host.setExitPolicy && <>
      <label className="px-pref-row">研究任务运行时关闭窗口
        <select className="px-select" value={policy} onChange={e => void setPolicy(e.target.value as typeof policy)}>
          <option value="ask">每次询问</option>
          <option value="pause_on_exit">暂停并保存进度</option>
          <option value="continue">继续后台运行</option>
        </select>
      </label>
      {researchError && <div role="alert">{researchError}</div>}
    </>}
    {host.resetLearningData && <>
      <h3>清空学习记录</h3>
      <p>所有空间的对话、资料副本、笔记和学习进度都会移入本机备份。模型、语音配置与外部原件将保留。</p>
      <button className="px-btn px-btn--danger" type="button" onClick={() => setConfirm(true)}>清空学习记录</button>
      {confirm && <ResetLearningDialog reset={host.resetLearningData} close={() => setConfirm(false)} />}
    </>}
  </section>;
}

function About({ close }: { close(): void }) {
  const replay = useWorkbenchStore(s => s.replaySplash);
  return <section className="px-about">
    <img src="./brand/B-horizontal.svg" alt="Parallax · 视差" width={185} />
    <p>私人知识与思考工作室 · Clair</p>
    <blockquote>{BRAND_MOTTO}</blockquote>
    <button className="px-btn" type="button" onClick={() => { close(); replay('full'); }}>重温开场动画</button>
  </section>;
}
