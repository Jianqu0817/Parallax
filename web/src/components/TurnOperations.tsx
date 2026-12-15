import { useState } from 'react';
import { ChevronRight, ExternalLink, ShieldAlert } from 'lucide-react';
import type { ToolActivity } from '../../../contracts/v0.ts';
import type { ApprovalRecord, TurnRecord } from '../host/eventReducer.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { BrandSpinner } from './BrandSpinner.tsx';
import './turnOperations.css';

const labels = {
  running: '进行中', waiting: '待确认', done: '已完成', failed: '失败', declined: '已拒绝', interrupted: '未收到结果',
};

function ActivityLine({ activity, turnId, progress }: {
  activity: ToolActivity;
  turnId: string;
  progress: 'running' | 'waiting' | 'interrupted';
}) {
  const host = useWorkbenchStore((s) => s.host);
  const [error, setError] = useState('');
  const state = activity.state === 'running' ? progress : activity.state;
  const links = activity.links ?? [];
  const summary = (
    <>
      <span className="px-op__state">{labels[state]}</span>
      <span className="px-op__label" title={activity.label}>{activity.label}</span>
      {links.length > 0 && <span>{links.length} 个来源</span>}
    </>
  );
  async function open(url: string) {
    setError('');
    try {
      if (!host.openReference) throw new Error('当前版本不支持打开外部来源。');
      await host.openReference(turnId, url);
    } catch (err) {
      setError(err instanceof Error ? err.message : '未能打开该来源。');
    }
  }
  if (!activity.detail && !links.length) {
    return <div className="px-op__line" data-state={state}>{summary}</div>;
  }
  return (
    <details className="px-op" data-state={state}>
      <summary className="px-op__line">
        {summary}
        <ChevronRight size={14} aria-hidden />
      </summary>
      {activity.detail && <div className="px-op__detail">{activity.detail}</div>}
      {error && <div className="px-op__error" role="alert">{error}</div>}
      {links.map(({ title, url }) => (
        <button
          type="button" className="px-op__link" key={url} title={url}
          onClick={() => void open(url)}
        >
          <span>{title}<small>{URL.parse(url)?.hostname ?? url}</small></span>
          <ExternalLink size={13} aria-hidden />
        </button>
      ))}
    </details>
  );
}

function Approval({ item, turnId, live }: { item: ApprovalRecord; turnId: string; live: boolean }) {
  const decide = useWorkbenchStore((s) => s.decideApproval);
  const target = <div className="px-op__detail">{item.target}</div>;
  if (!live || item.status === 'allowed' || item.status === 'denied') {
    const decision = item.status === 'allowed' ? '已允许本次操作'
      : item.status === 'denied' ? '已拒绝该操作' : '确认已关闭';
    return (
      <details className="px-op">
        <summary className="px-op__line">
          <span>{decision}</span>
          <span className="px-op__label" title={item.operation}>{item.operation}</span>
          <ChevronRight size={14} aria-hidden />
        </summary>
        {target}
        {item.error && <div className="px-op__error">{item.error}</div>}
      </details>
    );
  }
  return (
    <div className="px-approval-card" role="region" aria-label="授权确认">
      <strong><ShieldAlert size={14} aria-hidden /> 请确认：{item.operation}</strong>
      {target}
      {item.error && <div role="alert" className="px-op__error">未能提交决定：{item.error}</div>}
      <div className="px-approval-card__actions">
        {item.status === 'deciding' ? <BrandSpinner size={14} label="正在提交你的决定…" /> : (
          <>
            <button type="button" className="px-btn px-btn--primary"
              onClick={() => void decide(turnId, item.requestId, true)}>允许本次操作</button>
            <button type="button" className="px-btn px-btn--danger"
              onClick={() => void decide(turnId, item.requestId, false)}>拒绝</button>
          </>
        )}
      </div>
    </div>
  );
}

export function TurnOperations({ record, live }: { record: TurnRecord; live: boolean }) {
  if (!record.activities.length && !record.approvals.length) return null;
  const progress = !live ? 'interrupted' : record.status === 'awaiting_approval' ? 'waiting' : 'running';
  return (
    <div className="px-ops" aria-live="polite">
      {record.activities.map((activity) =>
        <ActivityLine key={activity.id} activity={activity} turnId={record.turn.turnId} progress={progress} />,
      )}
      {record.approvals.map((item) =>
        <Approval key={item.requestId} item={item} turnId={record.turn.turnId} live={live} />,
      )}
    </div>
  );
}
