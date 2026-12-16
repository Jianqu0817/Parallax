import { useEffect, useState } from 'react';
import { FolderOpen, Pause, Play, RefreshCw, Undo2 } from 'lucide-react';
import type { AgentChange, AgentJob, FileRevision, LibraryGrant } from '../../../contracts/agent.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { BrandSpinner } from './BrandSpinner.tsx';

const status = { running: '进行中', paused: '已暂停', failed: '失败', completed: '已完成' };
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' });

export function WorkspaceSettings() {
  const scope = useWorkbenchStore(s => s.scope);
  const spaces = useWorkbenchStore(s => s.spaces);
  const workspace = useWorkbenchStore(s => s.agentWorkspace);
  const busy = useWorkbenchStore(s => s.agentBusy);
  const readOnly = useWorkbenchStore(s => s.access === 'read');
  const requestAccess = useWorkbenchStore(s => s.requestAccess);
  const notice = useWorkbenchStore(s => s.accessNotice);
  const responding = useWorkbenchStore(s => !!s.activeTurnId);
  const error = useWorkbenchStore(s => s.agentError);
  const update = useWorkbenchStore(s => s.updateAgentWorkspace);
  const ready = useWorkbenchStore(s => s.workspaceHydratedId === s.conversationId && !s.openingConversation);
  const [grant, setGrant] = useState<LibraryGrant>('conversation');
  const [tab, setTab] = useState<'rules' | 'tasks' | 'history'>(() =>
    workspace?.jobs.some(job => job.status === 'running') ? 'tasks' : 'rules');
  const owner = scope.kind === 'free' ? '当前对话'
    : spaces.find(space => space.kind === scope.kind && space.id === scope.id)?.name ?? scope.id;
  const shared = scope.kind === 'project' || scope.kind === 'domain' ? scope.kind : null;

  useEffect(() => {
    if (ready) void update();
  }, [ready, update]);

  function change(action: AgentChange) {
    if (action.type === 'sync') setTab('tasks');
    if (action.type === 'unbind') setGrant('conversation');
    void update(action);
  }
  return <section className="px-agent px-prefs" aria-label="工作区设置">
    <div className="px-agent-row">
      <strong>{scope.kind === 'free' ? '当前对话' : ({ course: '课程', project: '项目', domain: '领域' })[scope.kind] + ' · ' + owner}</strong>
      <button type="button" className="px-icon-btn" title="刷新工作区" aria-label="刷新工作区"
        disabled={busy || !ready} onClick={() => void update()}><RefreshCw size={15}/></button>
    </div>
    {error && <p role="alert">{error}</p>}
    {workspace?.issue && <p role="alert">{workspace.issue}</p>}
    {busy && <BrandSpinner size={14} label="等待工作区回执…" />}
    {!workspace && !error && <BrandSpinner size={14} label="读取工作区…" />}
    {workspace && <fieldset disabled={busy || !ready}>
      {readOnly && <>
        <div className="px-agent-row">
          <span>当前仅阅读，不能绑定目录或启动任务。</span>
          <button type="button" className="px-btn" onClick={() => void requestAccess('autonomous')}>切换为自主权限</button>
        </div>
        {notice && <p role="alert">{notice}</p>}
      </>}
      <div className="px-agent-folder">
        <div className="px-agent-row">
          <FolderOpen size={18} />
          <strong>{workspace.root || '尚未绑定目录'}</strong>
          {workspace.root
            ? <button type="button" className="px-btn" onClick={() => change({ type: 'unbind' })}>解除绑定</button>
            : <button type="button" className="px-btn px-btn--primary" disabled={readOnly}
                onClick={() => change({ type: 'bind' })}>绑定目录</button>}
        </div>
        <p>绑定后，小Z 可在{scope.kind === 'free' ? '当前对话' : '此空间内的对话'}中持续读取目录，相关内容可能发给所选模型。
          在自主或完全访问权限下可新建文件；覆盖、移动、删除和运行命令都需逐次确认。</p>
        {workspace.root && <>
          {(responding || workspace.jobs.some(job => job.kind === 'sync' && job.status === 'running')) &&
            <p>解绑或更改信任会中断此空间内正在生成的回答，并暂停目录同步。</p>}
          <div className="px-agent-row">
            <span>手动同步到资料库</span>
            {shared
              ? <select aria-label="同步授权范围" className="px-select" value={grant}
                  onChange={event => setGrant(event.target.value === shared ? shared : 'conversation')}>
                  <option value="conversation">仅当前对话</option>
                  <option value={shared}>{shared === 'domain' ? '共享给本领域' : '共享给本项目'}</option>
                </select>
              : <small>仅当前对话</small>}
            <button type="button" className="px-btn px-btn--primary"
              disabled={readOnly || workspace.jobs.some(job => job.kind === 'sync' && job.status === 'running')}
              onClick={() => change({ type: 'sync', grant })}>增量同步</button>
          </div>
          <label className="px-pref-row">自动同步新增与变更
            <input type="checkbox" checked={workspace.autoSync} disabled={readOnly && !workspace.autoSync}
              aria-describedby="auto-sync-description"
              onChange={event => change({ type: 'autoSync', enabled: event.target.checked })} />
          </label>
          <small id="auto-sync-description">应用运行时监听目录，只导入当前对话的资料库，不共享，也不主动发送给模型。解绑后停止自动同步，已导入的资料保留。</small>
        </>}
      </div>
      <div className="px-pref-options" role="group" aria-label="工作区详情">
        <button type="button" aria-pressed={tab === 'rules'} onClick={() => setTab('rules')}>指令与 Skills</button>
        <button type="button" aria-pressed={tab === 'tasks'} onClick={() => setTab('tasks')}>后台任务 · {workspace.jobs.length}</button>
        <button type="button" aria-pressed={tab === 'history'} onClick={() => setTab('history')}>操作历史 · {workspace.history.length}</button>
      </div>
      {tab === 'rules' && (workspace.root ? <>
        <label className="px-pref-row">信任此目录的指令与 Skills
          <input type="checkbox" checked={workspace.trusted} disabled={readOnly && !workspace.trusted}
            onChange={event => change({ type: 'trust', enabled: event.target.checked })}/>
        </label>
        <p>仅信任你了解的内容。开启后，目录中的指令和可用技能可以影响小Z 的回答与操作。</p>
        <div className="px-agent-row"><strong>PARALLAX.md</strong>
          <small>{workspace.hasInstructions ? '已载入' : '未载入'}</small></div>
        <div className="px-agent-row"><strong>.parallax/skills</strong>
          <small>{workspace.trusted ? workspace.skills.length + ' 项' : '未启用'}</small></div>
        {workspace.skills.map(skill => <div className="px-agent-skill" key={skill.name}>
          <strong>{skill.name}</strong><p>{skill.description}</p>
        </div>)}
      </> : <p>信任目录后，这里会列出 PARALLAX.md 的载入状态与 .parallax/skills 下的可用技能。</p>)}
      {tab === 'tasks' && <Jobs jobs={workspace.jobs} change={change} />}
      {tab === 'history' && <History history={workspace.history} change={change} />}
    </fieldset>}
  </section>;
}

