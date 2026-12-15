import { useState } from 'react';
import { Shield } from 'lucide-react';
import { useDemoController, useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import type { DemoFaultMode } from '../host/demoHost.ts';

export function DemoPreferences() {
  const demo = useDemoController();
  const isDemoMode = useWorkbenchStore(s => s.isDemoMode);
  const [faultMode, setFaultMode] = useState<DemoFaultMode>(() => demo?.getFaultMode() ?? 'none');
  const [pickMode, setPickMode] = useState<'demo-paper' | 'queue-notes' | 'broken-paper' | 'cancel'>(
    () => demo?.getPickMode() ?? 'demo-paper',
  );

  return (
    <>
      {isDemoMode && demo && (
        <>
          <div className="px-popover__title" style={{ marginTop: 4 }}>
            <Shield size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            演示场景模拟
          </div>
          <select
            aria-label="演示异常状态"
            className="px-select"
            value={faultMode}
            onChange={(e) => {
              const next = e.target.value as DemoFaultMode;
              setFaultMode(next);
              demo.setFaultMode(next);
            }}
          >
            <option value="none">正常流程</option>
            <option value="approval">下次提问触发授权审批</option>
            <option value="tool_failure">下次提问模拟工具执行失败</option>
            <option value="source_unavailable">模拟资料不可用</option>
            <option value="deny_elevation">模拟拒绝提权为完全访问</option>
          </select>

          <select
            aria-label="演示资料选择"
            className="px-select"
            value={pickMode}
            onChange={(e) => {
              const next = e.target.value as typeof pickMode;
              setPickMode(next);
              demo.setPickMode(next);
            }}
          >
            <option value="demo-paper">打开示例论文（5页）</option>
            <option value="queue-notes">打开排队论短记（2页）</option>
            <option value="broken-paper">打开损坏不可读资料</option>
            <option value="cancel">取消选择资料</option>
          </select>
        </>
      )}
    </>
  );
}
