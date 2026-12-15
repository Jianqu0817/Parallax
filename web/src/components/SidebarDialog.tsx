import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Archive, Trash2, X } from 'lucide-react';
import type { Scope } from '../../../contracts/v0.ts';
import type { Space } from '../../../contracts/rc2.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import type { ConversationEntry } from '../state/workbenchStore.ts';

export type DirectoryAction =
  | { type: 'create'; parent?: string }
  | { type: 'rename' | 'manage'; space: Space; domains?: string[] }
  | { type: 'conversation'; conversation: ConversationEntry; target?: Scope };

export const labels = { project: '研究项目', course: '课程', domain: '领域', free: '自由对话' };

export function scopeKey(scope: Scope) {
  return scope.kind === 'free' ? 'free' : `${scope.kind}:${scope.id}`;
}

export function parents(space: Space) {
  return space.domainIds ?? (space.parentId ? [space.parentId] : []);
}

export function SidebarDialog({ action, spaces, close }: {
  action: DirectoryAction;
  spaces: Space[];
  close: () => void;
}) {
  const host = useWorkbenchStore(s => s.host);
  const mutateSpace = useWorkbenchStore(s => s.mutateSpace);
  const mutateConversation = useWorkbenchStore(s => s.mutateConversation);
  const openConversation = useWorkbenchStore(s => s.openConversation);
  const addCustomSpace = useWorkbenchStore(s => s.addCustomSpace);
  const error = useWorkbenchStore(s => s.spacesError);
  const dialog = useRef<HTMLDialogElement>(null);
  const space = 'space' in action ? action.space : undefined;
  const conversation = action.type === 'conversation' ? action.conversation : undefined;
  const [kind, setKind] = useState<Space['kind']>(space?.kind ?? 'project');
  const [name, setName] = useState(space?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [domains, setDomains] = useState(() => {
    if (action.type === 'create' && action.parent) return [action.parent];
    return 'space' in action ? action.domains ?? parents(action.space) : [];
  });
  const [target, setTarget] = useState(() =>
    action.type === 'conversation' ? scopeKey(action.target ?? action.conversation.scope) : '');
  const availableDomains = spaces.filter(item => item.kind === 'domain');
  const objectName = conversation?.title ?? space?.name;
  const objectKind = conversation ? '对话' : labels[kind];
  const title = deleting ? `删除${objectKind}？` : {
    create: '新建空间', rename: '修改名称', manage: `整理${objectKind}`, conversation: '整理对话',
  }[action.type];

  useEffect(() => { dialog.current?.showModal(); }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (conversation) {
        const conversationId = conversation.conversationId;
        const dest = spaces.find(item => scopeKey(item) === target);
        const scope: Scope = dest ? { kind: dest.kind, id: dest.id } : { kind: 'free' };
        if (!deleting && target !== 'free' && !dest) return;
        const ok = await mutateConversation(deleting
          ? { type: 'trash', conversationId }
          : { type: 'move', conversationId, scope });
        if (ok) close();
      } else if (space) {
        const id = space.id;
        const ok = await mutateSpace(deleting ? { type: 'trash', id }
          : action.type === 'rename' ? { type: 'rename', id, name: name.trim() }
          : { type: 'domains', id, domainIds: domains });
        if (ok) close();
      } else {
        if (host.changeSpace) {
          const created = await mutateSpace({
            type: 'create', kind, name: name.trim(),
            ...(kind !== 'domain' && domains.length ? { domainIds: domains } : {}),
          });
          if (!created) return;
          await openConversation({ kind, id: created.id }, undefined, created.name);
        } else {
          await addCustomSpace({ kind, id: name.trim() });
        }
        close();
      }
    } finally {
      setBusy(false);
    }
  }

  const canLink = !!host.changeConversation && kind !== 'domain' && availableDomains.length > 0;
  const showSave = deleting || action.type !== 'manage' || canLink;
  return createPortal(
    <dialog ref={dialog} className="px-modal px-dir-dialog" aria-label={title}
      onCancel={event => { if (busy) event.preventDefault(); }}
      onClose={close} onKeyDown={event => event.stopPropagation()}>
      <header>
        <strong>{title}</strong>
        <button className="px-icon-btn" disabled={busy} aria-label="关闭" onClick={close}><X size={16} /></button>
      </header>
      <form onSubmit={submit}>
        {objectName && <div className="px-dir-object">{objectName}</div>}
        {deleting ? (
          <p>移入回收站后可恢复。{conversation ? '所属空间和其他对话不受影响。' :
            '空间内的对话会随空间一起移除和恢复。'}{!conversation && kind === 'domain' && '关联的课程和研究项目会保留。'}</p>
        ) : conversation ? (
          <>
            <label>移至
              <select className="px-select" aria-label="移至" value={target} onChange={e => setTarget(e.target.value)}>
                <option value="free">自由对话</option>
                {spaces.map(item => <option key={scopeKey(item)} value={scopeKey(item)}>
                  {labels[item.kind]} · {item.name}
                </option>)}
              </select>
            </label>
            <p>对话自己的资料会保留，原空间的共享资料不会跟随。</p>
          </>
        ) : (
          <>
            {action.type === 'create' && <label>空间类型
              <select className="px-select" aria-label="空间类型" value={kind}
                onChange={e => setKind(e.target.value as Space['kind'])}>
                <option value="domain">领域</option>
                <option value="course">课程</option>
                <option value="project">研究项目</option>
              </select>
            </label>}
            {action.type !== 'manage' && <input className="px-custom-instr" autoFocus required
              aria-label={space ? '重命名空间' : '空间名称'} placeholder="输入空间名称…"
              value={name} onChange={e => setName(e.target.value)} />}
            {canLink && action.type !== 'rename' && (
              <fieldset>
                <legend>关联领域 · 可多选，不选则独立</legend>
                {availableDomains.map(item => <label key={item.id}>
                  <input type="checkbox" checked={domains.includes(item.id)}
                    onChange={event => setDomains(event.target.checked
                      ? [...domains, item.id] : domains.filter(id => id !== item.id))} />
                  {item.name}
                </label>)}
              </fieldset>
            )}
          </>
        )}
        {!deleting && (action.type === 'manage' || conversation) && (
          <div className="px-dir-ops">
            {space && <button type="button" className="px-btn" disabled={busy}
              aria-label={`归档 ${space.name}`} onClick={async () => {
                setBusy(true);
                if (await mutateSpace({ type: 'archive', id: space.id })) close();
                setBusy(false);
              }}><Archive size={14} />归档</button>}
            {host.changeConversation && <button type="button" className="px-btn px-dir-danger"
              disabled={busy} onClick={() => setDeleting(true)}><Trash2 size={14} />删除{objectKind}</button>}
          </div>
        )}
        {error && <span role="alert">{error}</span>}
        <footer>
          <button type="button" className="px-btn" disabled={busy} onClick={close}>取消</button>
          {showSave && <button type="submit" className={`px-btn ${deleting ? 'px-dir-delete' : 'px-btn--primary'}`}
            disabled={busy || (!deleting && (conversation ? target === scopeKey(conversation.scope) : !name.trim()))}>
            {deleting ? '移入回收站' : {
              create: '创建并进入', rename: '保存名称', manage: '保存关联', conversation: '确认移动',
            }[action.type]}
          </button>}
        </footer>
      </form>
    </dialog>, document.body,
  );
}
