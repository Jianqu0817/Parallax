import { Settings } from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';

export function SettingsButton({ expanded = false }: { expanded?: boolean }) {
  const setPage = useWorkbenchStore(s => s.setSettingsPage);
  const model = useWorkbenchStore(s => s.modelInfo?.displayName);
  const demo = useWorkbenchStore(s => s.isDemoMode);
  return (
    <button type="button" aria-label="设置" title="设置" aria-haspopup="dialog"
      className={expanded ? 'px-settings-entry' : 'px-icon-btn px-settings-compact'}
      onClick={() => setPage('general')}>
      <Settings size={17} />
      {expanded && <>
        <span>设置</span>
        <small>{demo ? '示范模型' : model || '配置模型'}</small>
      </>}
    </button>
  );
}
