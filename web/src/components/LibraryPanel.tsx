import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronRight,
  Columns2,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  Layers,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Sparkles,
} from 'lucide-react';
import type { DocumentInfo, Evidence, Stage } from '../../../contracts/v02.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { MarkdownText } from './MarkdownText.tsx';
import './libraryHistory.css';

const STAGE_LABELS: Record<Stage, string> = {
  registered: '已登记',
  indexed: '可检索',
  initial: '初读',
  deep: '深析',
  verified: '证据核对',
  failed: '读取异常',
};

const KIND_LABELS: Record<Evidence['kind'], string> = {
  body: '正文',
  abstract: '摘要',
  table: '表格',
  figure: '图表',
  caption: '图注',
  other: '其他',
};

function groupDocuments(docs: DocumentInfo[]) {
  const groups = new Map<string, DocumentInfo[]>();
  const titleOwners = new Map<string, string>();
  const duplicateTitles = new Set<string>();
  for (const doc of docs) {
    const versions = groups.get(doc.resourceId);
    if (versions) versions.push(doc);
    else groups.set(doc.resourceId, [doc]);

    const owner = titleOwners.get(doc.title);
    if (owner !== undefined && owner !== doc.resourceId) duplicateTitles.add(doc.title);
    titleOwners.set(doc.title, doc.resourceId);
  }
  return { groups, duplicateTitles };
}

