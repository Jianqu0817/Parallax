import { useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BookOpen, FlaskConical, FolderOpen, GraduationCap,
  Layers, MessageCircle, MessagesSquare, Presentation, type LucideIcon,
} from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { modeLabels } from '../state/workbenchView.ts';
import { updateStoredPreferences } from '../state/preferences.ts';
import './firstLaunch.css';

const steps = ['一起思考', '显示形态', '整理对话'];

function Row({ icon: Icon, label, children }: {
  icon: LucideIcon; label: string; children: string;
}) {
  return <div className="px-welcome__row">
    <dt><Icon aria-hidden="true" size={18} />{label}</dt>
    <dd>{children}</dd>
  </div>;
}

function FirstQuestion() {
  return <>
    <h2>先说说你的判断</h2>
    <p>在视差，你可以安静自学，也可以随时请小Z讲解。想自己推导时，告诉它在哪里停下。</p>
    <div className="px-welcome__exchange">
      <p><b>你</b><span>甲只要 8 毫秒，乙要 12 毫秒。我觉得甲更快。先别给答案，只问我一个问题。</span></p>
      <p><b>小Z</b><span>两份报告从同一个时刻开始计时吗？</span></p>
    </div>
    <p>你和小Z可以不同意。把分歧放进「辨析」，对照原文和证据，是否改判由你决定。</p>
  </>;
}

function Scenes() {
  return <>
    <h2>同一段对话，换个方式继续</h2>
    <p>在顶部切换显示形态，当前对话和草稿都会保留。</p>
    <dl>
      <Row icon={BookOpen} label={modeLabels.focus}>边读边问。打开论文，选中一句话请小Z解释，或把两篇文章并排对照。</Row>
      <Row icon={Presentation} label={modeLabels.immersive}>听一堂课。跟着小Z逐段看讲解，点空白处翻到下一段，用「全局浏览」回看。</Row>
      <Row icon={FlaskConical} label={modeLabels.research}>给材料留出空间。收起小Z的形象，专注看图表、整理笔记和追踪研究问题。</Row>
    </dl>
  </>;
}

function Conversations({ canConfigure }: { canConfigure: boolean }) {
  return <>
    <h2>这段对话，放在哪里？</h2>
    <p>先在「自由对话」里聊。想整理时，点左侧「思考空间」旁的「新建」创建空间，再把对话拖进去。</p>
    <dl>
      <Row icon={MessageCircle} label="自由对话">临时一问，比如「什么是尾延迟？」</Row>
      <Row icon={Layers} label="领域">长期关注的方向，比如「流式推理」。</Row>
      <Row icon={GraduationCap} label="课程">按进度学一门课，比如「排队论入门」。</Row>
      <Row icon={FolderOpen} label="研究项目">围绕具体目标，比如「复核两篇论文的延迟数据」。</Row>
    </dl>
    <p className="px-welcome__tip">静读可以直接开始。{canConfigure && '想和小Z对话，先点下方的「配置模型」。'}</p>
  </>;
}

export function FirstLaunchGuide({ onDismiss }: { onDismiss(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  const setSettingsPage = useWorkbenchStore(s => s.setSettingsPage);
  const canConfigure = useWorkbenchStore(s => !!s.host.saveModelSettings);
  const last = step === steps.length - 1;

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    // Opening the guide counts, even when the splash was disabled or the user quits mid-guide.
    updateStoredPreferences({ hasSeenFirstLaunch: true });
    return () => el.close();
  }, []);

  useLayoutEffect(() => {
    content.current!.scrollTop = 0;
    content.current!.focus({ preventScroll: true });
  }, [step]);

  return (
    <dialog className="px-welcome" aria-label="初次使用视差" ref={dialog}
      onCancel={event => { event.preventDefault(); onDismiss(); }}
      onKeyDown={event => event.stopPropagation()}>
      <header>
        <img src="./brand/B-horizontal.svg" alt="Parallax · 视差" width={132} />
        <button type="button" onClick={onDismiss} className="px-welcome__skip">跳过引导</button>
      </header>
      <ol className="px-welcome__progress" aria-label="引导进度">
        {steps.map((label, i) => <li key={label} aria-current={i === step ? 'step' : undefined}>
          <span>0{i + 1}</span> {label}
        </li>)}
      </ol>
      <section ref={content} tabIndex={-1} aria-label={steps[step]} aria-live="polite">
        {step === 0 ? <FirstQuestion /> : step === 1 ? <Scenes /> : <Conversations canConfigure={canConfigure} />}
      </section>
      <footer>
        {step > 0 && <button type="button" className="px-btn" onClick={() => setStep(step - 1)}>
          <ArrowLeft size={15} />上一步
        </button>}
        <div className="px-welcome__actions">
          {last && canConfigure && <button type="button" className="px-btn"
            onClick={() => { onDismiss(); setSettingsPage('model'); }}>配置模型</button>}
          {last ? <button type="button" className="px-btn px-btn--primary" onClick={onDismiss}>
            <MessagesSquare size={16} />开始使用
          </button> : <button type="button" className="px-btn px-btn--primary" onClick={() => setStep(step + 1)}>
            下一步<ArrowRight size={15} />
          </button>}
        </div>
      </footer>
    </dialog>
  );
}
