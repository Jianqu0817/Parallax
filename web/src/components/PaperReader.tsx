import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns2,
  FileText,
  Highlighter,
  Image as ImageIcon,
  Layers,
  Maximize2,
  MessageSquarePlus,
  NotebookPen,
  Presentation,
  Scale,
  Search,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Anchor } from '../../../contracts/v0.ts';
import type { Region } from '../../../contracts/v02.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { BlackboardPanel } from './BlackboardPanel.tsx';
import { MarkdownText } from './MarkdownText.tsx';
import { PageOcr } from './PageOcr.tsx';

function extractSelectableSentences(pageText: string): string[] {
  return pageText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length >= 12 &&
        !line.startsWith('#') &&
        !line.startsWith('|') &&
        !line.startsWith('```') &&
        !line.startsWith('$$'),
    )
    .flatMap((line) =>
      line
        .split(/(?<=[。！？.!?])\s*/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 10),
    )
    .slice(0, 8);
}

interface FullSearchState {
  running: boolean;
  scanned: number;
  total: number;
  unreadable: number;
  unavailablePages: number[];
  hits: { anchor: Anchor; page: number; snippet: string }[];
  activeHitIdx: number;
  error?: string;
}

export function PaperReader() {
  const host = useWorkbenchStore((s) => s.host);
  const conversationId = useWorkbenchStore((s) => s.conversationId);
  const isDemoMode = useWorkbenchStore((s) => s.isDemoMode);
  const source = useWorkbenchStore((s) => s.source);
  const openTabs = useWorkbenchStore((s) => s.openTabs);
  const currentPage = useWorkbenchStore((s) => s.currentPage);
  const pageText = useWorkbenchStore((s) => s.pageText);
  const pageView = useWorkbenchStore((s) => s.pageView);
  const pageLoading = useWorkbenchStore((s) => s.pageLoading);
  const pageError = useWorkbenchStore((s) => s.pageError);

  const secondarySource = useWorkbenchStore((s) => s.secondarySource);
  const secondaryPage = useWorkbenchStore((s) => s.secondaryPage);
  const secondaryPageView = useWorkbenchStore((s) => s.secondaryPageView);
  const secondaryPageLoading = useWorkbenchStore((s) => s.secondaryPageLoading);
  const secondaryPageError = useWorkbenchStore((s) => s.secondaryPageError);
  const dualReadEnabled = useWorkbenchStore((s) => s.dualReadEnabled);
  const libraryDocs = useWorkbenchStore((s) => s.libraryDocs);
  const boundSources = useWorkbenchStore((s) => s.boundSources);

  const readerZoom = useWorkbenchStore((s) => s.readerZoom);
  const readerFitWidth = useWorkbenchStore((s) => s.readerFitWidth);
  const readerViewMode = useWorkbenchStore((s) => s.readerViewMode);
  const readerSplitBoard = useWorkbenchStore((s) => s.readerSplitBoard);
  const readerHighlights = useWorkbenchStore((s) => s.readerHighlights);

  const scrollByPage = useWorkbenchStore((s) => s.scrollByPage);
  const selectedAnchor = useWorkbenchStore((s) => s.selectedAnchor);
  const selectionOnly = useWorkbenchStore(s => s.disableAutoRetrieval);
  const highlightedQuote = useWorkbenchStore((s) => s.highlightedQuote);
  const imageCitation = useWorkbenchStore(s => s.imageCitation);
  const returnBookmark = useWorkbenchStore((s) => s.returnBookmark);

  const pickAndOpenSource = useWorkbenchStore((s) => s.pickAndOpenSource);
  const openKnownSource = useWorkbenchStore((s) => s.openKnownSource);
  const closeDocTab = useWorkbenchStore((s) => s.closeDocTab);
  const setDualReadEnabled = useWorkbenchStore((s) => s.setDualReadEnabled);
  const setReaderZoom = useWorkbenchStore((s) => s.setReaderZoom);
  const setReaderFitWidth = useWorkbenchStore((s) => s.setReaderFitWidth);
  const setReaderViewMode = useWorkbenchStore((s) => s.setReaderViewMode);
  const setReaderSplitBoard = useWorkbenchStore((s) => s.setReaderSplitBoard);
  const addReaderHighlight = useWorkbenchStore((s) => s.addReaderHighlight);
  const removeReaderHighlight = useWorkbenchStore((s) => s.removeReaderHighlight);
  const goToPage = useWorkbenchStore((s) => s.goToPage);
  const selectRegionOnPage = useWorkbenchStore((s) => s.selectRegionOnPage);
  const savePageScroll = useWorkbenchStore((s) => s.savePageScroll);
  const setSelectedAnchor = useWorkbenchStore((s) => s.setSelectedAnchor);
  const jumpToCitation = useWorkbenchStore((s) => s.jumpToCitation);
  const returnToBookmark = useWorkbenchStore((s) => s.returnToBookmark);
  const createDialectica = useWorkbenchStore((s) => s.createDialectica);
  const addLocalNote = useWorkbenchStore((s) => s.addLocalNote);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);

  const scrollRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLElement>(null);
  const figureRef = useRef<HTMLDivElement>(null);
  const citationRegionRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const searchCancelRef = useRef(false);

  const [pageInput, setPageInput] = useState(String(currentPage));
  const [noteSavedTick, setNoteSavedTick] = useState(false);
  const [highlightTick, setHighlightTick] = useState(false);
  const [showAllSpans, setShowAllSpans] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragBox, setDragBox] = useState<Region | null>(null);

  // Lazy neighbor cache for continuous reading (only current +/- 1 page)
  const [neighborPages, setNeighborPages] = useState<Record<number, string>>({});

  // Ctrl+F find state
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [fullSearch, setFullSearch] = useState<FullSearchState | null>(null);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || pageLoading || (imageCitation && pageView?.image)) return;
    if (highlightedQuote && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    el.scrollTop = scrollByPage[currentPage] ?? 0;
  }, [currentPage, pageLoading, highlightedQuote, scrollByPage, imageCitation, pageView]);

  // A PDF's intrinsic height is unavailable before its image loads. Jump once, not on user scroll.
  useEffect(() => {
    if (!imageCitation || pageLoading) return;
    const image = figureRef.current?.querySelector('img');
    if (!image) return;
    const reveal = () => {
      const target = citationRegionRef.current ?? image;
      target.scrollIntoView({ block: imageCitation.region ? 'center' : 'start' });
    };
    if (image.complete) reveal();
    else image.addEventListener('load', reveal, { once: true });
    return () => image.removeEventListener('load', reveal);
  }, [imageCitation, pageLoading, pageView]);

  // Global Ctrl+F listener when reader has an open document
  useEffect(() => {
    if (!source) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
        window.setTimeout(() => findInputRef.current?.focus(), 0);
      } else if (e.key === 'Escape' && findOpen) {
        setFindOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [findOpen, source]);

  // Continuous reading mode: lazily fetch ONLY adjacent pages (prev & next), never whole book
  useEffect(() => {
    if (!source || readerViewMode !== 'continuous') return;
    let active = true;
    const targets = [currentPage - 1, currentPage + 1].filter(
      (p) => p >= 1 && p <= source.pages,
    );
    for (const p of targets) {
      void host
        .readPage(source.resourceId, source.revision, p)
        .then((txt) => {
          if (active) setNeighborPages((prev) => ({ ...prev, [p]: txt }));
        })
        .catch(() => {
          // keep quiet on optional neighbor prefetch
        });
    }
    return () => {
      active = false;
    };
  }, [currentPage, host, readerViewMode, source]);

  const selectableSentences = useMemo(() => extractSelectableSentences(pageText), [pageText]);

  const pageHighlights = useMemo(
    () =>
      source
        ? readerHighlights.filter(
            (h) =>
              h.resourceId === source.resourceId &&
              h.revision === source.revision &&
              h.page === currentPage,
          )
        : [],
    [currentPage, readerHighlights, source],
  );

  // Current page matches for Ctrl+F
  const currentPageMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q || !pageText) return [];
    const lower = pageText.toLowerCase();
    const indices: number[] = [];
    let idx = lower.indexOf(q);
    while (idx !== -1) {
      indices.push(idx);
      idx = lower.indexOf(q, idx + q.length);
    }
    return indices;
  }, [findQuery, pageText]);

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [findQuery, currentPage]);

  const runHonestFullSearch = useCallback(async () => {
    if (!source || !findQuery.trim()) return;
    searchCancelRef.current = false;
    const q = findQuery.trim();

    if (host.findInSource) {
      setFullSearch({
        running: true,
        scanned: 0,
        total: source.pages,
        unreadable: 0,
        unavailablePages: [],
        hits: [],
        activeHitIdx: 0,
      });
      try {
        const res = await host.findInSource(
          conversationId,
          { resourceId: source.resourceId, revision: source.revision },
          q,
        );
        if (searchCancelRef.current) return;
        const hits = res.hits.map((anchor) => ({
          anchor,
          page: anchor.page,
          snippet: anchor.quote,
        }));
        setFullSearch({
          running: false,
          scanned: source.pages,
          total: source.pages,
          unreadable: res.unavailablePages.length,
          unavailablePages: res.unavailablePages,
          hits,
          activeHitIdx: 0,
        });
        if (hits.length > 0) {
          void jumpToCitation(hits[0].anchor);
        }
      } catch (error) {
        if (searchCancelRef.current) return;
        setFullSearch({
          running: false,
          scanned: 0,
          total: source.pages,
          unreadable: 0,
          unavailablePages: [],
          hits: [],
          activeHitIdx: 0,
          error: error instanceof Error ? error.message : '全文检索失败',
        });
      }
      return;
    }

    const qLower = q.toLowerCase();
    const hits: { anchor: Anchor; page: number; snippet: string }[] = [];
    const unavailablePages: number[] = [];
    setFullSearch({
      running: true,
      scanned: 0,
      total: source.pages,
      unreadable: 0,
      unavailablePages: [],
      hits: [],
      activeHitIdx: 0,
    });

    for (let p = 1; p <= source.pages; p++) {
      if (searchCancelRef.current) break;
      try {
        const text =
          p === currentPage
            ? pageText
            : await host.readPage(source.resourceId, source.revision, p);
        const idx = text.toLowerCase().indexOf(qLower);
        if (idx !== -1) {
          const start = Math.max(0, idx - 22);
          const end = Math.min(text.length, idx + q.length + 34);
          const snippet = text.slice(start, end).replace(/\s+/g, ' ');
          hits.push({
            anchor: {
              resourceId: source.resourceId,
              revision: source.revision,
              page: p,
              quote: text.slice(idx, idx + q.length),
            },
            page: p,
            snippet,
          });
        }
      } catch {
        unavailablePages.push(p);
      }
      setFullSearch({
        running: p < source.pages && !searchCancelRef.current,
        scanned: p,
        total: source.pages,
        unreadable: unavailablePages.length,
        unavailablePages: [...unavailablePages],
        hits: [...hits],
        activeHitIdx: 0,
      });
    }
  }, [conversationId, currentPage, findQuery, host, jumpToCitation, pageText, source]);

  const handleMouseUp = () => {
    if (!source) return;
    const selection = window.getSelection();
    // A drag may start in the transcription and end outside it. It is never a source quote.
    if (selection?.rangeCount) {
      const range = selection.getRangeAt(0);
      const panels = scrollRef.current?.parentElement?.querySelectorAll('[data-page-ocr]');
      if (panels && Array.from(panels).some((panel) => range.intersectsNode(panel))) return;
    }
    const sel = selection?.toString().trim();
    if (sel && sel.length >= 4) {
      setSelectedAnchor({
        resourceId: source.resourceId,
        revision: source.revision,
        page: currentPage,
        quote: sel.slice(0, 260),
      });
    }
  };

  const handleSelectSentence = (sentence: string) => {
    if (!source) return;
    setSelectedAnchor({
      resourceId: source.resourceId,
      revision: source.revision,
      page: currentPage,
      quote: sentence,
    });
  };

  const onFigurePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (!figureRef.current) return;
    const rect = figureRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setDragStart({ x, y });
    setDragBox({ x, y, width: 0.02, height: 0.02 });
  };

  const onFigurePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart || !figureRef.current) return;
    const rect = figureRef.current.getBoundingClientRect();
    const x2 = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y2 = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setDragBox({
      x: Math.min(dragStart.x, x2),
      y: Math.min(dragStart.y, y2),
      width: Math.max(0.03, Math.abs(x2 - dragStart.x)),
      height: Math.max(0.03, Math.abs(y2 - dragStart.y)),
    });
  };

  const onFigurePointerUp = () => {
    if (!dragStart || !dragBox || !source) {
      setDragStart(null);
      return;
    }
    setDragStart(null);
    setDragBox(null);
    void selectRegionOnPage(
      { resourceId: source.resourceId, revision: source.revision, page: currentPage },
      dragBox,
    );
  };

  const renderParagraphInlineMatch = (
    idx: number,
    matchedLen: number,
    markNode: React.ReactNode,
  ) => {
    const paraStartBoundary = pageText.lastIndexOf('\n\n', idx);
    const paraStart = paraStartBoundary === -1 ? 0 : paraStartBoundary + 2;
    const paraEndBoundary = pageText.indexOf('\n\n', idx + matchedLen);
    const paraEnd = paraEndBoundary === -1 ? pageText.length : paraEndBoundary;

    const blockBefore = pageText.slice(0, paraStart).trimEnd();
    const paraBefore = pageText.slice(paraStart, idx);
    const paraAfter = pageText.slice(idx + matchedLen, paraEnd);
    const blockAfter = pageText.slice(paraEnd).trimStart();

    return (
      <>
        {blockBefore && <MarkdownText source={blockBefore} links="desktop" />}
        <p>
          {paraBefore && <MarkdownText source={paraBefore} inline links="desktop" />}
          {markNode}
          {paraAfter && <MarkdownText source={paraAfter} inline links="desktop" />}
        </p>
        {blockAfter && <MarkdownText source={blockAfter} links="desktop" />}
      </>
    );
  };

  const renderArticleContent = () => {
    // Priority: citation highlight -> active find match -> user highlight -> plain markdown
    if (highlightedQuote && pageText.includes(highlightedQuote)) {
      const idx = pageText.indexOf(highlightedQuote);
      return renderParagraphInlineMatch(
        idx,
        highlightedQuote.length,
        <mark ref={highlightRef} className="px-source-highlight" data-testid="citation-highlight">
          {highlightedQuote}
        </mark>,
      );
    }

    const q = findQuery.trim();
    if (findOpen && q && currentPageMatches.length > 0) {
      const targetPos = currentPageMatches[Math.min(activeMatchIdx, currentPageMatches.length - 1)];
      const matched = pageText.slice(targetPos, targetPos + q.length);
      return renderParagraphInlineMatch(
        targetPos,
        q.length,
        <mark className="px-find-hit">{matched}</mark>,
      );
    }

    const firstHighlight = pageHighlights.find((h) => h.quote && pageText.includes(h.quote));
    if (firstHighlight) {
      const idx = pageText.indexOf(firstHighlight.quote);
      return renderParagraphInlineMatch(
        idx,
        firstHighlight.quote.length,
        <mark
          className="px-user-highlight"
          title={firstHighlight.note || '已高亮片段（点击取消高亮）'}
          onClick={() => removeReaderHighlight(firstHighlight.id)}
        >
          {firstHighlight.quote}
        </mark>,
      );
    }

    return <MarkdownText source={pageText} links="desktop" />;
  };

  const switchableDocs = useMemo(() => {
    const map = new Map<string, { resourceId: string; revision: string; title: string; pages: number }>();
    for (const d of openTabs) map.set(`${d.resourceId}@${d.revision}`, d);
    for (const d of boundSources) map.set(`${d.resourceId}@${d.revision}`, d);
    for (const d of libraryDocs) {
      if (d.stage !== 'failed') map.set(`${d.resourceId}@${d.revision}`, d);
    }
    return Array.from(map.values());
  }, [boundSources, libraryDocs, openTabs]);

  if (!source) {
    return (
      <div className="px-reader">
        <div className="px-reader__bar">
          <div className="px-reader__title">
            <BookOpen size={15} />
            <strong>原文阅读</strong>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {host.library && (
              <button type="button" className="px-btn" onClick={() => setWorkspaceTab('library')}>
                <Layers size={13} />
                <span>资料库</span>
              </button>
            )}
            <button
              type="button"
              className="px-btn px-btn--primary"
              onClick={() => void pickAndOpenSource(1)}
            >
              <FileText size={13} />
              <span>打开资料</span>
            </button>
          </div>
        </div>
        <div className="px-reader__scroll">
          <div className="px-empty-state" style={{ marginTop: 24 }}>
            <div className="px-empty-state__head">
              <BookOpen size={20} style={{ color: 'var(--color-accent-ink)' }} />
              <h2>打开一篇论文或阅读材料</h2>
            </div>
            <p>
              安静阅读、翻页、检索和摘记不会打扰思考，也不会触发对话请求。需要时再划选句子向小Z 提问或展开辨析。
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="px-btn px-btn--primary"
                onClick={() => void pickAndOpenSource(isDemoMode ? 3 : 1)}
              >
                <FileText size={13} />
                <span>{isDemoMode ? '打开示例论文' : '从磁盘添加资料'}</span>
              </button>
              {host.library && (
                <button type="button" className="px-btn" onClick={() => setWorkspaceTab('library')}>
                  <span>浏览资料库</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const activeAnchor: Anchor | null = selectedAnchor;
  const isImageOnly = pageView?.status === 'image_only';
  const selectedRegion =
    activeAnchor?.resourceId === source.resourceId &&
    activeAnchor?.revision === source.revision &&
    activeAnchor?.page === currentPage
      ? activeAnchor.region
      : null;
  const regionHighlight = dragBox ?? (imageCitation ? imageCitation.region : selectedRegion);

  const visibleSpans = showAllSpans
    ? pageView?.spans ?? []
    : (pageView?.spans ?? []).slice(0, 3);

  return (
    <div className="px-reader">
      {/* Multi-doc tabs */}
      {openTabs.length > 0 && (
        <div className="px-doc-tabs" role="tablist" aria-label="已打开资料标签">
          {openTabs.map((tab) => {
            const active =
              tab.resourceId === source.resourceId && tab.revision === source.revision;
            return (
              <div
                key={`${tab.resourceId}@${tab.revision}`}
                className="px-doc-tab"
                role="tab"
                aria-selected={active}
              >
                <button
                  type="button"
                  className="px-doc-tab__title"
                  title={tab.title}
                  onClick={() => void openKnownSource(tab)}
                >
                  {tab.title}
                </button>
                <button
                  type="button"
                  className="px-doc-tab__close"
                  aria-label={`关闭 ${tab.title}`}
                  onClick={() => closeDocTab(tab.resourceId, tab.revision)}
                >
                  <X size={11} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Reader primary toolbar */}
      <div className="px-reader__bar">
        <div className="px-reader__title">
          <BookOpen size={14} style={{ color: 'var(--color-accent-ink)', flex: 'none' }} />
          <strong title={source.title}>{source.title}</strong>
          <span className="px-quiet-pill" title="翻页与浏览完全静默，不发送对话请求">
            <VolumeX size={11} />
            <span>安静阅读</span>
          </span>
        </div>

        <div className="px-pager" role="group" aria-label="阅读控制">
          <button
            type="button"
            className="px-pager__btn"
            aria-label="上一页"
            disabled={currentPage <= 1 || pageLoading}
            onClick={() => void goToPage(currentPage - 1, 'primary')}
          >
            <ChevronLeft size={14} />
          </button>

          <form
            className="px-pager__num"
            data-testid="reader-page-indicator"
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number(pageInput);
              if (Number.isFinite(parsed) && parsed >= 1 && parsed <= source.pages) {
                void goToPage(Math.floor(parsed), 'primary');
              } else {
                setPageInput(String(currentPage));
              }
            }}
          >
            <span>第</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label="页码跳转"
              className="px-pager__input"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => {
                const parsed = Number(pageInput);
                if (Number.isFinite(parsed) && parsed >= 1 && parsed <= source.pages && parsed !== currentPage) {
                  void goToPage(Math.floor(parsed), 'primary');
                } else {
                  setPageInput(String(currentPage));
                }
              }}
            />
            <span>/ {source.pages} 页</span>
          </form>

          <button
            type="button"
            className="px-pager__btn"
            aria-label="下一页"
            disabled={currentPage >= source.pages || pageLoading}
            onClick={() => void goToPage(currentPage + 1, 'primary')}
          >
            <ChevronRight size={14} />
          </button>

          <button
            type="button"
            className="px-pager__btn"
            aria-label="缩小字号"
            title="缩小阅读字号"
            onClick={() => setReaderZoom(readerZoom - 0.1)}
          >
            <ZoomOut size={13} />
          </button>
          <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)', minWidth: 34, textAlign: 'center' }}>
            {Math.round(readerZoom * 100)}%
          </span>
          <button
            type="button"
            className="px-pager__btn"
            aria-label="放大字号"
            title="放大阅读字号"
            onClick={() => setReaderZoom(readerZoom + 0.1)}
          >
            <ZoomIn size={13} />
          </button>
          <button
            type="button"
            className={`px-btn ${readerFitWidth ? 'px-btn--primary' : ''}`}
            style={{ minHeight: 26, padding: '0 7px' }}
            onClick={() => setReaderFitWidth(!readerFitWidth)}
            title="适宽排版"
          >
            <Maximize2 size={11} />
            <span>适宽</span>
          </button>

          <button
            type="button"
            className={`px-btn ${readerViewMode === 'continuous' ? 'px-btn--primary' : ''}`}
            style={{ minHeight: 26, padding: '0 7px' }}
            onClick={() => setReaderViewMode(readerViewMode === 'paged' ? 'continuous' : 'paged')}
            title="切换逐页阅读或邻页连续滚动"
          >
            <span>{readerViewMode === 'continuous' ? '连续' : '逐页'}</span>
          </button>

          <button
            type="button"
            className={`px-btn ${findOpen ? 'px-btn--primary' : ''}`}
            style={{ minHeight: 26, padding: '0 7px' }}
            onClick={() => {
              setFindOpen((v) => !v);
              window.setTimeout(() => findInputRef.current?.focus(), 0);
            }}
            title="文内查找 (Ctrl+F)"
          >
            <Search size={11} />
            <span>查找</span>
          </button>

          {(host.library || libraryDocs.length > 1 || !!secondarySource) && (
            <button
              type="button"
              className={`px-btn ${dualReadEnabled ? 'px-btn--primary' : ''}`}
              style={{ minHeight: 26, padding: '0 7px' }}
              onClick={() => {
                if (!dualReadEnabled && !secondarySource) {
                  const candidate = libraryDocs.find(
                    (d) => d.resourceId !== source.resourceId && d.stage !== 'failed',
                  );
                  if (candidate) {
                    void openKnownSource(candidate, candidate.resourceId === 'b' ? 5 : 1, 'secondary');
                    return;
                  }
                }
                setDualReadEnabled(!dualReadEnabled);
              }}
            >
              <Columns2 size={11} />
              <span>{dualReadEnabled ? '关闭并读' : '并读'}</span>
            </button>
          )}

          <button
            type="button"
            className={`px-btn ${readerSplitBoard ? 'px-btn--primary' : ''}`}
            style={{ minHeight: 26, padding: '0 7px' }}
            onClick={() => setReaderSplitBoard(!readerSplitBoard)}
            title="同窗对照板书"
          >
            <Presentation size={11} />
            <span>板书</span>
          </button>

          {switchableDocs.length > 1 && (
            <select
              aria-label="切换已打开资料"
              className="px-select"
              style={{ height: 26, maxWidth: 140 }}
              value={`${source.resourceId}@${source.revision}`}
              onChange={(e) => {
                const picked = switchableDocs.find(
                  (d) => `${d.resourceId}@${d.revision}` === e.target.value,
                );
                if (picked) void openKnownSource(picked);
              }}
            >
              {switchableDocs.map((d) => (
                <option key={`${d.resourceId}@${d.revision}`} value={`${d.resourceId}@${d.revision}`}>
                  {d.title}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            className="px-btn"
            style={{ minHeight: 26, padding: '0 8px' }}
            onClick={() => void pickAndOpenSource(1)}
            title="从磁盘添加或打开新资料"
          >
            <FileText size={11} />
            <span>打开新资料</span>
          </button>
        </div>
      </div>

      {/* Ctrl+F In-document Find Bar */}
      {findOpen && (
        <div className="px-find-bar" role="search" aria-label="文内查找">
          <Search size={13} style={{ color: 'var(--color-ink-muted)' }} />
          <input
            ref={findInputRef}
            type="text"
            className="px-custom-instr"
            style={{ width: 200, padding: '3px 8px' }}
            aria-label="查找关键词"
            placeholder="在当前页或全文中查找…"
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setFullSearch(null);
            }}
          />
          <span style={{ color: 'var(--color-ink-muted)' }}>
            {findQuery.trim()
              ? currentPageMatches.length > 0
                ? `本页第 ${activeMatchIdx + 1}/${currentPageMatches.length} 处`
                : '本页未命中'
              : '输入关键词'}
          </span>
          <button
            type="button"
            className="px-pager__btn"
            aria-label="上一处命中"
            disabled={currentPageMatches.length === 0}
            onClick={() =>
              setActiveMatchIdx(
                (i) => (i - 1 + currentPageMatches.length) % currentPageMatches.length,
              )
            }
          >
            <ChevronUp size={13} />
          </button>
          <button
            type="button"
            className="px-pager__btn"
            aria-label="下一处命中"
            disabled={currentPageMatches.length === 0}
            onClick={() => setActiveMatchIdx((i) => (i + 1) % currentPageMatches.length)}
          >
            <ChevronDown size={13} />
          </button>
          <button
            type="button"
            className="px-btn"
            style={{ minHeight: 24, padding: '0 8px' }}
            disabled={!findQuery.trim() || fullSearch?.running}
            onClick={() => void runHonestFullSearch()}
          >
            {fullSearch?.running ? '扫描中…' : '搜索全文'}
          </button>
          {fullSearch && (
            <span style={{ color: 'var(--color-ink-soft)' }}>
              {fullSearch.error
                ? fullSearch.error
                : `已检索 ${fullSearch.scanned}/${fullSearch.total} 页 · 命中 ${fullSearch.hits.length} 处${
                    fullSearch.unavailablePages.length > 0
                      ? ` · 第 ${fullSearch.unavailablePages.join('、')} 页无法读取`
                      : ''
                  }`}
            </span>
          )}
          {fullSearch && fullSearch.hits.length > 0 && (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="px-pager__btn"
                aria-label="上一处全文命中"
                onClick={() => {
                  const nextIdx =
                    (fullSearch.activeHitIdx - 1 + fullSearch.hits.length) % fullSearch.hits.length;
                  setFullSearch((prev) => (prev ? { ...prev, activeHitIdx: nextIdx } : prev));
                  void jumpToCitation(fullSearch.hits[nextIdx].anchor);
                }}
              >
                <ChevronUp size={13} />
              </button>
              <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
                {fullSearch.activeHitIdx + 1}/{fullSearch.hits.length}
              </span>
              <button
                type="button"
                className="px-pager__btn"
                aria-label="下一处全文命中"
                onClick={() => {
                  const nextIdx = (fullSearch.activeHitIdx + 1) % fullSearch.hits.length;
                  setFullSearch((prev) => (prev ? { ...prev, activeHitIdx: nextIdx } : prev));
                  void jumpToCitation(fullSearch.hits[nextIdx].anchor);
                }}
              >
                <ChevronDown size={13} />
              </button>
              {fullSearch.hits.slice(0, 6).map((m, idx) => (
                <button
                  key={`${m.page}-${idx}`}
                  type="button"
                  className="px-cite-btn"
                  style={{
                    padding: '1px 6px',
                    fontSize: 11,
                    fontWeight: idx === fullSearch.activeHitIdx ? 700 : 500,
                  }}
                  onClick={() => {
                    setFullSearch((prev) => (prev ? { ...prev, activeHitIdx: idx } : prev));
                    void jumpToCitation(m.anchor);
                  }}
                >
                  第 {m.page} 页
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="px-pager__btn"
            aria-label="关闭查找"
            style={{ marginLeft: 'auto' }}
            onClick={() => {
              searchCancelRef.current = true;
              setFindOpen(false);
            }}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {returnBookmark && (
        <div className="px-return-bar">
          <span>
            正在查看引用来源 · 原位置在《{returnBookmark.title}》第 {returnBookmark.page} 页
          </span>
          <button type="button" className="px-btn" onClick={() => void returnToBookmark()}>
            <ArrowLeft size={13} />
            <span>返回阅读位置（第 {returnBookmark.page} 页）</span>
          </button>
        </div>
      )}

      <div className="px-reader__split-wrap" data-split-board={readerSplitBoard ? 'true' : undefined}>
        <div className={`px-dual-reader ${dualReadEnabled ? 'px-dual-reader--active' : ''}`}>
          <div
            ref={scrollRef}
            className="px-reader__scroll"
            onScroll={(e) => savePageScroll(currentPage, e.currentTarget.scrollTop)}
            onMouseUp={handleMouseUp}
          >
            {pageLoading ? (
              <div className="px-paper-article" style={{ color: 'var(--color-ink-muted)' }}>
                正在读取第 {currentPage} 页…
              </div>
            ) : pageError ? (
              <div className="px-error-box" role="alert">
                <strong>
                  <AlertTriangle size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                  资料不可用
                </strong>
                <span>{pageError}</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="px-btn"
                    onClick={() => void goToPage(currentPage, 'primary')}
                  >
                    重试读取第 {currentPage} 页
                  </button>
                  <button
                    type="button"
                    className="px-btn"
                    onClick={() => void pickAndOpenSource(1)}
                  >
                    重新选择资料
                  </button>
                </div>
              </div>
            ) : (
              <>
                {readerViewMode === 'continuous' && currentPage > 1 && neighborPages[currentPage - 1] && (
                  <div className="px-continuous-page">
                    <span className="px-continuous-page__badge">第 {currentPage - 1} 页</span>
                    <article
                      className="px-paper-article"
                      data-fit-width={readerFitWidth ? 'true' : undefined}
                      style={{ '--reader-zoom': readerZoom } as CSSProperties}
                    >
                      <MarkdownText source={neighborPages[currentPage - 1]} links="desktop" />
                    </article>
                  </div>
                )}

                {isImageOnly && !(host.ocrPage && pageView.image) && (
                  <div className="px-limit-box" style={{ maxWidth: '68ch', margin: '0 auto 14px' }}>
                    <ImageIcon size={15} style={{ flex: 'none', marginTop: 2 }} />
                    <div>
                      <strong>扫描图像页（无内嵌文字层）：</strong>
                      {pageView?.detail || '可在下方页面图像上拖动框选区域，引文将保持为空。'}
                    </div>
                  </div>
                )}

                {pageView?.image && (
                  <div className="px-figure-box">
                    {host.ocrPage && (
                      <PageOcr
                        key={JSON.stringify([conversationId, pageView.resourceId, pageView.revision, pageView.page])}
                        view={pageView}
                      />
                    )}
                    <div className="px-figure-box__head">
                      <span>
                        拖动框选区域。{selectionOnly
                          ? '如需小Z看图，请先关闭「仅使用选段」。'
                          : '在模型配置开启「按需查看 PDF 原图」后，可请小Z看图。'}
                      </span>
                      {pageView.spans.length > 0 && (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                          {visibleSpans.map((sp, idx) => (
                            <button
                              key={idx}
                              type="button"
                              className="px-btn"
                              style={{ minHeight: 22, padding: '0 7px', fontSize: 11 }}
                              onClick={() =>
                                void selectRegionOnPage(
                                  {
                                    resourceId: source.resourceId,
                                    revision: source.revision,
                                    page: currentPage,
                                  },
                                  sp.region,
                                )
                              }
                            >
                              框选区块 #{idx + 1}
                            </button>
                          ))}
                          {pageView.spans.length > 3 && (
                            <button
                              type="button"
                              className="px-btn"
                              style={{ minHeight: 22, padding: '0 7px', fontSize: 11 }}
                              onClick={() => setShowAllSpans((v) => !v)}
                            >
                              {showAllSpans
                                ? '收起区块'
                                : `其余 ${pageView.spans.length - 3} 个`}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div
                      ref={figureRef}
                      className="px-figure-canvas"
                      onPointerDown={onFigurePointerDown}
                      onPointerMove={onFigurePointerMove}
                      onPointerUp={onFigurePointerUp}
                    >
                      <img
                        src={pageView.image}
                        alt={`${source.title} 第 ${currentPage} 页图表`}
                        draggable={false}
                      />
                      {!imageCitation && pageView.spans.map((sp, idx) => (
                        <button
                          key={`hs-${idx}`}
                          type="button"
                          className="px-region-hotspot"
                          title={sp.text || `选取第 ${idx + 1} 个区块`}
                          aria-label={`图内区块 ${idx + 1}`}
                          style={{
                            left: `${sp.region.x * 100}%`,
                            top: `${sp.region.y * 100}%`,
                            width: `${sp.region.width * 100}%`,
                            height: `${sp.region.height * 100}%`,
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            void selectRegionOnPage(
                              {
                                resourceId: source.resourceId,
                                revision: source.revision,
                                page: currentPage,
                              },
                              sp.region,
                            );
                          }}
                        />
                      ))}
                      {regionHighlight && (
                        <div
                          ref={citationRegionRef}
                          data-testid={imageCitation?.region && !dragBox ? 'citation-region' : undefined}
                          className={imageCitation?.region && !dragBox ? 'px-region-box px-region-box--citation' : 'px-region-box'}
                          style={{
                            left: `${regionHighlight.x * 100}%`,
                            top: `${regionHighlight.y * 100}%`,
                            width: `${regionHighlight.width * 100}%`,
                            height: `${regionHighlight.height * 100}%`,
                          }}
                        />
                      )}
                    </div>
                  </div>
                )}

                {pageText && (
                  <article
                    className="px-paper-article"
                    aria-label={`第 ${currentPage} 页正文`}
                    data-fit-width={readerFitWidth ? 'true' : undefined}
                    style={{ '--reader-zoom': readerZoom } as CSSProperties}
                  >
                    {renderArticleContent()}
                  </article>
                )}

                {/* Accessible keyboard/compact sentence picker — replaces repetitive buttons */}
                {selectableSentences.length > 0 && (
                  <div className="px-paragraph-pick-bar">
                    <label htmlFor="px-sentence-picker">划选上方原文，或快速定位关键句：</label>
                    <select
                      id="px-sentence-picker"
                      aria-label="选择本页关键句"
                      className="px-select"
                      style={{ flex: '1 1 220px' }}
                      value={activeAnchor?.quote ?? ''}
                      onChange={(e) => {
                        if (e.target.value) handleSelectSentence(e.target.value);
                      }}
                    >
                      <option value="">选择一句原文以提问、辨析或摘记…</option>
                      {selectableSentences.map((s) => (
                        <option key={s} value={s}>
                          {s.length > 48 ? `${s.slice(0, 48)}…` : s}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {readerViewMode === 'continuous' &&
                  currentPage < source.pages &&
                  neighborPages[currentPage + 1] && (
                    <div className="px-continuous-page" style={{ marginTop: 22, borderBottom: 0 }}>
                      <span className="px-continuous-page__badge">第 {currentPage + 1} 页</span>
                      <article
                        className="px-paper-article"
                        data-fit-width={readerFitWidth ? 'true' : undefined}
                        style={{ '--reader-zoom': readerZoom } as CSSProperties}
                      >
                        <MarkdownText source={neighborPages[currentPage + 1]} links="desktop" />
                      </article>
                    </div>
                  )}
              </>
            )}
          </div>

          {/* Secondary side-by-side reader */}
          {dualReadEnabled && (
            <div className="px-secondary-pane" aria-label="第二篇并读面板">
              <div className="px-secondary-pane__bar">
                <select
                  aria-label="选择并读资料"
                  className="px-select"
                  style={{ flex: 1, minWidth: 0 }}
                  value={
                    secondarySource ? `${secondarySource.resourceId}@${secondarySource.revision}` : ''
                  }
                  onChange={(e) => {
                    const found = libraryDocs.find(
                      (d) => `${d.resourceId}@${d.revision}` === e.target.value,
                    );
                    if (found) {
                      void openKnownSource(found, found.resourceId === 'b' ? 5 : 1, 'secondary');
                    }
                  }}
                >
                  <option value="" disabled>
                    选择第二篇资料…
                  </option>
                  {libraryDocs.map((d) => (
                    <option key={`${d.resourceId}@${d.revision}`} value={`${d.resourceId}@${d.revision}`}>
                      {d.title}
                    </option>
                  ))}
                </select>

                {secondarySource && (
                  <div className="px-pager">
                    <button
                      type="button"
                      className="px-pager__btn"
                      disabled={secondaryPage <= 1 || secondaryPageLoading}
                      onClick={() => void goToPage(secondaryPage - 1, 'secondary')}
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span className="px-pager__num">
                      {secondaryPage}/{secondarySource.pages}
                    </span>
                    <button
                      type="button"
                      className="px-pager__btn"
                      disabled={secondaryPage >= secondarySource.pages || secondaryPageLoading}
                      onClick={() => void goToPage(secondaryPage + 1, 'secondary')}
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className="px-icon-btn"
                  aria-label="关闭并读面板"
                  onClick={() => setDualReadEnabled(false)}
                >
                  <X size={14} />
                </button>
              </div>

              <div className="px-reader__scroll" style={{ padding: 16 }}>
                {secondaryPageLoading ? (
                  <div style={{ color: 'var(--color-ink-muted)', fontSize: 13 }}>读取第二篇中…</div>
                ) : secondaryPageError ? (
                  <div className="px-error-box" style={{ margin: 0 }}>
                    {secondaryPageError}
                  </div>
                ) : secondaryPageView ? (
                  <div className="px-paper-article" style={{ fontSize: 14 }}>
                    {secondaryPageView.image && host.ocrPage && (
                      <PageOcr
                        key={JSON.stringify([conversationId, secondaryPageView.resourceId, secondaryPageView.revision, secondaryPageView.page])}
                        view={secondaryPageView}
                      />
                    )}
                    {secondaryPageView.image && (
                      <img
                        src={secondaryPageView.image}
                        alt="并读图表"
                        style={{
                          width: '100%',
                          borderRadius: 8,
                          border: '1px solid var(--desk-paper-border)',
                          marginBottom: 10,
                        }}
                      />
                    )}
                    {(secondaryPageView.text || !secondaryPageView.image || !host.ocrPage) && (
                      <MarkdownText source={secondaryPageView.text || '（无文字内容）'} links="desktop" />
                    )}
                  </div>
                ) : (
                  <div style={{ color: 'var(--color-ink-muted)', fontSize: 13 }}>
                    请在上方选择第二篇资料以并排对照。
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {readerSplitBoard && (
          <aside className="px-reader__board-aside" aria-label="同窗板书对照">
            <BlackboardPanel />
          </aside>
        )}
      </div>

      {activeAnchor && !pageError && !pageLoading && (
        <div className="px-selection-bar" role="region" aria-label="选段操作">
          <span className="px-selection-bar__quote" title={activeAnchor.quote || '图像区域定位'}>
            第 {activeAnchor.page} 页{activeAnchor.region ? '框选' : '选段'}：
            {activeAnchor.quote ? `「${activeAnchor.quote}」` : '图像区域定位'}
          </span>
          <div className="px-selection-bar__actions">
            <button
              type="button"
              className="px-btn px-btn--primary"
              onClick={() => {
                const textarea = document.querySelector<HTMLTextAreaElement>(
                  'textarea[aria-label="输入问题或自己的判断"], textarea[aria-label="沉浸课堂提问输入"]',
                );
                textarea?.focus();
              }}
            >
              <MessageSquarePlus size={13} />
              <span>问小Z</span>
            </button>
            <button
              type="button"
              className="px-btn"
              onClick={() => {
                createDialectica(
                  activeAnchor.quote || `第 ${activeAnchor.page} 页框选区域`,
                  activeAnchor,
                  'excerpt',
                );
              }}
            >
              <Scale size={13} />
              <span>记入辨析</span>
            </button>
            <button
              type="button"
              className="px-btn"
              onClick={() => {
                addLocalNote(
                  activeAnchor.quote || `第 ${activeAnchor.page} 页图像区域标记`,
                  activeAnchor,
                );
                setNoteSavedTick(true);
                setTimeout(() => setNoteSavedTick(false), 1500);
              }}
            >
              <NotebookPen size={13} />
              <span>{noteSavedTick ? '已记入手稿' : '摘录笔记'}</span>
            </button>
            {activeAnchor.quote && (
              <button
                type="button"
                className="px-btn"
                onClick={() => {
                  addReaderHighlight(activeAnchor);
                  setHighlightTick(true);
                  setTimeout(() => setHighlightTick(false), 1500);
                }}
              >
                <Highlighter size={13} />
                <span>{highlightTick ? '已高亮' : '高亮'}</span>
              </button>
            )}
            <button type="button" className="px-btn" onClick={() => setSelectedAnchor(null)}>
              取消
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
