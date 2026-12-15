import { useMemo, useState, type DragEvent, type ReactNode } from 'react';
import {
  Archive, ArchiveRestore, BookOpen, ChevronRight, Compass, Ellipsis, FileText,
  FlaskConical, FolderKanban, History, Layers, MessageSquare, NotebookPen, Pencil,
  Plus, Search, Trash2, X,
} from 'lucide-react';
import type { Scope, SourceInfo } from '../../../contracts/v0.ts';
import type { Space } from '../../../contracts/rc2.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import type { ConversationEntry } from '../state/workbenchStore.ts';
import { SidebarDialog, labels, parents, scopeKey, type DirectoryAction } from './SidebarDialog.tsx';
import './sidebar.css';

type DragItem = { conversation: ConversationEntry } | { space: Space; from?: string };
type Entry = { conversation: ConversationEntry; title: string; source?: SourceInfo; noteId?: string };
const free: Scope = { kind: 'free' };

function Folder({ label, children, expanded = false, icon }: {
  label: string; children: ReactNode; expanded?: boolean; icon?: ReactNode;
}) {
  const [open, setOpen] = useState(expanded);
  return (
    <div className="px-dir-group">
      <button className="px-dir-label" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={13} />{icon}{label}
      </button>
      {open && children}
    </div>
  );
}