function Jobs({ jobs, change }: { jobs: AgentJob[]; change(action: AgentChange): void }) {
  const readOnly = useWorkbenchStore(s => s.access === 'read');
  if (!jobs.length) return <p>当前对话还没有后台任务。</p>;
  return jobs.map(job => <article key={job.id} className="px-agent-entry">
    <div className="px-agent-row">
      <strong>{job.title}</strong>
      <span data-status={job.status}>{status[job.status]}</span>
      {job.status === 'running' && <button type="button" className="px-btn"
        onClick={() => change({ type: 'pause', id: job.id })}><Pause size={12}/>暂停</button>}
      {(job.status === 'paused' || job.status === 'failed') && <button type="button" className="px-btn"
        disabled={readOnly} onClick={() => change({ type: 'resume', id: job.id })}>
        <Play size={12}/>{job.status === 'paused' ? '恢复' : '重试'}</button>}
    </div>
    <p>{job.detail}</p>
    {job.kind === 'review' && (job.status === 'paused' || job.status === 'failed') &&
      <p>继续核查会将剩余页面发给当前主模型，可能产生费用。</p>}
    <small>{time.format(job.updatedAt)}</small>
    {job.result && <details><summary>查看结果</summary><p>{job.result}</p></details>}
  </article>);
}

function History({ history, change }: { history: FileRevision[]; change(action: AgentChange): void }) {
  const readOnly = useWorkbenchStore(s => s.access === 'read');
  const [confirm, setConfirm] = useState<string>();
  if (!history.length) return <p>还没有文件操作记录。</p>;
  return history.map(entry => <article key={entry.id} className="px-agent-entry">
    <div className="px-agent-row">
      <strong>{entry.label}</strong>
      <small>{time.format(entry.at)}</small>
      {entry.undone ? <span>已撤销</span> : confirm === entry.id ? <>
        <button type="button" className="px-btn" onClick={() => setConfirm(undefined)}>取消</button>
        <button type="button" className="px-btn px-btn--danger"
          onClick={() => { setConfirm(undefined); change({ type: 'undo', id: entry.id }); }}>确认撤销</button>
      </> : <button type="button" className="px-btn" disabled={readOnly}
        onClick={() => setConfirm(entry.id)}><Undo2 size={13}/>撤销</button>}
    </div>
    <p>{entry.path}</p>
  </article>);
}
