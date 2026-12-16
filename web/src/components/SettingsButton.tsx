import { Settings } from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';

export function SettingsButton({ expanded = false }: { expanded?: boolean }) {
  const setPage = useWorkbenchStore(s => s.setSettingsPage);
  const model = useWorkbenchStore(s => s.modelInfo?.displayName);
  const demo = useWorkbenchStore(s => s.isDemoMode);
  const running = useWorkbenchStore(s => s.agentWorkspace?.jobs.filter(job => job.status === 'running').length);
  return (
    <button type="button" aria-label="设置" title={running ? '设置 · 工作区有任务进行中' : '设置'} aria-haspopup="dialog"
      className={expanded ? 'px-settings-entry' : 'px-icon-btn px-settings-compact'}
      onClick={() => setPage('general')}>
      <Settings size={17} />
      {!!running && <i className="px-job-dot" aria-hidden="true" />}
      {expanded && <>
        <span>设置</span>
        <small>{running ? running + ' 项任务进行中' : demo ? '示范模型' : model || '配置模型'}</small>
      </>}
    </button>
  );
}