export function SidebarDirectory({ children }: { children: ReactNode }) {
  const host = useWorkbenchStore(s => s.host);
  const active = useWorkbenchStore(s => s.scope);
  const id = useWorkbenchStore(s => s.conversationId);
  const spaces = useWorkbenchStore(s => s.spaces);
  const loaded = useWorkbenchStore(s => s.spacesLoaded);
  const custom = useWorkbenchStore(s => s.customSpaces);
  const conversations = useWorkbenchStore(s => s.conversations);
  const navigation = useWorkbenchStore(s => s.navigation);
  const busy = useWorkbenchStore(s => s.navigationBusy || s.openingConversation);
  const error = useWorkbenchStore(s => s.spacesError);
  const openError = useWorkbenchStore(s => s.openError);
  const boundSources = useWorkbenchStore(s => s.boundSources);
  const libraryDocs = useWorkbenchStore(s => s.libraryDocs);
  const localNotes = useWorkbenchStore(s => s.localNotes);
  const openSpace = useWorkbenchStore(s => s.openSpace);
  const openConversation = useWorkbenchStore(s => s.openConversation);
  const startNewConversation = useWorkbenchStore(s => s.startNewConversation);
  const refreshSpaces = useWorkbenchStore(s => s.refreshSpaces);
  const mutateSpace = useWorkbenchStore(s => s.mutateSpace);
  const mutateConversation = useWorkbenchStore(s => s.mutateConversation);

  const [action, setAction] = useState<DirectoryAction>();
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const [drag, setDrag] = useState<DragItem>();
  const [dropKey, setDropKey] = useState('');
  const canEdit = !!host.changeConversation;
  const search = query.trim().toLocaleLowerCase();
  const matches = (text: string) => text.toLocaleLowerCase().includes(search);

  const visibleSpaces = useMemo(() => {
    if (host.listSpaces && loaded) return spaces.filter(s => !s.deleted && !s.archived);
    // v0 hosts only have the scopes of known conversations and locally created spaces.
    const known = new Map<string, Space>();
    for (const scope of [active, ...custom, ...conversations.map(c => c.scope)]) {
      if (scope.kind !== 'free') known.set(scopeKey(scope), { ...scope, name: scope.id, archived: false });
    }
    return Array.from(known.values());
  }, [host, loaded, spaces, active, custom, conversations]);

  const index = useMemo(() => {
    const names = new Map(visibleSpaces.map(s => [scopeKey(s), s.name]));
    names.set('free', labels.free);
    const byId = new Map(navigation.map(item => [item.conversationId, item]));
    const chats: ConversationEntry[] = [];
    const documents = new Map<string, Entry>();
    const notes: Entry[] = [];
    for (const conversation of conversations) {
      const key = scopeKey(conversation.scope);
      if (!names.has(key)) continue;
      chats.push(conversation);
      const item = byId.get(conversation.conversationId);
      const current = conversation.conversationId === id;
      const docs = current
        ? [...boundSources, ...libraryDocs.filter(doc => doc.current && doc.stage !== 'failed')]
        : item?.documents ?? [];
      for (const source of docs) {
        const docKey = `${key}:${source.resourceId}@${source.revision}`;
        if (current || !documents.has(docKey)) {
          documents.set(docKey, { conversation, source, title: source.title });
        }
      }
      for (const note of current ? localNotes : item?.notes ?? []) {
        notes.push({ conversation, title: note.text, noteId: note.id });
      }
    }
    return { names, chats, documents: [...documents.values()], notes };
  }, [visibleSpaces, conversations, navigation, id, boundSources, libraryDocs, localNotes]);

  const domains = visibleSpaces.filter(s => s.kind === 'domain');
  const domainIds = new Set(domains.map(s => s.id));
  const archived = spaces.filter(s => s.archived && !s.deleted);
  const deleted = spaces.filter(s => s.deleted);
  const deletedChats = navigation.filter(c => c.deleted);
  const trashCount = deleted.length + deletedChats.length;

  function dragProps(item: DragItem) {
    if (!canEdit || busy) return {};
    return {
      draggable: true,
      onDragStart: (event: DragEvent) => {
        event.dataTransfer.effectAllowed = 'copyMove';
        event.dataTransfer.setData('application/x-parallax-entry', 'directory');
        setDrag(item);
      },
      onDragEnd: () => { setDrag(undefined); setDropKey(''); },
    };
  }

  function dropProps(scope: Scope, path: string) {
    if (!drag) return {};
    if ('space' in drag && (scope.kind !== 'domain' || parents(drag.space).includes(scope.id))) return {};
    if ('conversation' in drag && scopeKey(drag.conversation.scope) === scopeKey(scope)) return {};
    return {
      'data-drop': dropKey === path || undefined,
      onDragOver(event: DragEvent) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'space' in drag && event.ctrlKey ? 'copy' : 'move';
        setDropKey(path);
      },
      onDragLeave() { setDropKey(''); },
      onDrop(event: DragEvent) {
        event.preventDefault();
        if ('conversation' in drag) {
          setAction({ type: 'conversation', conversation: drag.conversation, target: scope });
        } else if (scope.kind === 'domain') {
          const keep = parents(drag.space).filter(parent => event.ctrlKey || parent !== drag.from);
          setAction({ type: 'manage', space: drag.space, domains: [...keep, scope.id] });
        }
        setDrag(undefined);
        setDropKey('');
      },
    };
  }

  function chatRow(conversation: ConversationEntry, recent = false) {
    const { conversationId, title, preview, scope, updatedAt } = conversation;
    const name = index.names.get(scopeKey(scope));
    return (
      <div key={conversationId} className="px-dir-row" {...dragProps({ conversation })}>
        <button className={recent ? 'px-conv-item' : 'px-dir-link'} title={`${name} · ${title}\n${preview}`}
          aria-current={conversationId === id ? 'true' : undefined}
          onClick={() => void openConversation(scope, conversationId, title)}>
          {recent ? <>
            <span className="px-conv-item__title">{title}</span>
            <span className="px-conv-item__sub">
              <span className="px-conv-item__preview">{search || title === preview.slice(0, 24) || !preview ? name : preview}</span>
              <span>{updatedAt}</span>
            </span>
          </> : <><MessageSquare size={13} /><span>{title}</span></>}
        </button>
        {canEdit &&
          <button className="px-dir-action" aria-label={`整理对话 ${title}`} title="移动或删除对话"
            onClick={() => setAction({ type: 'conversation', conversation })}><Ellipsis size={15} /></button>}
      </div>
    );
  }

  function documentRow({ conversation, title, source, noteId }: Entry) {
    const { conversationId, scope } = conversation;
    const name = index.names.get(scopeKey(scope));
    return (
      <button key={`${conversationId}:${noteId ?? source?.resourceId}:${source?.revision}`}
        className="px-dir-link" title={`${name} · ${conversation.title}\n${title}`}
        onClick={() => void openSpace(scope, source ? 'reader' : 'notes', conversationId, source, noteId)}>
        {source ? <FileText size={13} /> : <NotebookPen size={13} />}
        <span>{title}{search && <small className="px-dir-source">{name}</small>}</span>
      </button>
    );
  }

  function contents(scope: Scope, name: string) {
    const key = scopeKey(scope);
    const here = (chat: ConversationEntry) => scopeKey(chat.scope) === key;
    const chats = index.chats.filter(here);
    const docs = index.documents.filter(entry => here(entry.conversation));
    const notes = index.notes.filter(entry => here(entry.conversation));
    const domain = scope.kind === 'domain';
    return (
      <>
        <div className="px-dir-tabs" data-domain={domain || undefined}>
          {host.library && <button aria-label={`${name} · ${domain ? '共享资料库' : '资料库'}`}
            onClick={() => void openSpace(scope, 'library')}><Layers size={12} />{domain ? '共享库' : '资料库'}</button>}
          <button aria-label={`${name} · 笔记`} onClick={() => void openSpace(scope, 'notes')}>
            <NotebookPen size={12} />笔记
          </button>
          {domain && host.memory && <button aria-label={`${name} · 知识记忆`}
            onClick={() => void openSpace(scope, 'memory')}><History size={12} />记忆</button>}
          {domain && host.research && <button aria-label={`${name} · 问题`}
            onClick={() => void openSpace(scope, 'research')}><FlaskConical size={12} />问题</button>}
        </div>
        {domain && groups(scope.id)}
        {chats.length > 0 &&
          <Folder label={`对话 · ${chats.length}`} expanded={!domain}>
            {chats.map(chat => chatRow(chat))}
          </Folder>}
        {docs.length > 0 && <Folder label={`资料 · ${docs.length}`}>{docs.map(documentRow)}</Folder>}
        {notes.length > 0 && <Folder label={`笔记 · ${notes.length}`}>{notes.map(documentRow)}</Folder>}
      </>
    );
  }

  function branch(space?: Space, parent?: string): ReactNode {
    const scope: Scope = space ? { kind: space.kind, id: space.id } : free;
    const key = scopeKey(scope);
    const path = `${parent ?? ''}/${key}`;
    const current = scopeKey(active) === key;
    const hasCurrent = space?.kind === 'domain' && visibleSpaces.some(item =>
      scopeKey(item) === scopeKey(active) && parents(item).includes(space.id));
    const expanded = !search && (folds[path] ?? (hasCurrent || (current && !!space)));
    const name = space?.name ?? labels.free;
    const Icon = { free: MessageSquare, domain: Compass, project: FolderKanban, course: BookOpen }[scope.kind];
    const movable = space && space.kind !== 'domain';
    const toggle = () => setFolds(old => ({ ...old, [path]: !expanded }));
    return (
      <div key={path}>
        <div className="px-dir-row px-dir-space" data-active={current || undefined}
          {...(movable ? dragProps({ space, from: parent }) : {})} {...dropProps(scope, path)}>
          {!search && <button className="px-dir-toggle" aria-label={`${expanded ? '收起' : '展开'} ${name}`}
            aria-expanded={!!expanded} onClick={toggle}><ChevronRight size={14} /></button>}
          <button className="px-dir-link" aria-current={current ? 'page' : undefined}
            title={movable && canEdit ? `${name} · 拖到领域移动，按住 Ctrl 添加关联` : name}
            onClick={() => {
              if (!search && !expanded) toggle();
              void openSpace(scope);
            }}>
            <Icon size={15} /><span>{name}</span>
            {search && space && <small>{labels[space.kind]}</small>}
          </button>
          <div className="px-dir-actions">
            <button className="px-dir-action" aria-label={space ? `在 ${name} 新建对话` : '新建自由对话'}
              title={`在「${name}」新建对话`} onClick={() => void startNewConversation(scope)}><Plus size={14} /></button>
            {space && host.changeSpace && <>
              <button className="px-dir-action px-dir-rename" aria-label={`重命名 ${name}`} title="重命名"
                onClick={() => setAction({ type: 'rename', space })}><Pencil size={12} /></button>
              <button className="px-dir-action" aria-label={`整理 ${name}`} title={canEdit ? '整理、归档或删除' : '归档'}
                onClick={() => setAction({ type: 'manage', space })}><Ellipsis size={15} /></button>
            </>}
          </div>
        </div>
        {expanded && <div className="px-dir-branch">{contents(scope, name)}</div>}
      </div>
    );
  }

  function groups(parent?: string) {
    return (['course', 'project'] as const).map(kind => {
      const members = visibleSpaces.filter(space => space.kind === kind && (
        parent ? parents(space).includes(parent) : !parents(space).some(key => domainIds.has(key))
      ));
      if (!members.length) return null;
      return (
        <Folder key={kind} label={`${parent ? '' : '独立'}${labels[kind]} · ${members.length}`} expanded>
          {members.map(space => branch(space, parent))}
        </Folder>
      );
    });
  }

  function restoreRow(item: Space) {
    return (
      <div className="px-dir-row px-dir-restore" key={item.id}>
        <span title={item.name}>{labels[item.kind]} · {item.name}</span>
        <button className="px-dir-action" aria-label={`恢复 ${item.name}`} title="恢复" disabled={busy}
          onClick={() => void mutateSpace({ type: item.deleted ? 'recover' : 'restore', id: item.id })}>
          <ArchiveRestore size={14} />
        </button>
      </div>
    );
  }

  function results() {
    const foundSpaces = visibleSpaces.filter(item => matches(item.name));
    const chats = index.chats.filter(c => matches(c.title) || matches(c.preview));
    const docs = index.documents.filter(item => matches(item.title));
    const notes = index.notes.filter(item => matches(item.title));
    const count = foundSpaces.length + chats.length + docs.length + notes.length;
    return (
      <div className="px-nav-section">
        <div className="px-nav-label" role="status">{count ? `搜索结果 · ${count}` : '没有匹配的内容'}</div>
        {foundSpaces.map(space => branch(space))}
        {chats.map(chat => chatRow(chat, true))}
        {docs.map(documentRow)}
        {notes.map(documentRow)}
      </div>
    );
  }

  return <>
    <div className="px-dir-search">
      <Search size={14} />
      <input type="text" aria-label="搜索全部目录" placeholder="搜索空间、对话、资料、笔记"
        value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) setQuery(''); }} />
      {query && <button className="px-dir-action" aria-label="清除搜索" onClick={() => setQuery('')}><X size={14} /></button>}
    </div>
    <div className="px-sidebar__scroll" key={search ? 'search' : 'tree'}>
      {openError && <div className="px-notice px-notice--error" role="alert">{openError}</div>}
      {error && <div className="px-notice px-notice--error" role="alert">{error}
        <button className="px-btn" onClick={() => void refreshSpaces()}>重试</button>
      </div>}
      {search ? results() : <>
        <div className="px-nav-section">
          <div className="px-nav-label-row">
            <span className="px-nav-label">思考空间</span>
            <button className="px-nav-add-btn" title="新建领域、项目或课程空间"
              onClick={() => setAction({ type: 'create', parent: active.kind === 'domain' ? active.id : undefined })}>
              <Plus size={13} />新建
            </button>
          </div>
          {branch()}
          {!!domains.length && <Folder label={`领域 · ${domains.length}`} expanded>
            {domains.map(space => branch(space))}
          </Folder>}
          {groups()}
          {!!archived.length && <Folder label={`已归档空间（${archived.length}）`} icon={<Archive size={13} />}>
            {archived.map(restoreRow)}
          </Folder>}
          {(canEdit || !!trashCount) && <Folder label={`回收站 · ${trashCount}`} icon={<Trash2 size={13} />}>
            {deleted.map(restoreRow)}
            {deletedChats.map(c => (
              <div className="px-dir-row px-dir-restore" key={c.conversationId}>
                <span title={c.preview}>对话 · {c.preview || '新对话'}</span>
                <button className="px-dir-action" aria-label={`恢复对话 ${c.preview || '新对话'}`} title="恢复" disabled={busy}
                  onClick={() => void mutateConversation({ type: 'recover', conversationId: c.conversationId })}>
                  <ArchiveRestore size={14} />
                </button>
              </div>
            ))}
            {!trashCount && <span className="px-dir-empty">回收站为空</span>}
          </Folder>}
        </div>
        <Folder label="最近对话" expanded>
          {index.chats.length ? <div className="px-dir-recent">{index.chats.map(chat => chatRow(chat, true))}</div>
            : <span className="px-dir-empty">暂无历史记录</span>}
        </Folder>
        {children}
      </>}
    </div>
    {action && <SidebarDialog action={action} spaces={visibleSpaces} close={() => setAction(undefined)} />}
  </>;
}