function LibraryGroup({ versions, title, isSelected, renderDocument }: {
  versions: DocumentInfo[];
  title: string;
  isSelected: (doc: DocumentInfo) => boolean;
  renderDocument: (doc: DocumentInfo, showRevoke: boolean) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const current = versions.filter((doc) => doc.current);
  const history = versions.filter((doc) => !doc.current);
  const selectedCount = history.filter(isSelected).length;
  return (
    <div className="px-lib-group" role="group" aria-label={title}>
      {current.map((doc, index) => renderDocument(doc, index === 0))}
      {history.length > 0 && (
        <>
          <button
            type="button"
            className="px-lib-history-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronRight size={14} aria-hidden="true" />
            {!current.length && <strong>{title}</strong>}
            <span>{current.length ? '历史版本' : '仅有历史版本'}（{history.length}）</span>
            {selectedCount > 0 && <span>已选 {selectedCount} 个参与比较</span>}
          </button>
          {expanded && (
            <div className="px-lib-history">
              {history.map((doc, index) => renderDocument(doc, !current.length && index === 0))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function LibraryPanel() {
  const host = useWorkbenchStore((s) => s.host);
  const setPage = useWorkbenchStore((s) => s.setSettingsPage);
  const scope = useWorkbenchStore((s) => s.scope);
  const libraryDocs = useWorkbenchStore((s) => s.libraryDocs);
  const { groups, duplicateTitles } = useMemo(() => groupDocuments(libraryDocs), [libraryDocs]);
  const libraryLoaded = useWorkbenchStore((s) => s.libraryLoaded);
  const libraryLoading = useWorkbenchStore((s) => s.libraryLoading);
  const libraryError = useWorkbenchStore((s) => s.libraryError);
  const searchQuery = useWorkbenchStore((s) => s.searchQuery);
  const searchLoading = useWorkbenchStore((s) => s.searchLoading);
  const searchError = useWorkbenchStore((s) => s.searchError);
  const searchResult = useWorkbenchStore((s) => s.searchResult);
  const selectedCompareSources = useWorkbenchStore((s) => s.selectedCompareSources);
  const activePaperCard = useWorkbenchStore((s) => s.activePaperCard);
  const cardLoading = useWorkbenchStore((s) => s.cardLoading);
  const cardError = useWorkbenchStore((s) => s.cardError);
  const readingBookmark = useWorkbenchStore((s) => s.readingBookmark);

  const refreshLibrary = useWorkbenchStore((s) => s.refreshLibrary);
  const importLibrarySources = useWorkbenchStore((s) => s.importLibrarySources);
  const revokeLibrarySource = useWorkbenchStore((s) => s.revokeLibrarySource);
  const openKnownSource = useWorkbenchStore((s) => s.openKnownSource);
  const setSearchQuery = useWorkbenchStore((s) => s.setSearchQuery);
  const toggleCompareSource = useWorkbenchStore((s) => s.toggleCompareSource);
  const runLibrarySearch = useWorkbenchStore((s) => s.runLibrarySearch);
  const performPaperCardAction = useWorkbenchStore((s) => s.performPaperCardAction);
  const jumpToCitation = useWorkbenchStore((s) => s.jumpToCitation);
  const returnToBookmark = useWorkbenchStore((s) => s.returnToBookmark);

  const [correctionText, setCorrectionText] = useState('');
  const [showCardEvidence, setShowCardEvidence] = useState(false);
  const conversationId = useWorkbenchStore((s) => s.conversationId);
  const [sharedFor, setSharedFor] = useState<string>();
  const sharedKind = scope.kind === 'domain' || scope.kind === 'project' ? scope.kind : undefined;
  const importGrant = sharedKind && sharedFor === conversationId ? sharedKind : 'conversation';
  const inheritedCard = scope.kind !== 'domain' && libraryDocs.some(doc =>
    doc.grant === 'domain' && doc.resourceId === activePaperCard?.resourceId && doc.revision === activePaperCard.revision);
  useEffect(() => setSharedFor(undefined), [conversationId, scope.kind]);

  useEffect(() => {
    if (host.library && !libraryLoaded && !libraryLoading) {
      void refreshLibrary();
    }
  }, [host, libraryLoaded, libraryLoading, refreshLibrary]);

  const isSelected = (doc: DocumentInfo) => selectedCompareSources.some(
    (source) => source.resourceId === doc.resourceId && source.revision === doc.revision,
  );

  const displayTitle = (name: string, resourceId: string) =>
    duplicateTitles.has(name) ? `${name} · ${resourceId.slice(0, 8)}` : name;

  const versionLabel = (doc: DocumentInfo) =>
    doc.current ? '当前版本' : `历史版本 ${doc.revision.slice(0, 8)}`;

  const formatSourceLabel = (resourceId: string, revision: string) => {
    const versions = groups.get(resourceId);
    const matched = versions?.find((doc) => doc.revision === revision);
    const name = matched?.title || versions?.[0].title || resourceId;
    const title = displayTitle(name, resourceId);
    const revLabel = matched ? versionLabel(matched) : `版本 ${revision.slice(0, 8)}`;
    return { title, revLabel };
  };

  function renderDocument(doc: DocumentInfo, showRevoke: boolean) {
    const inherited = doc.grant === 'domain' && scope.kind !== 'domain';
    const title = displayTitle(doc.title, doc.resourceId);
    const revLabel = versionLabel(doc);
    return (
      <article
        key={`${doc.resourceId}@${doc.revision}`}
        className="px-lib-item"
        data-stage={doc.stage}
      >
        <div className="px-lib-item__head">
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              minWidth: 0,
              flex: '1 1 180px',
            }}
          >
            <input
              type="checkbox"
              checked={isSelected(doc)}
              aria-label={`选择 ${title} 参与比较${doc.current ? '' : `（${revLabel}）`}`}
              onChange={() =>
                toggleCompareSource({ resourceId: doc.resourceId, revision: doc.revision })
              }
            />
            <strong
              title={title}
              style={{
                fontSize: 13.5,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {title}
            </strong>
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span className="px-stage-pill" data-stage={doc.stage}>
              {STAGE_LABELS[doc.stage]}
            </span>
            {doc.grant && (
              <span className="px-nav-item__meta" data-grant={doc.grant}>
                {doc.grant === 'domain' ? (inherited ? '领域共享 · 只读' : '领域共享') : doc.grant === 'project' ? '项目共享' : '仅本对话'}
              </span>
            )}
            <span className="px-nav-item__meta" title={doc.revision}>
              {revLabel} · {doc.indexedPages}/{doc.pages}页 ·{' '}
              {doc.format === 'pdf' ? 'PDF' : '文本'}
            </span>
          </div>
        </div>

        {doc.status && (
          <div
            style={{
              fontSize: 12,
              color: doc.stage === 'failed' ? 'var(--color-danger)' : 'var(--color-ink-soft)',
            }}
          >
            {doc.status}
          </div>
        )}

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="px-btn px-btn--primary"
            onClick={() => void openKnownSource(doc, undefined, 'primary')}
          >
            <BookOpen size={12} />
            <span>打开阅读</span>
          </button>
          <button
            type="button"
            className="px-btn"
            onClick={() => void openKnownSource(doc, undefined, 'secondary')}
          >
            <Columns2 size={12} />
            <span>右侧并读</span>
          </button>
          {host.paperCard && (!inherited || (doc.stage !== 'registered' && doc.stage !== 'indexed')) && (
            <>
              <button
                type="button"
                className="px-btn"
                onClick={() =>
                  void performPaperCardAction(
                    { resourceId: doc.resourceId, revision: doc.revision },
                    doc.stage === 'registered' || doc.stage === 'indexed' ? 'initial' : 'read',
                  )
                }
              >
                <Sparkles size={12} />
                <span>
                  {doc.stage === 'registered' || doc.stage === 'indexed' ? '初读建卡' : '查看卡片'}
                </span>
              </button>
              {!inherited && doc.stage === 'deep' && (
                <button
                  type="button"
                  className="px-btn"
                  disabled={cardLoading}
                  onClick={() =>
                    void performPaperCardAction(
                      { resourceId: doc.resourceId, revision: doc.revision },
                      'verify',
                    )
                  }
                >
                  <ShieldCheck size={12} />
                  <span>核验</span>
                </button>
              )}
            </>
          )}
          {host.revokeSource && !inherited && showRevoke && (
            <button
              type="button"
              className="px-btn"
              disabled={libraryLoading}
              onClick={() => void revokeLibrarySource(doc.resourceId)}
              title="撤销对这份资料所有版本的访问授权"
            >
              <ShieldOff size={12} />
              <span>撤销授权{(groups.get(doc.resourceId)?.length ?? 0) > 1 && '（所有版本）'}</span>
            </button>
          )}
        </div>
      </article>
    );
  }

  return (
    <div className="px-dialectica">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Layers size={16} style={{ color: 'var(--color-accent-ink)' }} />
          <strong style={{ fontSize: 15 }}>资料库 · 关联知识</strong>
          {host.agentWorkspace && host.changeAgentWorkspace && (
            <button type="button" className="px-cite-btn" onClick={() => setPage('workspace')}>
              <FolderOpen size={13} />工作区
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {host.importSources && (
            <>
              {sharedKind && (
                <div
                  role="group"
                  aria-label="资料授权范围"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginRight: 2 }}
                >
                  <button
                    type="button"
                    className={`px-btn ${importGrant === 'conversation' ? 'px-btn--primary' : ''}`}
                    style={{ fontSize: 11.5, minHeight: 26, padding: '0 8px' }}
                    aria-pressed={importGrant === 'conversation'}
                    onClick={() => setSharedFor(undefined)}
                  >
                    仅当前对话
                  </button>
                  <button
                    type="button"
                    className={`px-btn ${importGrant === sharedKind ? 'px-btn--primary' : ''}`}
                    style={{ fontSize: 11.5, minHeight: 26, padding: '0 8px' }}
                    aria-pressed={importGrant === sharedKind}
                    onClick={() => setSharedFor(conversationId)}
                  >
                    {sharedKind === 'domain' ? '授权给本领域' : '授权给本项目'}
                  </button>
                </div>
              )}
              <button
                type="button"
                className="px-btn"
                disabled={libraryLoading}
                onClick={() =>
                  void importLibrarySources(
                    'files',
                    importGrant,
                  )
                }
              >
                <FilePlus2 size={13} />
                <span>导入文件</span>
              </button>
              <button
                type="button"
                className="px-btn"
                disabled={libraryLoading}
                onClick={() =>
                  void importLibrarySources(
                    'directory',
                    importGrant,
                  )
                }
              >
                <FolderPlus size={13} />
                <span>授权目录</span>
              </button>
              <button
                type="button"
                className="px-btn"
                disabled={libraryLoading}
                onClick={() => void importLibrarySources('refresh')}
              >
                <RefreshCw size={13} />
                <span>刷新索引</span>
              </button>
            </>
          )}
          {readingBookmark && (
            <button type="button" className="px-btn" onClick={() => void returnToBookmark()}>
              返回第 {readingBookmark.page} 页
            </button>
          )}
        </div>
      </div>

      {libraryError && (
        <div className="px-error-box" style={{ margin: 0 }} role="alert">
          <strong>资料库提示</strong>
          <span>{libraryError}</span>
        </div>
      )}

      {/* Cross-paper search */}
      {host.searchSources && (
        <form
          className="px-dia-compose"
          onSubmit={(e) => {
            e.preventDefault();
            void runLibrarySearch();
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <strong style={{ fontSize: 13 }}>跨文献检索与逐项对比</strong>
            <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
              对比范围：
              {selectedCompareSources.length > 0
                ? selectedCompareSources
                    .map((s) => {
                      const label = formatSourceLabel(s.resourceId, s.revision);
                      return `${label.title}（${label.revLabel}）`;
                    })
                    .join('、')
                : '已授权资料的当前版本'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              className="px-custom-instr"
              style={{ flex: '1 1 240px' }}
              aria-label="跨论文检索问题"
              placeholder="输入想核对的问题或指标口径…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button
              type="submit"
              className="px-btn px-btn--primary"
              disabled={searchLoading || !searchQuery.trim()}
            >
              <Search size={13} />
              <span>{searchLoading ? '检索中…' : '检索并比较'}</span>
            </button>
          </div>

          {searchError && (
            <div style={{ fontSize: 12.5, color: 'var(--color-danger)' }}>{searchError}</div>
          )}
        </form>
      )}

      {/* Search result: Comparison table + honest gaps & limitations */}
      {searchResult && (
        <section className="px-dia-card" aria-label="跨论文检索与比较结果">
          <div className="px-dia-card__header">
            <span>检索依据与逐项对比</span>
            <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
              命中 {searchResult.evidence.length} 条 · 缺证 {searchResult.gaps.length} 项
            </span>
          </div>

          {searchResult.limitations.length > 0 && (
            <div className="px-limit-box" role="status">
              <AlertTriangle size={14} style={{ flex: 'none', marginTop: 2 }} />
              <div>
                <strong>不可比与限制说明：</strong>
                {searchResult.limitations.map((item, idx) => (
                  <div key={idx}>{item}</div>
                ))}
              </div>
            </div>
          )}

          {searchResult.gaps.length > 0 && (
            <div className="px-gap-box" role="status">
              <strong>证据缺口：</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {searchResult.gaps.map((g, idx) => {
                  const label = formatSourceLabel(g.resourceId, g.revision);
                  return (
                    <li key={idx}>
                      <strong>{label.title}</strong>（{label.revLabel}）：{g.reason}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {searchResult.evidence.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table className="px-compare-table">
                <thead>
                  <tr>
                    <th>来源</th>
                    <th>指标 / 口径</th>
                    <th>条件</th>
                    <th>原文与依据</th>
                    <th>跳转</th>
                  </tr>
                </thead>
                <tbody>
                  {searchResult.evidence.map((ev, idx) => {
                    const label = formatSourceLabel(ev.anchor.resourceId, ev.anchor.revision);
                    return (
                      <tr key={idx}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{label.title}</div>
                          <div style={{ fontSize: 11, color: 'var(--color-ink-muted)' }}>
                            {label.revLabel} · 第 {ev.anchor.page} 页 · {KIND_LABELS[ev.kind] ?? ev.kind}
                          </div>
                        </td>
                        <td>{ev.metric || '—'}</td>
                        <td>{ev.conditions?.join(' / ') || '—'}</td>
                        <td>
                          <div style={{ fontWeight: 500 }}>「{ev.anchor.quote}」</div>
                          <div style={{ fontSize: 11.5, color: 'var(--color-ink-soft)', marginTop: 2 }}>
                            {ev.reason}
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="px-cite-btn"
                            onClick={() => void jumpToCitation(ev.anchor)}
                          >
                            <BookOpen size={11} />
                            <span>回看第 {ev.anchor.page} 页</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Paper Card */}
      {(activePaperCard || cardError) && (
        <section className="px-dia-card px-dia-card--mine" aria-label="论文卡片">
          <div className="px-dia-card__header">
            <span>
              论文概览 · {activePaperCard && displayTitle(activePaperCard.title, activePaperCard.resourceId)}
              {activePaperCard && `（${formatSourceLabel(activePaperCard.resourceId, activePaperCard.revision).revLabel}）`}
            </span>
            {activePaperCard && !inheritedCard && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="px-btn"
                  disabled={cardLoading}
                  onClick={() =>
                    void performPaperCardAction(
                      {
                        resourceId: activePaperCard.resourceId,
                        revision: activePaperCard.revision,
                      },
                      'deep',
                    )
                  }
                >
                  <Sparkles size={12} />
                  <span>深化精读</span>
                </button>
                <button
                  type="button"
                  className="px-btn px-btn--primary"
                  disabled={cardLoading}
                  onClick={() =>
                    void performPaperCardAction(
                      {
                        resourceId: activePaperCard.resourceId,
                        revision: activePaperCard.revision,
                      },
                      'verify',
                    )
                  }
                >
                  <ShieldCheck size={12} />
                  <span>核验论文卡</span>
                </button>
                <button
                  type="button"
                  className="px-btn"
                  onClick={() => setShowCardEvidence((v) => !v)}
                >
                  {showCardEvidence ? '收起证据' : `展开证据 (${activePaperCard.evidence.length})`}
                </button>
              </div>
            )}
          </div>

          {cardError && (
            <div style={{ color: 'var(--color-danger)', fontSize: 12.5 }}>{cardError}</div>
          )}

          {activePaperCard && (
            <>
              <div className="px-msg-ai__body">
                <MarkdownText source={activePaperCard.summary} />
              </div>

              {activePaperCard.limitations.length > 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--color-warning)' }}>
                  <strong>限制与边界：</strong>
                  {activePaperCard.limitations.join('；')}
                </div>
              )}

              {activePaperCard.correction && (
                <div style={{ fontSize: 12.5, color: 'var(--color-accent-ink)' }}>
                  <strong>已记录的纠正：</strong>
                  {activePaperCard.correction}
                </div>
              )}

              {showCardEvidence && activePaperCard.evidence.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {activePaperCard.evidence.map((ev, i) => (
                    <div
                      key={i}
                      className="px-msg-user__quote"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <span>
                        第 {ev.anchor.page} 页：「{ev.anchor.quote}」 — {ev.reason}
                      </span>
                      <button
                        type="button"
                        className="px-cite-btn"
                        onClick={() => void jumpToCitation(ev.anchor)}
                      >
                        定位原文
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {!inheritedCard && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="text"
                  className="px-custom-instr"
                  style={{ flex: '1 1 200px' }}
                  aria-label="纠正论文卡内容"
                  placeholder="发现概括有误？写下你的纠正说明…"
                  value={correctionText}
                  onChange={(e) => setCorrectionText(e.target.value)}
                />
                <button
                  type="button"
                  className="px-btn"
                  disabled={!correctionText.trim() || cardLoading}
                  onClick={() => {
                    void performPaperCardAction(
                      {
                        resourceId: activePaperCard.resourceId,
                        revision: activePaperCard.revision,
                      },
                      'correct',
                      correctionText,
                    );
                    setCorrectionText('');
                  }}
                >
                  提交纠正
                </button>
              </div>}
            </>
          )}
        </section>
      )}

      {/* Document Library List */}
      <div key={conversationId} className="px-lib-list">
        {libraryLoaded && !libraryLoading && !libraryError && libraryDocs.length === 0 && (
          <div className="px-dia-panel" style={{ padding: 16 }}>
            当前空间尚无资料。{host.importSources && '点击上方「导入文件」或「授权目录」添加文献。'}
          </div>
        )}
        {groups.size > 0 && (
          <div className="px-lib-count">{groups.size} 份资料 · 共 {libraryDocs.length} 个版本</div>
        )}
        {Array.from(groups, ([resourceId, versions]) => {
          const lead = versions.find((doc) => doc.current) ?? versions[0];
          return (
            <LibraryGroup
              key={resourceId}
              versions={versions}
              title={displayTitle(lead.title, resourceId)}
              isSelected={isSelected}
              renderDocument={renderDocument}
            />
          );
        })}
      </div>
    </div>
  );
}
