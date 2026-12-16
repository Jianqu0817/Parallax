import { currentStance, quickStances, type QuickStance } from './quickStances.ts';
import { turnWorkbench } from './workbenchView.ts';
import { createStore, type StoreApi } from 'zustand';
import type { AgentChange, AgentEffect, AgentWorkspace } from '../../../contracts/agent.ts';
import type {
  Access,
  Activity,
  Anchor,
  AssessmentRequest,
  ExitPolicy,
  Help,
  Scope,
  SourceInfo,
  Turn,
  WorkbenchHost,
} from '../../../contracts/v0.ts';
import type {
  DocumentInfo,
  PageRef,
  PageView,
  PaperCard,
  Region,
  SearchResult,
  SourceRef,
} from '../../../contracts/v02.ts';
import type {
  Ability,
  AbilityRecord,
  AssessmentJudgment,
  Coaching,
  ReturnPoint,
  RouteAction,
  RouteSnapshot,
} from '../../../contracts/v03.ts';
import type {
  Question,
  ResearchAction,
  ResearchRequest,
  ResearchSnapshot,
} from '../../../contracts/v04.ts';
import type {
  MemoryAction,
  MemorySnapshot,
} from '../../../contracts/v05.ts';
import {
  applyTurnEvent,
  createTurnRecord,
  failTurnRecord,
  markApprovalDecision,
  type TurnRecord,
} from '../host/eventReducer.ts';
import type {
  ConversationEdit,
  ConversationItem,
  DialecticaEntry,
  LocalNote,
  Space,
  SpaceEdit,
  WorkspaceState,
} from '../../../contracts/rc2.ts';
import { playTaskDoneSound } from '../brand/soundEngine.ts';
import {
  IMMERSIVE_FRAMING_VERSION,
  loadPreferences,
  updateStoredPreferences,
  type FontScaleId,
  type ImmersiveFraming,
  type LayoutPreset,
  type PaletteId,
  type SceneId,
  type ThemeMode,
  type XiaoZMode,
} from './preferences.ts';

export type SettingsPage = 'general' | 'model' | 'voice' | 'classroom' | 'workspace' | 'data' | 'about';
export type DisplayMode = 'focus' | 'immersive' | 'research';
export type { FontScaleId, ImmersiveFraming, LayoutPreset, PaletteId, ThemeMode, XiaoZMode };
export type { SceneId };
export type WorkspaceTab = 'library' | 'reader' | 'roadmap' | 'research' | 'memory' | 'board' | 'dialectica' | 'notes';
export type ImmersiveTab = WorkspaceTab | 'transcript';

let splashPlayedInRuntime = false;

export function resetSplashGuardForTests(): void {
  splashPlayedInRuntime = false;
}

export function docKeyOf(resourceId: string, revision: string): string {
  return `${resourceId}@${revision}`;
}

export function docPageKeyOf(resourceId: string, revision: string, page: number): string {
  return `${resourceId}@${revision}#${page}`;
}

export type SourceMeta = SourceInfo;

export function findSource(state: WorkbenchState, ref: SourceRef) {
  const matches = (doc: SourceInfo) => doc.resourceId === ref.resourceId && doc.revision === ref.revision;
  return state.libraryDocs.find(matches) ?? state.boundSources.find(matches) ?? state.openTabs.find(matches)
    ?? (state.source && matches(state.source) ? state.source : undefined)
    ?? (state.secondarySource && matches(state.secondarySource) ? state.secondarySource : undefined);
}

function workspaceError(error: unknown, fallback: string) {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || fallback
    : fallback;
}

export interface TurnAssessmentState {
  status: 'loading' | 'completed' | 'failed';
  request: AssessmentRequest;
  report?: string;
  judgment?: AssessmentJudgment;
  error?: string;
  updatedAt: number;
}

export interface ReadingBookmark {
  resourceId: string;
  revision: string;
  title: string;
  page: number;
  scrollTop: number;
  quote?: string;
}

export interface BoardBlockState {
  blockId: string;
  markdown: string;
  turnId: string;
  updatedAt: number;
}

export type { LocalNote };

export interface ReaderHighlight {
  id: string;
  resourceId: string;
  revision: string;
  page: number;
  quote: string;
  note?: string;
  createdAt: number;
}

export type { DialecticaEntry };
export type DialecticaEvidence = DialecticaEntry['supportingEvidence'][number];
export type DialecticaRevision = DialecticaEntry['revisions'][number];

export interface ConversationEntry {
  conversationId: string;
  title: string;
  scope: Scope;
  updatedAt: string;
  preview: string;
  sourceTitle?: string;
}

export interface WorkbenchOptions {
  isDemoMode?: boolean;
  initialConversations?: ConversationEntry[];
  initialConversationId?: string;
  initialScope?: Scope;
}

export interface SessionSnapshot {
  source: SourceMeta | null;
  secondarySource: SourceMeta | null;
  dualReadEnabled: boolean;
  openTabs: SourceMeta[];
  pageByDoc: Record<string, number>;
  scrollByDocPage: Record<string, number>;
  currentPage: number;
  secondaryPage: number;
  pageText: string;
  pageView: PageView | null;
  secondaryPageView: PageView | null;
  scrollByPage: Record<number, number>;
  selectedAnchor: Anchor | null;
  highlightedQuote: string | null;
  readingBookmark: ReadingBookmark | null;
  returnBookmark: ReadingBookmark | null;
  localNotes: LocalNote[];
  readerHighlights: ReaderHighlight[];
  dialecticaItems: DialecticaEntry[];
  activeDialecticaId: string | null;
  draftText: string;
  activity: Activity;
  customInstruction: string;
  helpCeiling?: Help;
  composerAction: Turn['action'];
  selectedCompareSources: SourceRef[];
  disableAutoRetrieval: boolean;
  assessmentsByTurn: Record<string, TurnAssessmentState>;
  assessmentEditorTurnId: string | null;
  searchQuery: string;
  searchResult: SearchResult | null;
  activePaperCard: PaperCard | null;
  workspaceTab?: WorkspaceTab;
}

function emptySessionSnapshot(): SessionSnapshot {
  return {
    source: null,
    secondarySource: null,
    dualReadEnabled: false,
    openTabs: [],
    pageByDoc: {},
    scrollByDocPage: {},
    currentPage: 1,
    secondaryPage: 1,
    pageText: '',
    pageView: null,
    secondaryPageView: null,
    scrollByPage: {},
    selectedAnchor: null,
    highlightedQuote: null,
    readingBookmark: null,
    returnBookmark: null,
    localNotes: [],
    readerHighlights: [],
    dialecticaItems: [],
    activeDialecticaId: null,
    workspaceTab: 'reader',
    draftText: '',
    activity: 'auto',
    customInstruction: '',
    helpCeiling: undefined,
    composerAction: 'ask',
    selectedCompareSources: [],
    disableAutoRetrieval: false,
    assessmentsByTurn: {},
    assessmentEditorTurnId: null,
    searchQuery: '',
    searchResult: null,
    activePaperCard: null,
  };
}

export interface WorkbenchState {
  host: WorkbenchHost;
  isDemoMode: boolean;

  // RC2 Workspace persistence & spaces
  workspaceHydratedId: string | null;
  workspaceSaveStatus: 'idle' | 'saving' | 'saved' | 'error' | 'unsupported';
  workspaceSavedAt: string | null;
  workspaceSaveError: string | null;
  spaces: Space[];
  navigation: ConversationItem[];
  navigationBusy: boolean;
  focusedNoteId: string | null;
  spacesLoaded: boolean;
  spacesError: string | null;
  settingsPage: SettingsPage | null;
  agentWorkspace: AgentWorkspace | null;
  agentBusy: boolean;
  agentError: string | null;
  updateAgentWorkspace: (action?: AgentChange) => Promise<void>;
  disableAutoRetrieval: boolean;

  // Layout & appearance (preserved across mode switches)
  displayMode: DisplayMode;
  theme: ThemeMode;
  palette: PaletteId;
  fontScale: FontScaleId;
  reducedMotion: boolean;
  soundEnabled: boolean;
  splashEnabled: boolean;
  splashActive: boolean;
  splashMode: 'full' | 'short' | null;
  scene: SceneId;
  sidebarCollapsed: boolean;
  splitRatio: number;
  layoutPreset: LayoutPreset;
  workspaceTab: WorkspaceTab;
  immersiveTab: ImmersiveTab;
  immersiveFraming: ImmersiveFraming;
  closeup: boolean;
  soloCleanView: boolean;
  customSpaces: Scope[];

  // XiaoZ floating/docked/hidden preference in workbench mode
  xiaoZMode: XiaoZMode;
  xiaoZPos: { x: number; y: number } | null;
  xiaoZScale: number;
  readingCompanionForm: 'avatar' | 'half';

  // Session & host state
  conversationId: string;
  scope: Scope;
  access: Access;
  accessNotice: string | null;
  openingConversation: boolean;
  openError: string | null;
  conversations: ConversationEntry[];
  sessionsById: Record<string, SessionSnapshot>;
  boundSources: SourceInfo[];
  modelInfo: { currentModelId: string | null; displayName: string } | null;

  // v0.2 Library, cross-paper search & cards
  libraryDocs: DocumentInfo[];
  libraryLoaded: boolean;
  libraryLoading: boolean;
  libraryError: string | null;
  searchQuery: string;
  searchLoading: boolean;
  searchError: string | null;
  searchResult: SearchResult | null;
  selectedCompareSources: SourceRef[];
  activePaperCard: PaperCard | null;
  cardLoading: boolean;
  cardError: string | null;

  // v0.3 Learning Route, Branching & Cognitive Evidence
  routeSnapshot: RouteSnapshot | null;
  routeLoading: boolean;
  routeError: string | null;
  coachingHint: Coaching | null;
  abilityFilter: Ability | 'all';
  dueOnlyFilter: boolean;
  filteredAbilities: AbilityRecord[];

  // v0.4 Research Questions, Background Tasks & Experiments
  researchSnapshot: ResearchSnapshot | null;
  researchLoading: boolean;
  researchError: string | null;
  backgroundExitPolicy: ExitPolicy;

  // v0.5 Aufheben Memory Center, Scope Isolation & External Diffs
  memorySnapshot: MemorySnapshot | null;
  memoryQuery: string;
  memoryLoading: boolean;
  memoryError: string | null;
  memoryNotice: string | null;

  // Turns, assessment & board
  turns: TurnRecord[];
  activeTurnId: string | null;
  assessmentsByTurn: Record<string, TurnAssessmentState>;
  assessmentEditorTurnId: string | null;
  boardBlocks: Record<string, BoardBlockState>;
  boardOrder: string[];
  highlightedBlockId: string | null;

  // Reading & quiet-read state (Primary + Secondary dual read)
  source: SourceMeta | null;
  openTabs: SourceMeta[];
  pageByDoc: Record<string, number>;
  scrollByDocPage: Record<string, number>;
  currentPage: number;
  pageText: string;
  pageView: PageView | null;
  pageLoading: boolean;
  pageError: string | null;
  secondarySource: SourceMeta | null;
  secondaryPage: number;
  secondaryPageView: PageView | null;
  secondaryPageLoading: boolean;
  secondaryPageError: string | null;
  dualReadEnabled: boolean;
  readerZoom: number;
  readerFitWidth: boolean;
  readerViewMode: 'paged' | 'continuous';
  readerSplitBoard: boolean;
  // A citation is a viewing position, never a selection for the next question.
  imageCitation: Anchor | null;
  readerHighlights: ReaderHighlight[];
  scrollByPage: Record<number, number>;
  selectedAnchor: Anchor | null;
  highlightedQuote: string | null;
  readingBookmark: ReadingBookmark | null;
  returnBookmark: ReadingBookmark | null;
  localNotes: LocalNote[];

  // Dialectica
  dialecticaItems: DialecticaEntry[];
  activeDialecticaId: string | null;

  // Composer
  draftText: string;
  activity: Activity;
  customInstruction: string;
  helpCeiling?: Help;
  composerAction: Turn['action'];
  plainEnterSubmit: boolean;

  // Actions
  setDisplayMode: (mode: DisplayMode) => void;
  setTheme: (theme: ThemeMode) => void;
  setPalette: (palette: PaletteId) => void;
  setFontScale: (scale: FontScaleId) => void;
  setReducedMotion: (reduced: boolean) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setSplashEnabled: (enabled: boolean) => void;
  dismissSplash: () => void;
  replaySplash: (mode: 'full' | 'short') => void;
  setScene: (scene: SceneId) => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSplitRatio: (ratio: number) => void;
  applyLayoutPreset: (preset: LayoutPreset) => void;
  setWorkspaceTab: (tab: WorkspaceTab) => void;
  setImmersiveTab: (tab: ImmersiveTab) => void;
  setImmersiveFraming: (framing: ImmersiveFraming) => void;
  setCloseup: (closeup: boolean) => void;
  setSoloCleanView: (solo: boolean) => void;
  addCustomSpace: (scope: Scope) => Promise<void>;
  refreshSpaces: () => Promise<void>;
  mutateConversation: (edit: ConversationEdit) => Promise<boolean>;
  openSpace: (
    scope: Scope,
    tab?: 'notes' | 'research' | 'library' | 'memory' | 'reader',
    conversationId?: string,
    source?: SourceInfo,
    noteId?: string,
  ) => Promise<void>;
  mutateSpace: (edit: SpaceEdit) => Promise<Space | null>;
  setSettingsPage: (page: SettingsPage | null) => void;
  refreshModelInfo: () => Promise<void>;
  setDisableAutoRetrieval: (disable: boolean) => void;
  flushWorkspaceSave: (targetConversationId?: string, opts?: { throwOnError?: boolean }) => Promise<void>;
  disposeStore: () => void;
  setXiaoZMode: (mode: XiaoZMode) => void;
  setXiaoZPos: (pos: { x: number; y: number } | null) => void;
  setXiaoZScale: (scale: number) => void;
  setReadingCompanionForm: (form: 'avatar' | 'half') => void;
  resetXiaoZLayout: () => void;

  setDraftText: (text: string) => void;
  setActivity: (activity: Activity) => void;
  setCustomInstruction: (instruction: string) => void;
  setHelpCeiling: (ceiling: Help | undefined) => void;
  setComposerAction: (action: Turn['action']) => void;
  applyQuickStance: (stance: QuickStance) => void;
  setPlainEnterSubmit: (plain: boolean) => void;

  openConversation: (scope: Scope, conversationId?: string, title?: string) => Promise<void>;
  startNewConversation: (targetScope?: Scope) => Promise<void>;
  requestAccess: (requested: Access) => Promise<void>;
  clearAccessNotice: () => void;

  pickAndOpenSource: (initialPage?: number) => Promise<void>;
  openKnownSource: (meta: SourceMeta, page?: number, slot?: 'primary' | 'secondary') => Promise<void>;
  closeDocTab: (resourceId: string, revision: string) => void;
  setDualReadEnabled: (enabled: boolean) => void;
  setReaderZoom: (zoom: number) => void;
  setReaderFitWidth: (fit: boolean) => void;
  setReaderViewMode: (mode: 'paged' | 'continuous') => void;
  setReaderSplitBoard: (split: boolean) => void;
  addReaderHighlight: (anchor: Anchor, note?: string) => void;
  removeReaderHighlight: (id: string) => void;
  goToPage: (page: number, slot?: 'primary' | 'secondary') => Promise<void>;
  selectRegionOnPage: (ref: PageRef, region: Region) => Promise<Anchor | null>;
  savePageScroll: (page: number, scrollTop: number) => void;
  setSelectedAnchor: (anchor: Anchor | null) => void;
  jumpToCitation: (anchor: Anchor) => Promise<void>;
  returnToBookmark: () => Promise<void>;
  addLocalNote: (text: string, anchor?: Anchor | null) => void;
  markNoteSavedToMemory: (noteId: string) => void;

  refreshLibrary: () => Promise<void>;
  importLibrarySources: (mode: 'files' | 'directory' | 'refresh', grant?: 'conversation' | 'project' | 'domain') => Promise<void>;
  revokeLibrarySource: (resourceId: string) => Promise<void>;
  setSearchQuery: (query: string) => void;
  toggleCompareSource: (ref: SourceRef) => void;
  runLibrarySearch: (query?: string, sources?: SourceRef[]) => Promise<void>;
  performPaperCardAction: (source: SourceRef, action: 'read' | 'initial' | 'deep' | 'correct' | 'verify', correction?: string) => Promise<void>;

  submitTurn: (overrides?: Partial<Pick<Turn, 'text' | 'activity' | 'action' | 'selection' | 'customInstruction' | 'helpCeiling' | 'sources' | 'intent' | 'ownReasoning' | 'recall' | 'materialPrompt'>>) => Promise<TurnRecord | null>;
  cancelActiveTurn: () => Promise<void>;
  decideApproval: (turnId: string, requestId: string, allow: boolean) => Promise<void>;

  openAssessmentEditor: (turnId: string | null) => void;
  requestAssessment: (request: AssessmentRequest) => Promise<void>;

  refreshRoute: () => Promise<void>;
  dispatchRouteAction: (action: RouteAction) => Promise<void>;
  branchToShortLesson: (title: string) => Promise<void>;
  refreshAbilities: (ability?: Ability | 'all', dueOnly?: boolean) => Promise<void>;
  fetchCoaching: (turn: Turn) => Promise<void>;

  refreshResearch: () => Promise<void>;
  saveResearchQuestion: (original: string, questionId?: string) => Promise<Question | null>;
  startResearchTask: (request: ResearchRequest) => Promise<void>;
  controlResearchTask: (taskId: string, action: ResearchAction) => Promise<void>;
  setBackgroundExitPolicy: (policy: ExitPolicy) => Promise<void>;

  refreshMemory: (query?: string) => Promise<void>;
  setMemoryQuery: (query: string) => void;
  dispatchMemoryAction: (action: MemoryAction) => Promise<void>;
  clearMemoryNotice: () => void;

  createDialectica: (claim: string, anchor?: Anchor | null, origin?: DialecticaEntry['origin']) => string;
  setActiveDialectica: (id: string | null) => void;
  runDialecticaCompare: (id: string) => Promise<void>;
  addDialecticaRevision: (id: string, text: string, note: string) => void;
  setDialecticaStatus: (id: string, status: DialecticaEntry['status']) => void;
}

// 旧记录和摘录笔记没有来源字段。仅原样引用选段或旧版自动生成的框选标记可认作摘录。
export function dialecticaOrigin(entry: Pick<DialecticaEntry, 'origin' | 'originalClaim' | 'relatedAnchor'>) {
  if (entry.origin) return entry.origin;
  const anchor = entry.relatedAnchor;
  if (!anchor) return 'student';
  const claim = entry.originalClaim.trim();
  if (anchor.quote.trim()) return claim === anchor.quote.trim() ? 'excerpt' : 'student';
  return claim === `第 ${anchor.page} 页框选区域` || claim === `第 ${anchor.page} 页图像区域标记`
    ? 'excerpt' : 'student';
}

const VALID_WORKSPACE_TABS = new Set<WorkspaceTab>([
  'library',
  'reader',
  'roadmap',
  'research',
  'memory',
  'board',
  'dialectica',
  'notes',
]);

function isValidWorkspaceTab(value: unknown): value is WorkspaceTab {
  return typeof value === 'string' && VALID_WORKSPACE_TABS.has(value as WorkspaceTab);
}

function hasWorkspaceKeys(ws: WorkspaceState | null | undefined): ws is WorkspaceState {
  return !!ws && typeof ws === 'object' && Object.keys(ws).length > 0;
}

function sameScope(a: Scope, b: Scope) {
  return a.kind === b.kind && (a.kind === 'free' || (b.kind !== 'free' && a.id === b.id));
}

function conversationEntries(items: ConversationItem[], spaces: Space[], previous: ConversationEntry[]) {
  const oldEntries = new Map(previous.map((entry) => [entry.conversationId, entry]));
  const visible: ConversationEntry[] = [];
  for (const { conversationId, scope, preview, deleted } of items) {
    const space = scope.kind === 'free' ? undefined : spaces.find((item) => sameScope(scope, item));
    if (deleted || space?.deleted || space?.archived) continue;
    const defaultTitle = scope.kind === 'free' ? '新的自由对话' : `${space?.name ?? scope.id} · 新对话`;
    visible.push({
      conversationId,
      scope,
      preview,
      title: !preview || preview === '新对话' ? defaultTitle : preview.slice(0, 24),
      updatedAt: oldEntries.get(conversationId)?.updatedAt ?? '',
    });
  }
  return visible;
}

// Recheck saved reading state against the current host grants. Moving a
// conversation preserves its drafts and notes, not the old space's permissions.
function permittedReading(state: SessionSnapshot, docs: DocumentInfo[]) {
  const keys = new Set(docs.map((doc) => docKeyOf(doc.resourceId, doc.revision)));
  const allowed = (ref: SourceRef) => keys.has(docKeyOf(ref.resourceId, ref.revision));
  const retain = <T extends SourceRef>(ref: T | null) => ref && allowed(ref) ? ref : null;
  const source = retain(state.source);
  const secondarySource = retain(state.secondarySource);
  return {
    source,
    secondarySource,
    dualReadEnabled: !!secondarySource && state.dualReadEnabled,
    openTabs: state.openTabs.filter(allowed),
    selectedAnchor: retain(state.selectedAnchor),
    selectedCompareSources: state.selectedCompareSources.filter(allowed),
    readingBookmark: retain(state.readingBookmark),
    returnBookmark: retain(state.returnBookmark),
    activePaperCard: retain(state.activePaperCard),
    readerHighlights: state.readerHighlights.filter(allowed),
    searchResult: state.searchResult && state.searchResult.evidence.every((item) => allowed(item.anchor))
      ? state.searchResult : null,
    ...(!source && { pageView: null, pageText: '', highlightedQuote: null, imageCitation: null, pageLoading: false }),
    ...(!secondarySource && { secondaryPageView: null, secondaryPageLoading: false }),
  };
}

export function createWorkbenchStore(
  host: WorkbenchHost,
  options?: WorkbenchOptions,
): StoreApi<WorkbenchState> {
  const prefs = loadPreferences();
  const initialConversations = options?.initialConversations ?? [];
  const initialId = options?.initialConversationId ?? initialConversations[0]?.conversationId ?? 'demo-01';
  const initialScope = options?.initialScope ?? initialConversations[0]?.scope ?? { kind: 'free' };

  const shouldShowSplash =
    typeof window !== 'undefined' && prefs.splashEnabled && !splashPlayedInRuntime;
  const initialSplashMode: 'full' | 'short' | null = shouldShowSplash
    ? prefs.hasSeenFirstLaunch
      ? 'short'
      : 'full'
    : null;

  const PRESET_SPLIT: Record<LayoutPreset, number> = {
    balanced: 0.56,
    reading: 0.68,
    discussion: 0.40,
    experiment: 0.62,
  };

  const initialWorkspaceKey =
    initialScope.kind === 'free' ? 'free' : `${initialScope.kind}:${initialScope.id}`;
  const initialPreset = prefs.layoutPresetsByWorkspace[initialWorkspaceKey] ?? 'balanced';

  let openGeneration = 0;
  let directoryGeneration = 0;
  let agentGeneration = 0;
  let agentRefreshPending = false;
  let dirtyConvId: string | null = null;
  const dirtyKeys = new Set<keyof WorkspaceState>();
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let inflightSave: Promise<void> | null = null;

  function buildWorkspacePatch(
    snap: Pick<
      WorkbenchState,
      | 'draftText'
      | 'activity'
      | 'customInstruction'
      | 'helpCeiling'
      | 'composerAction'
      | 'selectedCompareSources'
      | 'disableAutoRetrieval'
      | 'source'
      | 'secondarySource'
      | 'dualReadEnabled'
      | 'openTabs'
      | 'pageByDoc'
      | 'scrollByDocPage'
      | 'currentPage'
      | 'secondaryPage'
      | 'selectedAnchor'
      | 'readingBookmark'
      | 'returnBookmark'
      | 'localNotes'
      | 'readerHighlights'
      | 'dialecticaItems'
      | 'activeDialecticaId'
    > & { workspaceTab?: WorkspaceTab },
    keys: Iterable<keyof WorkspaceState>,
  ): WorkspaceState {
    const patch: WorkspaceState = {};
    for (const k of keys) {
      switch (k) {
        case 'draftText':
          patch.draftText = snap.draftText;
          break;
        case 'activity':
          patch.activity = snap.activity;
          break;
        case 'customInstruction':
          patch.customInstruction = snap.customInstruction;
          break;
        case 'helpCeiling':
          patch.helpCeiling = snap.helpCeiling ?? null;
          break;
        case 'composerAction':
          patch.composerAction = snap.composerAction;
          break;
        case 'selectedCompareSources':
          patch.selectedCompareSources = snap.selectedCompareSources;
          break;
        case 'disableAutoRetrieval':
          patch.disableAutoRetrieval = snap.disableAutoRetrieval;
          break;
        case 'source':
          patch.source = snap.source ?? null;
          break;
        case 'secondarySource':
          patch.secondarySource = snap.secondarySource ?? null;
          break;
        case 'dualReadEnabled':
          patch.dualReadEnabled = snap.dualReadEnabled;
          break;
        case 'openTabs':
          patch.openTabs = snap.openTabs;
          break;
        case 'pageByDoc':
          patch.pageByDoc = snap.pageByDoc;
          break;
        case 'scrollByDocPage':
          patch.scrollByDocPage = snap.scrollByDocPage;
          break;
        case 'currentPage':
          patch.currentPage = snap.currentPage;
          break;
        case 'secondaryPage':
          patch.secondaryPage = snap.secondaryPage;
          break;
        case 'selectedAnchor':
          patch.selectedAnchor = snap.selectedAnchor ?? null;
          break;
        case 'readingBookmark':
          patch.readingBookmark = snap.readingBookmark ?? null;
          break;
        case 'returnBookmark':
          patch.returnBookmark = snap.returnBookmark ?? null;
          break;
        case 'localNotes':
          patch.localNotes = snap.localNotes;
          break;
        case 'readerHighlights':
          patch.readerHighlights = snap.readerHighlights;
          break;
        case 'dialecticaItems':
          patch.dialecticaItems = snap.dialecticaItems;
          break;
        case 'activeDialecticaId':
          patch.activeDialecticaId = snap.activeDialecticaId ?? null;
          break;
        case 'workspaceTab':
          patch.workspaceTab = snap.workspaceTab;
          break;
      }
    }
    return patch;
  }

  let storeApi!: StoreApi<WorkbenchState>;

  const markWorkspaceDirty = (keys: (keyof WorkspaceState)[], immediate = false) => {
    const state = storeApi.getState();
    if (!state.host.saveWorkspace) return;
    if (state.workspaceHydratedId !== state.conversationId) return;
    if (dirtyConvId && dirtyConvId !== state.conversationId) {
      dirtyKeys.clear();
    }
    dirtyConvId = state.conversationId;
    for (const key of keys) dirtyKeys.add(key);
    storeApi.setState({ workspaceSaveStatus: 'saving', workspaceSaveError: null });
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
    }
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void state.flushWorkspaceSave(dirtyConvId ?? undefined);
    }, immediate ? 60 : 320);
  };

  async function flushBeforeNavigation() {
    // A debounce may already be saving when the user switches. Include edits made
    // during that write, and leave failed edits in the original conversation.
    while (inflightSave || dirtyKeys.size) {
      await storeApi.getState().flushWorkspaceSave(undefined, { throwOnError: true });
    }
  }

  async function leaveRemovedConversation() {
    const state = storeApi.getState();
    const next = state.conversations.find((item) =>
      item.conversationId !== state.conversationId && sameScope(item.scope, state.scope),
    ) ?? state.conversations.find((item) =>
      item.conversationId !== state.conversationId && item.scope.kind === 'free',
    );
    await state.openConversation(next?.scope ?? { kind: 'free' }, next?.conversationId);
  }

  function sourceFor(ref: PageRef) {
    return findSource(storeApi.getState(), ref)
      ?? { resourceId: ref.resourceId, revision: ref.revision, title: ref.resourceId, pages: ref.page };
  }

  async function restorePoint(point: ReturnPoint, keepDraft = false) {
    const state = storeApi.getState();
    const { page, scrollTop } = point;
    if (page) {
      storeApi.setState({
        scrollByPage: { ...state.scrollByPage, [page.page]: scrollTop },
        scrollByDocPage: {
          ...state.scrollByDocPage,
          [docPageKeyOf(page.resourceId, page.revision, page.page)]: scrollTop,
        },
      });
      markWorkspaceDirty(['scrollByDocPage'], true);
    }
    const reading = page && state.openKnownSource(sourceFor(page), page.page);
    if (keepDraft) state.setSelectedAnchor(state.selectedAnchor);
    else {
      storeApi.setState({
        draftText: point.draft,
        activity: point.activity,
        customInstruction: point.customInstruction ?? '',
        helpCeiling: point.helpCeiling,
        selectedAnchor: point.selection ?? null,
        highlightedQuote: point.selection?.quote ?? null,
      });
      markWorkspaceDirty(['draftText', 'activity', 'customInstruction', 'helpCeiling', 'selectedAnchor'], true);
    }
    await reading;
  }

  // Only the live stream calls this. Reopening a chat hydrates saved state instead.
  async function applyAgentEffect(effect: AgentEffect, turn: Turn) {
    const state = storeApi.getState();
    const { note, dialectica, reader, restored, refresh = [] } = effect;
    const showTab = (tab: WorkspaceTab) => {
      state.setWorkspaceTab(tab);
      state.setImmersiveTab(tab);
    };
    if (note && !state.localNotes.some(item => item.id === note.id)) {
      storeApi.setState({ localNotes: [note, ...state.localNotes], focusedNoteId: note.id });
      markWorkspaceDirty(['localNotes'], true);
      showTab('notes');
    }
    if (dialectica && !state.dialecticaItems.some(item => item.id === dialectica.id)) {
      storeApi.setState({
        dialecticaItems: [dialectica, ...state.dialecticaItems],
        activeDialecticaId: dialectica.id,
      });
      markWorkspaceDirty(['dialecticaItems', 'activeDialecticaId'], true);
      showTab('dialectica');
    }
    await Promise.all([
      refresh.includes('spaces') && state.refreshSpaces(),
      refresh.includes('library') && state.refreshLibrary(),
      refresh.includes('route') && state.refreshRoute(),
      refresh.includes('research') && state.refreshResearch(),
      refresh.includes('memory') && state.refreshMemory(),
      (refresh.includes('files') || refresh.includes('tasks')) && state.updateAgentWorkspace(),
    ]);
    const current = storeApi.getState();
    if (current.conversationId !== turn.conversationId || current.activeTurnId !== turn.turnId) return;
    if (restored) await restorePoint(restored, !!current.draftText);
    else if (reader) {
      const { primary, secondary } = reader;
      if (!secondary && current.dualReadEnabled) current.setDualReadEnabled(false);
      const left = current.openKnownSource(sourceFor(primary), primary.page);
      const right = secondary && current.openKnownSource(sourceFor(secondary), secondary.page, 'secondary');
      if (current.draftText && current.selectedAnchor) current.setSelectedAnchor(current.selectedAnchor);
      await Promise.all([left, right]);
    }
  }

  storeApi = createStore<WorkbenchState>((set, get) => ({
    host,
    isDemoMode: options?.isDemoMode ?? false,

    workspaceHydratedId: null,
    workspaceSaveStatus: host.saveWorkspace ? 'idle' : 'unsupported',
    workspaceSavedAt: null,
    workspaceSaveError: null,
    spaces: [],
    navigation: [],
    navigationBusy: false,
    focusedNoteId: null,
    spacesLoaded: false,
    spacesError: null,
    settingsPage: null,
    agentWorkspace: null,
    agentBusy: false,
    agentError: null,
    async updateAgentWorkspace(action) {
      const { host, conversationId, agentBusy, agentWorkspace } = get();
      if (!host.agentWorkspace || !host.changeAgentWorkspace) return;
      // A job can finish while a settings change is still waiting for its own snapshot.
      if (agentBusy) {
        if (!action) agentRefreshPending = true;
        return;
      }
      agentRefreshPending = false;
      const generation = ++agentGeneration;
      if (action) set({ agentBusy: true, agentError: null });
      try {
        const workspace = action
          ? await host.changeAgentWorkspace(conversationId, action)
          : await host.agentWorkspace(conversationId);
        if (generation !== agentGeneration || conversationId !== get().conversationId) return;
        set({ agentWorkspace: workspace, agentBusy: false, agentError: null });
        const synced = workspace.jobs.some(job => job.kind === 'sync' && job.status === 'completed'
          && !agentWorkspace?.jobs.some(old => old.id === job.id && old.status === 'completed'));
        if (synced && agentWorkspace) await Promise.all([get().refreshLibrary(), get().refreshSpaces()]);
      } catch (error) {
        if (generation !== agentGeneration || conversationId !== get().conversationId) return;
        set({ agentBusy: false, agentError: workspaceError(error, '无法更新工作区。') });
      } finally {
        if (agentRefreshPending && generation === agentGeneration && conversationId === get().conversationId) {
          void get().updateAgentWorkspace();
        }
      }
    },
    disableAutoRetrieval: false,

    displayMode: 'focus',
    theme: prefs.theme,
    palette: prefs.palette,
    fontScale: prefs.fontScale,
    reducedMotion: prefs.reducedMotion,
    soundEnabled: prefs.soundEnabled,
    splashEnabled: prefs.splashEnabled,
    splashActive: shouldShowSplash,
    splashMode: initialSplashMode,
    scene: prefs.scene,
    sidebarCollapsed: false,
    splitRatio: PRESET_SPLIT[initialPreset],
    layoutPreset: initialPreset,
    workspaceTab: 'reader',
    immersiveTab: 'board',
    immersiveFraming: prefs.immersiveFraming,
    closeup: prefs.immersiveFraming === 'half',
    soloCleanView: false,
    customSpaces: prefs.customSpaces,

    xiaoZMode: prefs.xiaoZMode,
    xiaoZPos: prefs.xiaoZPos,
    xiaoZScale: prefs.xiaoZScale,
    readingCompanionForm: 'avatar',

    conversationId: initialId,
    scope: initialScope,
    access: 'autonomous',
    accessNotice: null,
    openingConversation: false,
    openError: null,
    conversations: initialConversations,
    sessionsById: {},
    boundSources: [],
    modelInfo: null,

    libraryDocs: [],
    libraryLoaded: false,
    libraryLoading: false,
    libraryError: null,
    searchQuery: '',
    searchLoading: false,
    searchError: null,
    searchResult: null,
    selectedCompareSources: [],
    activePaperCard: null,
    cardLoading: false,
    cardError: null,

    routeSnapshot: null,
    routeLoading: false,
    routeError: null,
    coachingHint: null,
    abilityFilter: 'all',
    dueOnlyFilter: false,
    filteredAbilities: [],

    researchSnapshot: null,
    researchLoading: false,
    researchError: null,
    backgroundExitPolicy: 'ask',

    memorySnapshot: null,
    memoryQuery: '',
    memoryLoading: false,
    memoryError: null,
    memoryNotice: null,

    turns: [],
    activeTurnId: null,
    assessmentsByTurn: {},
    assessmentEditorTurnId: null,
    boardBlocks: {},
    boardOrder: [],
    highlightedBlockId: null,

    source: null,
    openTabs: [],
    pageByDoc: {},
    scrollByDocPage: {},
    currentPage: 1,
    pageText: '',
    pageView: null,
    pageLoading: false,
    pageError: null,
    secondarySource: null,
    secondaryPage: 1,
    secondaryPageView: null,
    secondaryPageLoading: false,
    secondaryPageError: null,
    dualReadEnabled: false,
    readerZoom: 1,
    readerFitWidth: false,
    readerViewMode: 'paged',
    readerSplitBoard: false,
    imageCitation: null,
    readerHighlights: [],
    scrollByPage: {},
    selectedAnchor: null,
    highlightedQuote: null,
    readingBookmark: null,
    returnBookmark: null,
    localNotes: [],

    dialecticaItems: [],
    activeDialecticaId: null,

    draftText: '',
    activity: 'auto',
    customInstruction: '',
    helpCeiling: undefined,
    composerAction: 'ask',
    plainEnterSubmit: true,

    setDisplayMode: (mode) =>
      set((state) => ({
        displayMode: mode,
        soloCleanView: mode === 'immersive' ? state.soloCleanView : false,
        workspaceTab:
          mode !== 'immersive' && state.immersiveTab === 'dialectica'
            ? 'dialectica'
            : mode !== 'immersive' && state.immersiveTab === 'board'
              ? state.workspaceTab
              : state.workspaceTab,
      })),

    setTheme: (theme) => {
      updateStoredPreferences({ theme });
      set({ theme });
    },
    setPalette: (palette) => {
      updateStoredPreferences({ palette });
      set({ palette });
    },
    setFontScale: (fontScale) => {
      updateStoredPreferences({ fontScale });
      set({ fontScale });
    },
    setReducedMotion: (reducedMotion) => {
      updateStoredPreferences({ reducedMotion });
      set({ reducedMotion });
    },
    setSoundEnabled: (soundEnabled) => {
      updateStoredPreferences({ soundEnabled });
      set({ soundEnabled });
    },
    setSplashEnabled: (splashEnabled) => {
      updateStoredPreferences({ splashEnabled });
      set({ splashEnabled });
    },
    dismissSplash: () => {
      splashPlayedInRuntime = true;
      updateStoredPreferences({ hasSeenFirstLaunch: true });
      set({ splashActive: false, splashMode: null });
    },
    replaySplash: (mode) => {
      set({ splashActive: true, splashMode: mode });
    },
    setScene: (scene) => {
      updateStoredPreferences({ scene });
      set({ scene });
    },
    toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
    setSplitRatio: (ratio) => set({ splitRatio: Math.max(0.32, Math.min(0.74, ratio)) }),
    applyLayoutPreset: (preset) => {
      const s = get().scope;
      const key = s.kind === 'free' ? 'free' : `${s.kind}:${s.id}`;
      const existing = loadPreferences().layoutPresetsByWorkspace;
      updateStoredPreferences({
        layoutPresetsByWorkspace: { ...existing, [key]: preset },
      });
      set({ layoutPreset: preset, splitRatio: PRESET_SPLIT[preset] });
    },
    setWorkspaceTab: (workspaceTab) => {
      set({ workspaceTab });
      markWorkspaceDirty(['workspaceTab'], true);
    },
    setImmersiveTab: (immersiveTab) => set({ immersiveTab }),
    setImmersiveFraming: (immersiveFraming) => {
      updateStoredPreferences({
        immersiveFraming,
        immersiveFramingVersion: IMMERSIVE_FRAMING_VERSION,
      });
      set({ immersiveFraming, closeup: immersiveFraming === 'half' });
    },
    setCloseup: (closeup) => {
      const immersiveFraming: ImmersiveFraming = closeup ? 'half' : 'full';
      updateStoredPreferences({
        immersiveFraming,
        immersiveFramingVersion: IMMERSIVE_FRAMING_VERSION,
      });
      set({ immersiveFraming, closeup });
    },
    setSoloCleanView: (soloCleanView) => set({ soloCleanView }),
    setSettingsPage: (settingsPage) => set({ settingsPage }),
    setDisableAutoRetrieval: (disableAutoRetrieval) => {
      set({ disableAutoRetrieval });
      markWorkspaceDirty(['disableAutoRetrieval'], true);
    },
    async refreshModelInfo() {
      const h = get().host;
      if (!h.getModelInfo) return;
      try {
        const modelInfo = await h.getModelInfo();
        set({ modelInfo });
      } catch {
        // ignore transient refresh errors
      }
    },
    async refreshSpaces() {
      const h = get().host;
      if (!h.listSpaces && !h.listConversations) return;
      const generation = ++directoryGeneration;
      try {
        const [spaces, navigation] = await Promise.all([
          h.listSpaces ? h.listSpaces() : get().spaces,
          h.listConversations?.(),
        ]);
        if (generation !== directoryGeneration) return;
        set((state) => ({
          spaces,
          spacesLoaded: true,
          spacesError: null,
          ...(navigation && {
            navigation,
            conversations: conversationEntries(navigation, spaces, state.conversations),
          }),
        }));
      } catch (error) {
        if (generation !== directoryGeneration) return;
        set({
          spacesLoaded: true,
          spacesError: error instanceof Error ? error.message : '读取空间列表失败',
        });
      }
    },
    async mutateSpace(edit) {
      const { host, navigationBusy, openingConversation, activeTurnId, scope } = get();
      if (!host.changeSpace) {
        set({ spacesError: '当前宿主未提供空间管理接口。' });
        return null;
      }
      if (navigationBusy || openingConversation) return null;
      const removingCurrent = (edit.type === 'trash' || edit.type === 'archive')
        && scope.kind !== 'free' && edit.id === scope.id;
      if (removingCurrent && activeTurnId) {
        set({ spacesError: '请先等待当前回复完成，或停止回复。' });
        return null;
      }
      set({ navigationBusy: true, spacesError: null });
      try {
        await flushBeforeNavigation();
        const updated = await host.changeSpace(edit);
        if (host.listSpaces) {
          await get().refreshSpaces();
        } else {
          set((prev) => ({
            spaces: [...prev.spaces.filter((space) => !sameScope(space, updated)), updated],
            spacesLoaded: true,
          }));
        }
        if (removingCurrent) {
          await leaveRemovedConversation();
        } else if (scope.kind !== 'free' && (
          (edit.type === 'domains' && scope.id === edit.id) ||
          (updated.kind === 'domain' && edit.type !== 'create' && edit.type !== 'rename')
        )) {
          await Promise.all([get().refreshLibrary(), get().refreshMemory()]);
        }
        return updated;
      } catch (error) {
        set({ spacesError: error instanceof Error ? error.message : '更新空间失败' });
        return null;
      } finally {
        set({ navigationBusy: false });
      }
    },
    async mutateConversation(edit) {
      const { host, navigationBusy, openingConversation, conversationId, activeTurnId } = get();
      if (!host.changeConversation) {
        set({ spacesError: '当前宿主未提供对话管理接口。' });
        return false;
      }
      if (navigationBusy || openingConversation) return false;
      const isCurrent = edit.conversationId === conversationId;
      if (isCurrent && activeTurnId) {
        set({ spacesError: '请先等待当前回复完成，或停止回复。' });
        return false;
      }
      set({ navigationBusy: true, spacesError: null });
      try {
        await flushBeforeNavigation();
        await host.changeConversation(edit);
        await get().refreshSpaces();
        if (isCurrent && edit.type === 'move') {
          await get().openConversation(edit.scope, conversationId);
        } else if (isCurrent && edit.type === 'trash') {
          await leaveRemovedConversation();
        }
        return true;
      } catch (error) {
        set({ spacesError: error instanceof Error ? error.message : '更新对话失败' });
        return false;
      } finally {
        set({ navigationBusy: false });
      }
    },
    async openSpace(scope, tab, conversationId, source, noteId) {
      const state = get();
      if (state.navigationBusy) return;
      const current = sameScope(scope, state.scope) && state.workspaceHydratedId === state.conversationId;
      const id = conversationId ?? (current ? state.conversationId
        : state.conversations.find((entry) => sameScope(scope, entry.scope))?.conversationId);
      if (!current || id !== state.conversationId) {
        await state.openConversation(scope, id);
        if (get().openError || get().openingConversation || !sameScope(get().scope, scope)) return;
        if (id && get().conversationId !== id) return;
      }
      if (source) await get().openKnownSource(source);
      else if (tab) {
        set({ focusedNoteId: noteId ?? null });
        get().setWorkspaceTab(tab);
      }
    },
    async addCustomSpace(scope) {
      if (scope.kind !== 'free') {
        const h = get().host;
        if (h.changeSpace) {
          const created = await get().mutateSpace({
            type: 'create',
            kind: scope.kind,
            name: scope.id,
          });
          if (created) {
            await get().openConversation({ kind: created.kind, id: created.id }, undefined, created.name);
            return;
          }
          return;
        }
        const current = get().customSpaces;
        const exists = current.some((item) => item.kind === scope.kind && item.id === scope.id);
        if (!exists) {
          const next = [...current, scope];
          updateStoredPreferences({ customSpaces: next });
          set({ customSpaces: next });
        }
      }
      await get().openConversation(scope, undefined, scope.kind === 'free' ? undefined : scope.id);
    },
    async flushWorkspaceSave(targetConversationId, opts) {
      if (saveTimer !== null) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (inflightSave) {
        try {
          await inflightSave;
        } catch {
          // continue to flush remaining keys below
        }
      }
      const state = get();
      if (!state.host.saveWorkspace) {
        set({ workspaceSaveStatus: 'unsupported' });
        return;
      }
      const convId = targetConversationId ?? dirtyConvId ?? state.conversationId;
      if (!convId || dirtyKeys.size === 0 || (dirtyConvId && dirtyConvId !== convId)) {
        return;
      }
      const keysToSend = Array.from(dirtyKeys);
      const snapSource =
        convId === state.conversationId ? state : state.sessionsById[convId];
      if (!snapSource) return;
      const patch = buildWorkspacePatch(snapSource, keysToSend);
      dirtyKeys.clear();

      let runSave!: Promise<void>;
      runSave = (async () => {
        try {
          const res = await state.host.saveWorkspace!(convId, patch);
          if (patch.localNotes && state.host.listConversations) {
            await get().refreshSpaces();
          }
          if (dirtyKeys.size === 0) {
            set({
              workspaceSaveStatus: 'saved',
              workspaceSavedAt: res.savedAt,
              workspaceSaveError: null,
            });
          }
        } catch (error) {
          // Re-queue failed keys so content is never lost and retry works cleanly
          if (!dirtyConvId || dirtyConvId === convId) {
            dirtyConvId = convId;
            for (const k of keysToSend) dirtyKeys.add(k);
          }
          const msg = workspaceError(error, '保存工作区状态失败');
          set({
            workspaceSaveStatus: 'error',
            workspaceSaveError: msg,
          });
          if (opts?.throwOnError) {
            throw error;
          }
        } finally {
          if (inflightSave === runSave) {
            inflightSave = null;
          }
        }
      })();
      inflightSave = runSave;
      await runSave;
    },
    disposeStore() {
      if (saveTimer !== null) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
    },
    setXiaoZMode: (xiaoZMode) => {
      updateStoredPreferences({ xiaoZMode });
      set({ xiaoZMode });
    },
    setXiaoZPos: (xiaoZPos) => {
      updateStoredPreferences({ xiaoZPos });
      set({ xiaoZPos });
    },
    setXiaoZScale: (scale) => {
      const xiaoZScale = Math.max(0.75, Math.min(1.4, scale));
      updateStoredPreferences({ xiaoZScale });
      set({ xiaoZScale });
    },
    setReadingCompanionForm: (readingCompanionForm) => set({ readingCompanionForm }),
    resetXiaoZLayout: () => {
      updateStoredPreferences({ xiaoZPos: null, xiaoZScale: 1, xiaoZMode: 'floating' });
      set({ xiaoZPos: null, xiaoZScale: 1, xiaoZMode: 'floating' });
    },

    setDraftText: (draftText) => {
      set({ draftText });
      markWorkspaceDirty(['draftText']);
    },
    setActivity: (activity) => {
      set({ activity });
      markWorkspaceDirty(['activity'], true);
    },
    setCustomInstruction: (customInstruction) => {
      set({ customInstruction });
      markWorkspaceDirty(['customInstruction']);
    },
    setHelpCeiling: (helpCeiling) => {
      set({ helpCeiling });
      markWorkspaceDirty(['helpCeiling'], true);
    },
    setComposerAction: (composerAction) => {
      set({ composerAction });
      markWorkspaceDirty(['composerAction'], true);
    },
    applyQuickStance: (id) => {
      const choice = quickStances.find(s => s.id === id)!;
      set({ activity: choice.activity, composerAction: choice.action, helpCeiling: choice.helpCeiling });
      markWorkspaceDirty(['activity', 'composerAction', 'helpCeiling'], true);
    },
    setPlainEnterSubmit: (plainEnterSubmit) => set({ plainEnterSubmit }),

    async openConversation(scope, conversationId, title) {
      const gen = ++openGeneration;
      set({ openingConversation: true, openError: null, accessNotice: null });
      try {
        await flushBeforeNavigation();
        if (gen !== openGeneration) return;

        const h = get().host;
        // A desktop launch can carry a recent entry from before a move/deletion.
        // Never reopen a tombstone, even if it was the last active conversation.
        if (conversationId && h.listConversations && !get().spacesLoaded) {
          await get().refreshSpaces();
          if (gen !== openGeneration) return;
          if (!get().spacesError) {
            const { navigation, spaces, conversations } = get();
            const saved = navigation.find((entry) => entry.conversationId === conversationId);
            const owner = spaces.find((space) => sameScope(space, saved?.scope ?? scope));
            if (saved?.deleted || owner?.deleted || owner?.archived) {
              conversationId = conversations[0]?.conversationId;
              scope = conversations[0]?.scope ?? { kind: 'free' };
            } else if (saved) {
              scope = saved.scope;
            }
          }
        }
        const result = await h.open(scope, conversationId);
        if (gen !== openGeneration) return;
        const [loadedWs, directoryDocs] = await Promise.all([
          h.loadWorkspace?.(result.conversationId),
          h.listConversations ? h.library?.(result.conversationId) : undefined,
        ]);
        if (gen !== openGeneration) return;
        // The previous conversation stays editable while the host is loading.
        if (inflightSave || dirtyKeys.size) await flushBeforeNavigation();
        if (gen !== openGeneration) return;
        dirtyConvId = null;

        const prev = get();
        const prevId = prev.conversationId;
        const savedPrev: SessionSnapshot = {
          source: prev.source,
          secondarySource: prev.secondarySource,
          dualReadEnabled: prev.dualReadEnabled,
          openTabs: prev.openTabs,
          pageByDoc: prev.pageByDoc,
          scrollByDocPage: prev.scrollByDocPage,
          currentPage: prev.currentPage,
          secondaryPage: prev.secondaryPage,
          pageText: prev.pageText,
          pageView: prev.pageView,
          secondaryPageView: prev.secondaryPageView,
          scrollByPage: prev.scrollByPage,
          selectedAnchor: prev.selectedAnchor,
          highlightedQuote: prev.highlightedQuote,
          readingBookmark: prev.readingBookmark,
          returnBookmark: prev.returnBookmark,
          localNotes: prev.localNotes,
          readerHighlights: prev.readerHighlights,
          dialecticaItems: prev.dialecticaItems,
          activeDialecticaId: prev.activeDialecticaId,
          draftText: prev.draftText,
          activity: prev.activity,
          customInstruction: prev.customInstruction,
          helpCeiling: prev.helpCeiling,
          composerAction: prev.composerAction,
          selectedCompareSources: prev.selectedCompareSources,
          disableAutoRetrieval: prev.disableAutoRetrieval,
          assessmentsByTurn: prev.assessmentsByTurn,
          assessmentEditorTurnId: prev.assessmentEditorTurnId,
          searchQuery: prev.searchQuery,
          searchResult: prev.searchResult,
          activePaperCard: prev.activePaperCard,
          workspaceTab: prev.workspaceTab,
        };

        const turns: TurnRecord[] = [];
        const boardBlocks: Record<string, BoardBlockState> = {};
        const boardOrder: string[] = [];

        for (const item of result.history) {
          let record = createTurnRecord(item.turn);
          for (const ev of item.events) {
            const applied = applyTurnEvent(record, ev);
            record = applied.record;
            if (applied.boardPatch) {
              const { blockId, markdown, turnId } = applied.boardPatch;
              boardBlocks[blockId] = { blockId, markdown, turnId, updatedAt: Date.now() };
              if (!boardOrder.includes(blockId)) boardOrder.push(blockId);
            }
          }
          turns.push(record);
        }

        let restoredPrimary: SourceMeta | null = null;
        let restoredPrimaryPage = 1;
        let restoredSecondary: SourceMeta | null = null;
        let restoredSecondaryPage = 1;
        let restoredDual = false;

        set((state) => {
          const sessionsById = prevId
            ? { ...state.sessionsById, [prevId]: savedPrev }
            : state.sessionsById;
          const baseRestored =
            result.conversationId === prevId
              ? savedPrev
              : sessionsById[result.conversationId] ?? emptySessionSnapshot();

          const merged: SessionSnapshot = { ...baseRestored };
          if (hasWorkspaceKeys(loadedWs)) {
            if (loadedWs.draftText !== undefined) merged.draftText = loadedWs.draftText;
            if (loadedWs.activity !== undefined) merged.activity = loadedWs.activity;
            if (loadedWs.customInstruction !== undefined) merged.customInstruction = loadedWs.customInstruction;
            if (loadedWs.helpCeiling !== undefined) {
              merged.helpCeiling = loadedWs.helpCeiling === null ? undefined : loadedWs.helpCeiling;
            }
            if (loadedWs.composerAction !== undefined) merged.composerAction = loadedWs.composerAction;
            if (loadedWs.selectedCompareSources !== undefined) {
              merged.selectedCompareSources = loadedWs.selectedCompareSources;
            }
            if (loadedWs.disableAutoRetrieval !== undefined) {
              merged.disableAutoRetrieval = loadedWs.disableAutoRetrieval;
            }
            if (loadedWs.source !== undefined) merged.source = loadedWs.source;
            if (loadedWs.secondarySource !== undefined) merged.secondarySource = loadedWs.secondarySource;
            if (loadedWs.dualReadEnabled !== undefined) merged.dualReadEnabled = loadedWs.dualReadEnabled;
            if (loadedWs.openTabs !== undefined) merged.openTabs = loadedWs.openTabs;
            if (loadedWs.pageByDoc !== undefined) merged.pageByDoc = loadedWs.pageByDoc;
            if (loadedWs.scrollByDocPage !== undefined) merged.scrollByDocPage = loadedWs.scrollByDocPage;
            if (loadedWs.currentPage !== undefined) merged.currentPage = loadedWs.currentPage;
            if (loadedWs.secondaryPage !== undefined) merged.secondaryPage = loadedWs.secondaryPage;
            if (loadedWs.selectedAnchor !== undefined) merged.selectedAnchor = loadedWs.selectedAnchor;
            if (loadedWs.readingBookmark !== undefined) merged.readingBookmark = loadedWs.readingBookmark;
            if (loadedWs.returnBookmark !== undefined) merged.returnBookmark = loadedWs.returnBookmark;
            if (loadedWs.localNotes !== undefined) merged.localNotes = loadedWs.localNotes;
            if (loadedWs.readerHighlights !== undefined) merged.readerHighlights = loadedWs.readerHighlights;
            if (loadedWs.dialecticaItems !== undefined) merged.dialecticaItems = loadedWs.dialecticaItems;
            if (loadedWs.activeDialecticaId !== undefined) {
              merged.activeDialecticaId = loadedWs.activeDialecticaId;
            }
            if (merged.source) {
              const docKey = docKeyOf(merged.source.resourceId, merged.source.revision);
              const page = merged.currentPage || merged.pageByDoc[docKey] || 1;
              merged.currentPage = page;
              const scrollVal = merged.scrollByDocPage[docPageKeyOf(merged.source.resourceId, merged.source.revision, page)];
              if (typeof scrollVal === 'number') {
                merged.scrollByPage = { ...merged.scrollByPage, [page]: scrollVal };
              }
              if (!merged.openTabs.some((t) => t.resourceId === merged.source!.resourceId && t.revision === merged.source!.revision)) {
                merged.openTabs = [...merged.openTabs, merged.source];
              }
            }
          }

          if (directoryDocs) Object.assign(merged, permittedReading(merged, directoryDocs));
          restoredPrimary = merged.source;
          restoredPrimaryPage = merged.currentPage;
          restoredSecondary = merged.secondarySource;
          restoredSecondaryPage = merged.secondaryPage;
          restoredDual = merged.dualReadEnabled;

          const restoredTab: WorkspaceTab =
            hasWorkspaceKeys(loadedWs) && isValidWorkspaceTab(loadedWs.workspaceTab)
              ? loadedWs.workspaceTab
              : merged.workspaceTab ?? 'reader';

          const exists = state.conversations.some((c) => c.conversationId === result.conversationId);
          const spaceName =
            scope.kind === 'free'
              ? undefined
              : state.spaces.find((s) => s.kind === scope.kind && s.id === scope.id)?.name;
          const conversations = exists
            ? state.conversations
            : [
                {
                  conversationId: result.conversationId,
                  title:
                    title ||
                    (scope.kind === 'free' ? '新的自由对话' : `${spaceName ?? scope.id} · 新对话`),
                  scope,
                  updatedAt: '刚刚',
                  preview: '尚无对话消息',
                },
                ...state.conversations,
              ];
          const workspaceKey = scope.kind === 'free' ? 'free' : `${scope.kind}:${scope.id}`;
          const savedPreset = loadPreferences().layoutPresetsByWorkspace[workspaceKey] ?? 'balanced';
          return {
            ...merged,
            sessionsById,
            conversationId: result.conversationId,
            scope,
            access: result.access,
            turns,
            activeTurnId: null,
            boardBlocks,
            boardOrder,
            conversations,
            openingConversation: false,
            workspaceHydratedId: result.conversationId,
            agentWorkspace: null,
            agentBusy: false,
            agentError: null,
            workspaceSaveStatus: state.host.saveWorkspace ? 'idle' : 'unsupported',
            workspaceSaveError: null,
            workspaceTab: restoredTab,
            pageLoading: !!restoredPrimary,
            imageCitation: null,
            pageError: null,
            boundSources: [],
            libraryDocs: directoryDocs ?? [],
            libraryLoaded: !!directoryDocs,
            libraryError: null,
            routeSnapshot: null,
            filteredAbilities: [],
            researchSnapshot: null,
            researchLoading: false,
            researchError: null,
            memorySnapshot: null,
            memoryLoading: false,
            memoryQuery: '',
            memoryNotice: null,
            memoryError: null,
            libraryLoading: false,
            focusedNoteId: null,
            layoutPreset: savedPreset,
            splitRatio: PRESET_SPLIT[savedPreset],
          };
        });

        // Silently restore active reading page(s) without marking workspace dirty
        if (restoredPrimary) {
          const target: SourceMeta = restoredPrimary;
          const safePage = Math.max(1, Math.min(target.pages || restoredPrimaryPage, restoredPrimaryPage));
          void (async () => {
            try {
              if (h.pageView) {
                const pv = await h.pageView(result.conversationId, {
                  resourceId: target.resourceId,
                  revision: target.revision,
                  page: safePage,
                });
                if (gen !== openGeneration || get().source !== target || get().currentPage !== safePage) return;
                set({
                  pageText: pv.text,
                  pageView: pv,
                  pageLoading: false,
                  pageError: pv.status === 'failed' ? pv.detail || '资料不可用' : null,
                });
              } else {
                const text = await h.readPage(target.resourceId, target.revision, safePage);
                if (gen !== openGeneration || get().source !== target || get().currentPage !== safePage) return;
                set({
                  pageText: text,
                  pageView: {
                    resourceId: target.resourceId,
                    revision: target.revision,
                    page: safePage,
                    text,
                    status: text.trim() ? 'text' : 'empty',
                    spans: [],
                  },
                  pageLoading: false,
                  pageError: null,
                });
              }
            } catch (error) {
              if (gen !== openGeneration || get().source !== target || get().currentPage !== safePage) return;
              set({
                pageText: '',
                pageView: null,
                pageLoading: false,
                pageError: error instanceof Error ? error.message : '资料不可用',
              });
            }
          })();
        }

        if (restoredDual && restoredSecondary) {
          const sec: SourceMeta = restoredSecondary;
          const safeSecPage = Math.max(1, Math.min(sec.pages || restoredSecondaryPage, restoredSecondaryPage));
          void (async () => {
            try {
              if (h.pageView) {
                const pv = await h.pageView(result.conversationId, {
                  resourceId: sec.resourceId,
                  revision: sec.revision,
                  page: safeSecPage,
                });
                if (gen !== openGeneration || get().secondarySource !== sec || get().secondaryPage !== safeSecPage) return;
                set({
                  secondaryPageView: pv,
                  secondaryPageLoading: false,
                  secondaryPageError: pv.status === 'failed' ? pv.detail || '资料不可用' : null,
                });
              } else {
                const text = await h.readPage(sec.resourceId, sec.revision, safeSecPage);
                if (gen !== openGeneration || get().secondarySource !== sec || get().secondaryPage !== safeSecPage) return;
                set({
                  secondaryPageView: {
                    resourceId: sec.resourceId,
                    revision: sec.revision,
                    page: safeSecPage,
                    text,
                    status: text.trim() ? 'text' : 'empty',
                    spans: [],
                  },
                  secondaryPageLoading: false,
                  secondaryPageError: null,
                });
              }
            } catch (error) {
              if (gen !== openGeneration || get().secondarySource !== sec || get().secondaryPage !== safeSecPage) return;
              set({
                secondaryPageView: null,
                secondaryPageLoading: false,
                secondaryPageError: error instanceof Error ? error.message : '资料不可用',
              });
            }
          })();
        }

        const [sourcesRes, modelRes, libRes, routeRes, resRes, memRes] =
          await Promise.allSettled([
            h.listSources ? h.listSources(result.conversationId) : Promise.resolve(undefined),
            h.getModelInfo ? h.getModelInfo() : Promise.resolve(undefined),
            directoryDocs ?? h.library?.(result.conversationId),
            h.route ? h.route(result.conversationId) : Promise.resolve(undefined),
            h.research ? h.research(result.conversationId) : Promise.resolve(undefined),
            h.memory ? h.memory(result.conversationId) : Promise.resolve(undefined),
            get().refreshSpaces(),
            get().updateAgentWorkspace(),
          ]);
        if (gen === openGeneration && get().conversationId === result.conversationId) {
          set((curr) => ({
            boundSources:
              sourcesRes.status === 'fulfilled' && Array.isArray(sourcesRes.value)
                ? sourcesRes.value
                : curr.boundSources,
            modelInfo:
              modelRes.status === 'fulfilled' && modelRes.value
                ? modelRes.value
                : curr.modelInfo,
            libraryDocs:
              libRes.status === 'fulfilled' && Array.isArray(libRes.value)
                ? libRes.value
                : curr.libraryDocs,
            libraryLoaded: h.library ? true : curr.libraryLoaded,
            libraryError:
              libRes.status === 'rejected'
                ? libRes.reason instanceof Error
                  ? libRes.reason.message
                  : '读取资料库失败'
                : curr.libraryError,
            routeSnapshot:
              routeRes.status === 'fulfilled' && routeRes.value
                ? routeRes.value
                : curr.routeSnapshot,
            filteredAbilities:
              routeRes.status === 'fulfilled' && routeRes.value
                ? routeRes.value.evidence
                : curr.filteredAbilities,
            researchSnapshot:
              resRes.status === 'fulfilled' && resRes.value
                ? resRes.value
                : curr.researchSnapshot,
            memorySnapshot:
              memRes.status === 'fulfilled' && memRes.value
                ? memRes.value
                : curr.memorySnapshot,
          }));
        }
      } catch (error) {
        if (gen !== openGeneration) return;
        set({
          openingConversation: false,
          openError: error instanceof Error ? error.message : '打开对话失败',
        });
      }
    },

    async startNewConversation(targetScope) {
      const state = get();
      const scope = targetScope ?? state.scope;
      const spaceName =
        scope.kind === 'free'
          ? '自由对话'
          : state.spaces.find((s) => s.kind === scope.kind && s.id === scope.id)?.name ?? scope.id;
      const title = scope.kind === 'free' ? '新的自由对话' : `${spaceName} · 新对话`;
      await get().openConversation(scope, undefined, title);
      if (!get().openError && !get().openingConversation) {
        set({ workspaceTab: 'reader', readerSplitBoard: false });
      }
    },

    async requestAccess(requested) {
      const { host, conversationId } = get();
      try {
        const actual = await host.setAccess(conversationId, requested);
        if (conversationId !== get().conversationId) return;
        set({
          access: actual,
          accessNotice:
            actual !== requested
              ? `宿主未授予「${requested === 'full' ? '完全访问' : requested === 'autonomous' ? '自主权限' : '仅阅读'}」，当前仍为「${actual === 'full' ? '完全访问' : actual === 'autonomous' ? '自主权限' : '仅阅读'}」。`
              : null,
        });
      } catch (error) {
        if (conversationId !== get().conversationId) return;
        set({
          accessNotice: workspaceError(error, '权限更改失败，保持当前宿主权限。'),
        });
      }
    },

    clearAccessNotice: () => set({ accessNotice: null }),

    async pickAndOpenSource(initialPage = 1) {
      const { host, conversationId } = get();
      try {
        const picked = await host.pickSource(conversationId);
        if (!picked || get().conversationId !== conversationId) return;
        if (host.listSources) {
          try {
            const list = await host.listSources(conversationId);
            if (conversationId !== get().conversationId) return;
            set({ boundSources: list });
          } catch {
            // keep local list fallback below
          }
        }
        set((prev) => ({
          boundSources: prev.boundSources.some(
            (item) => item.resourceId === picked.resourceId && item.revision === picked.revision,
          )
            ? prev.boundSources
            : [...prev.boundSources, picked],
        }));
        await get().openKnownSource(picked, initialPage);
        if (host.listConversations) await get().refreshSpaces();
      } catch (error) {
        set({
          pageError: error instanceof Error ? error.message : '选择资料失败',
        });
      }
    },

    async openKnownSource(meta, page, slot = 'primary') {
      const key = docKeyOf(meta.resourceId, meta.revision);
      const targetPage = page ?? get().pageByDoc[key] ?? 1;
      if (slot === 'secondary') {
        set({
          secondarySource: meta,
          secondaryPageView: null,
          dualReadEnabled: true,
          workspaceTab: 'reader',
          immersiveTab: 'reader',
        });
        markWorkspaceDirty(['secondarySource', 'dualReadEnabled', 'workspaceTab'], true);
      } else {
        const tabs = get().openTabs;
        const exists = tabs.some((item) => docKeyOf(item.resourceId, item.revision) === key);
        set({
          source: meta,
          openTabs: exists ? tabs : [...tabs, meta],
          pageText: '',
          pageView: null,
          selectedAnchor: null,
          workspaceTab: 'reader',
          immersiveTab: 'reader',
        });
        markWorkspaceDirty(['source', 'openTabs', 'selectedAnchor', 'workspaceTab'], true);
      }
      await get().goToPage(targetPage, slot);
    },

    closeDocTab(resourceId, revision) {
      const state = get();
      const remaining = state.openTabs.filter(
        (t) => !(t.resourceId === resourceId && t.revision === revision),
      );
      const closingActive =
        state.source?.resourceId === resourceId && state.source?.revision === revision;
      if (!closingActive) {
        set({ openTabs: remaining });
        markWorkspaceDirty(['openTabs'], true);
        return;
      }
      if (remaining.length === 0) {
        set({
          openTabs: [],
          source: null,
          pageText: '',
          pageView: null,
          pageError: null,
          selectedAnchor: null,
          highlightedQuote: null,
          imageCitation: null,
          dualReadEnabled: false,
        });
        markWorkspaceDirty(['openTabs', 'source', 'selectedAnchor', 'dualReadEnabled'], true);
        return;
      }
      set({ openTabs: remaining });
      markWorkspaceDirty(['openTabs'], true);
      const nextDoc = remaining[remaining.length - 1];
      void get().openKnownSource(nextDoc);
    },

    setDualReadEnabled: (dualReadEnabled) => {
      set({ dualReadEnabled });
      markWorkspaceDirty(['dualReadEnabled'], true);
    },
    setReaderZoom: (zoom) => set({ readerZoom: Math.max(0.75, Math.min(1.6, Number(zoom.toFixed(2)))) }),
    setReaderFitWidth: (readerFitWidth) => set({ readerFitWidth }),
    setReaderViewMode: (readerViewMode) => set({ readerViewMode }),
    setReaderSplitBoard: (readerSplitBoard) => set({ readerSplitBoard }),
    addReaderHighlight: (anchor, note) => {
      set((state) => ({
        readerHighlights: [
          {
            id: `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            resourceId: anchor.resourceId,
            revision: anchor.revision,
            page: anchor.page,
            quote: anchor.quote,
            ...(note?.trim() ? { note: note.trim() } : {}),
            createdAt: Date.now(),
          },
          ...state.readerHighlights,
        ],
      }));
      markWorkspaceDirty(['readerHighlights'], true);
    },
    removeReaderHighlight: (id) => {
      set((state) => ({
        readerHighlights: state.readerHighlights.filter((h) => h.id !== id),
      }));
      markWorkspaceDirty(['readerHighlights'], true);
    },

    async goToPage(page, slot = 'primary') {
      const { source, secondarySource, host, conversationId } = get();
      const target = slot === 'secondary' ? secondarySource : source;
      if (!target) return;
      const safePage = Math.max(1, Math.min(target.pages || page, page));
      const stillRequested = () => {
        const current = get();
        if (conversationId !== current.conversationId) return false;
        return slot === 'secondary'
          ? current.secondarySource === target && current.secondaryPage === safePage
          : current.source === target && current.currentPage === safePage;
      };
      if (slot === 'secondary') {
        set({
          secondaryPage: safePage,
          secondaryPageLoading: true,
          secondaryPageError: null,
        });
        markWorkspaceDirty(['secondaryPage'], true);
        try {
          if (host.pageView) {
            const pv = await host.pageView(conversationId, {
              resourceId: target.resourceId,
              revision: target.revision,
              page: safePage,
            });
            if (!stillRequested()) return;
            set({
              secondaryPageView: pv,
              secondaryPageLoading: false,
              secondaryPageError: pv.status === 'failed' ? pv.detail || '资料不可用' : null,
            });
          } else {
            const text = await host.readPage(target.resourceId, target.revision, safePage);
            if (!stillRequested()) return;
            set({
              secondaryPageView: {
                resourceId: target.resourceId,
                revision: target.revision,
                page: safePage,
                text,
                status: text.trim() ? 'text' : 'empty',
                spans: [],
              },
              secondaryPageLoading: false,
              secondaryPageError: null,
            });
          }
        } catch (error) {
          if (!stillRequested()) return;
          set({
            secondaryPageView: null,
            secondaryPageLoading: false,
            secondaryPageError: error instanceof Error ? error.message : '资料不可用',
          });
        }
        return;
      }

      const key = docKeyOf(target.resourceId, target.revision);
      set((state) => {
        const restoredScroll =
          state.scrollByDocPage[docPageKeyOf(target.resourceId, target.revision, safePage)] ??
          state.scrollByPage[safePage] ??
          0;
        return {
          currentPage: safePage,
          pageByDoc: { ...state.pageByDoc, [key]: safePage },
          scrollByPage: { ...state.scrollByPage, [safePage]: restoredScroll },
          pageLoading: true,
          pageError: null,
          highlightedQuote: null,
          imageCitation: null,
        };
      });
      markWorkspaceDirty(['currentPage', 'pageByDoc'], true);
      try {
        // Quiet reading: ONLY calls host.pageView / host.readPage, NEVER host.run!
        if (host.pageView) {
          const pv = await host.pageView(conversationId, {
            resourceId: target.resourceId,
            revision: target.revision,
            page: safePage,
          });
          if (!stillRequested()) return;
          set((state) => ({
            pageText: pv.text,
            pageView: pv,
            pageLoading: false,
            pageError: pv.status === 'failed' ? pv.detail || '资料不可用' : null,
            readingBookmark: {
              resourceId: target.resourceId,
              revision: target.revision,
              title: target.title,
              page: safePage,
              scrollTop: state.scrollByPage[safePage] ?? 0,
            },
          }));
          markWorkspaceDirty(['readingBookmark'], true);
        } else {
          const text = await host.readPage(target.resourceId, target.revision, safePage);
          if (!stillRequested()) return;
          set((state) => ({
            pageText: text,
            pageView: {
              resourceId: target.resourceId,
              revision: target.revision,
              page: safePage,
              text,
              status: text.trim() ? 'text' : 'empty',
              spans: [],
            },
            pageLoading: false,
            pageError: null,
            readingBookmark: {
              resourceId: target.resourceId,
              revision: target.revision,
              title: target.title,
              page: safePage,
              scrollTop: state.scrollByPage[safePage] ?? 0,
            },
          }));
          markWorkspaceDirty(['readingBookmark'], true);
        }
      } catch (error) {
        if (!stillRequested()) return;
        set({
          pageText: '',
          pageView: null,
          pageLoading: false,
          pageError: error instanceof Error ? error.message : '资料不可用',
        });
      }
    },

    async selectRegionOnPage(ref, region) {
      const { host, conversationId } = get();
      if (!host.selectRegion) {
        const fallback: Anchor = { ...ref, quote: '', region };
        set({ selectedAnchor: fallback, imageCitation: null });
        markWorkspaceDirty(['selectedAnchor'], true);
        return fallback;
      }
      try {
        const anchor = await host.selectRegion(conversationId, ref, region);
        if (conversationId !== get().conversationId) return null;
        if (host.listConversations && get().source?.resourceId !== ref.resourceId) return null;
        set({ selectedAnchor: anchor, imageCitation: null });
        markWorkspaceDirty(['selectedAnchor'], true);
        return anchor;
      } catch (error) {
        set({
          pageError: error instanceof Error ? error.message : '区域框选失败',
        });
        return null;
      }
    },

    savePageScroll: (page, scrollTop) => {
      set((state) => {
        const docPageKey = state.source
          ? docPageKeyOf(state.source.resourceId, state.source.revision, page)
          : null;
        return {
          scrollByPage: { ...state.scrollByPage, [page]: scrollTop },
          ...(docPageKey
            ? { scrollByDocPage: { ...state.scrollByDocPage, [docPageKey]: scrollTop } }
            : {}),
          readingBookmark:
            state.readingBookmark && state.readingBookmark.page === page
              ? { ...state.readingBookmark, scrollTop }
              : state.readingBookmark,
        };
      });
      markWorkspaceDirty(['scrollByDocPage', 'readingBookmark']);
    },

    setSelectedAnchor: (selectedAnchor) => {
      set({ selectedAnchor, imageCitation: null });
      markWorkspaceDirty(['selectedAnchor'], true);
    },

    async jumpToCitation(anchor) {
      const state = get();
      // Preserve where the user came from so they can return in 1 click
      const savedReturn =
        state.returnBookmark ??
        state.readingBookmark ??
        (state.source
          ? {
              resourceId: state.source.resourceId,
              revision: state.source.revision,
              title: state.source.title,
              page: state.currentPage,
              scrollTop: state.scrollByPage[state.currentPage] ?? 0,
            }
          : null);

      const targetSource = sourceFor(anchor);

      set((prev) => {
        const exists = prev.openTabs.some(
          (t) => t.resourceId === targetSource.resourceId && t.revision === targetSource.revision,
        );
        return {
          returnBookmark: savedReturn,
          source: targetSource,
          openTabs: exists ? prev.openTabs : [...prev.openTabs, targetSource],
          pageByDoc: {
            ...prev.pageByDoc,
            [docKeyOf(targetSource.resourceId, targetSource.revision)]: anchor.page,
          },
          currentPage: anchor.page,
          pageLoading: true,
          pageError: null,
          highlightedQuote: anchor.quote,
          imageCitation: !anchor.quote ? anchor : null,
          workspaceTab: 'reader',
          immersiveTab: 'reader',
        };
      });
      markWorkspaceDirty(
        ['returnBookmark', 'source', 'openTabs', 'pageByDoc', 'currentPage', 'workspaceTab'],
        true,
      );

      try {
        const host = get().host;
        if (host.pageView) {
          const pv = await host.pageView(state.conversationId, {
            resourceId: anchor.resourceId,
            revision: anchor.revision,
            page: anchor.page,
          });
          if (get().source !== targetSource || get().currentPage !== anchor.page) return;
          set({
            pageText: pv.text,
            pageView: pv,
            pageLoading: false,
            pageError: pv.status === 'failed' ? pv.detail || '资料不可用' : null,
          });
        } else {
          const text = await host.readPage(anchor.resourceId, anchor.revision, anchor.page);
          if (get().source !== targetSource || get().currentPage !== anchor.page) return;
          set({
            pageText: text,
            pageView: {
              resourceId: anchor.resourceId,
              revision: anchor.revision,
              page: anchor.page,
              text,
              status: text.trim() ? 'text' : 'empty',
              spans: [],
            },
            pageLoading: false,
            pageError: null,
          });
        }
      } catch (error) {
        if (get().source !== targetSource || get().currentPage !== anchor.page) return;
        set({
          pageText: '',
          pageView: null,
          pageLoading: false,
          pageError: error instanceof Error ? error.message : '资料不可用',
        });
      }
    },

    async returnToBookmark() {
      const state = get();
      const target = state.returnBookmark ?? state.readingBookmark;
      if (!target) {
        set({ workspaceTab: 'reader', immersiveTab: 'reader' });
        return;
      }
      const matchedMeta =
        state.libraryDocs.find((d) => d.resourceId === target.resourceId && d.revision === target.revision) ??
        state.boundSources.find((d) => d.resourceId === target.resourceId && d.revision === target.revision);
      set({
        source: matchedMeta
          ? {
              resourceId: matchedMeta.resourceId,
              revision: matchedMeta.revision,
              title: matchedMeta.title,
              pages: matchedMeta.pages,
            }
          : {
              resourceId: target.resourceId,
              revision: target.revision,
              title: target.title,
              pages: Math.max(target.page, state.source?.pages ?? target.page),
            },
        workspaceTab: 'reader',
        immersiveTab: 'reader',
        currentPage: target.page,
        highlightedQuote: target.quote ?? null,
        imageCitation: null,
        returnBookmark: null,
        pageLoading: true,
        pageError: null,
      });
      markWorkspaceDirty(['source', 'workspaceTab', 'currentPage', 'returnBookmark'], true);
      try {
        const host = get().host;
        if (host.pageView) {
          const pv = await host.pageView(state.conversationId, {
            resourceId: target.resourceId,
            revision: target.revision,
            page: target.page,
          });
          if (get().conversationId !== state.conversationId || get().source?.resourceId !== target.resourceId) return;
          set({
            pageText: pv.text,
            pageView: pv,
            pageLoading: false,
            pageError: pv.status === 'failed' ? pv.detail || '资料不可用' : null,
          });
        } else {
          const text = await host.readPage(target.resourceId, target.revision, target.page);
          if (get().conversationId !== state.conversationId || get().source?.resourceId !== target.resourceId) return;
          set({ pageText: text, pageLoading: false, pageError: null });
        }
      } catch (error) {
        if (get().conversationId !== state.conversationId || get().source?.resourceId !== target.resourceId) return;
        set({
          pageText: '',
          pageView: null,
          pageLoading: false,
          pageError: error instanceof Error ? error.message : '资料不可用',
        });
      }
    },

    async refreshLibrary() {
      const { host, conversationId } = get();
      if (!host.library) {
        set({ libraryLoaded: true, libraryError: '当前宿主未提供资料库接口。' });
        return;
      }
      set({ libraryLoading: true, libraryError: null });
      try {
        const docs = await host.library(conversationId);
        if (conversationId !== get().conversationId) return;
        if (host.listConversations) {
          const current = get();
          const reading = permittedReading(current, docs);
          set({
            ...reading,
            boundSources: docs.filter((doc) => doc.current && doc.pages > 0),
          });
          if (reading.openTabs.length !== current.openTabs.length ||
            reading.selectedCompareSources.length !== current.selectedCompareSources.length ||
            current.selectedAnchor !== reading.selectedAnchor) {
            markWorkspaceDirty(['source', 'secondarySource', 'dualReadEnabled', 'openTabs',
              'selectedAnchor', 'selectedCompareSources', 'readingBookmark', 'returnBookmark'], true);
          }
        }
        set({ libraryDocs: docs, libraryLoaded: true, libraryLoading: false, libraryError: null });
      } catch (error) {
        if (conversationId !== get().conversationId) return;
        set({
          libraryLoaded: true,
          libraryLoading: false,
          libraryError: error instanceof Error ? error.message : '读取资料库失败',
        });
      }
    },

    async importLibrarySources(mode, grant) {
      const { host, conversationId } = get();
      if (!host.importSources) {
        set({ libraryError: '当前宿主未提供批量导入接口。' });
        return;
      }
      set({ libraryLoading: true, libraryError: null });
      try {
        await host.importSources(conversationId, mode, grant);
        if (get().conversationId !== conversationId) return;
        if (host.library) {
          const docs = await host.library(conversationId);
          if (get().conversationId !== conversationId) return;
          set({ libraryDocs: docs, libraryLoaded: true, libraryLoading: false });
        } else {
          set({ libraryLoaded: true, libraryLoading: false });
        }
        if (host.listSources) {
          const boundSources = await host.listSources(conversationId);
          if (get().conversationId !== conversationId) return;
          set({ boundSources });
        }
        if (host.listConversations) await get().refreshSpaces();
      } catch (error) {
        set({
          libraryLoaded: true,
          libraryLoading: false,
          libraryError: error instanceof Error ? error.message : '导入或刷新资料失败',
        });
      }
    },

    async revokeLibrarySource(resourceId) {
      const { host, conversationId } = get();
      if (!host.revokeSource) {
        set({ libraryError: '当前宿主未提供撤销授权接口。' });
        return;
      }
      set({ libraryLoading: true, libraryError: null });
      try {
        await host.revokeSource(conversationId, resourceId);
        const [docs, bound] = await Promise.all([
          host.library ? host.library(conversationId) : Promise.resolve(get().libraryDocs.filter((d) => d.resourceId !== resourceId)),
          host.listSources ? host.listSources(conversationId) : Promise.resolve(get().boundSources.filter((d) => d.resourceId !== resourceId)),
        ]);
        if (get().conversationId !== conversationId) return;
        const invalidatedActive = get().source?.resourceId === resourceId;
        const invalidatedSecondary = get().secondarySource?.resourceId === resourceId;
        let nextWorkspaceTab = get().workspaceTab;
        let fallbackDoc: SourceMeta | null = null;
        set((state) => {
          const nextTabs = state.openTabs.filter((t) => t.resourceId !== resourceId);
          const nextCompare = state.selectedCompareSources.filter((s) => s.resourceId !== resourceId);
          const nextHighlights = state.readerHighlights.filter((h) => h.resourceId !== resourceId);
          const nextSearchResult = state.searchResult
            ? {
                ...state.searchResult,
                evidence: state.searchResult.evidence.filter((ev) => ev.anchor.resourceId !== resourceId),
                gaps: state.searchResult.gaps.filter((g) => g.resourceId !== resourceId),
              }
            : null;
          if (invalidatedActive && nextTabs.length > 0) {
            fallbackDoc = nextTabs[nextTabs.length - 1];
          } else if (invalidatedActive && state.workspaceTab === 'reader') {
            nextWorkspaceTab = 'library';
          }
          return {
            libraryDocs: docs,
            libraryLoaded: true,
            libraryLoading: false,
            boundSources: bound,
            openTabs: nextTabs,
            selectedCompareSources: nextCompare,
            readerHighlights: nextHighlights,
            searchResult: nextSearchResult,
            ...(invalidatedActive
              ? {
                  source: null,
                  pageText: '',
                  pageView: null,
                  pageError: null,
                  selectedAnchor: null,
                  highlightedQuote: null,
                  imageCitation: null,
                  dualReadEnabled: false,
                  workspaceTab: nextWorkspaceTab,
                }
              : {}),
            ...(invalidatedSecondary
              ? {
                  secondarySource: null,
                  secondaryPageView: null,
                  secondaryPageError: null,
                  dualReadEnabled: false,
                }
              : {}),
            ...(state.selectedAnchor?.resourceId === resourceId ? { selectedAnchor: null } : {}),
            ...(state.readingBookmark?.resourceId === resourceId ? { readingBookmark: null } : {}),
            ...(state.returnBookmark?.resourceId === resourceId ? { returnBookmark: null } : {}),
            ...(state.activePaperCard?.resourceId === resourceId ? { activePaperCard: null } : {}),
          };
        });
        markWorkspaceDirty(
          [
            'openTabs',
            'selectedCompareSources',
            'readerHighlights',
            'source',
            'secondarySource',
            'dualReadEnabled',
            'selectedAnchor',
            'readingBookmark',
            'returnBookmark',
            'workspaceTab',
          ],
          true,
        );
        if (fallbackDoc) {
          await get().openKnownSource(fallbackDoc);
        }
        if (host.listConversations) await get().refreshSpaces();
      } catch (error) {
        set({
          libraryLoading: false,
          libraryError: error instanceof Error ? error.message : '撤销资料授权失败',
        });
      }
    },

    setSearchQuery: (searchQuery) => set({ searchQuery }),

    toggleCompareSource: (ref) => {
      set((state) => {
        const exists = state.selectedCompareSources.some(
          (item) => item.resourceId === ref.resourceId && item.revision === ref.revision,
        );
        return {
          selectedCompareSources: exists
            ? state.selectedCompareSources.filter(
                (item) => !(item.resourceId === ref.resourceId && item.revision === ref.revision),
              )
            : [...state.selectedCompareSources, ref],
        };
      });
      markWorkspaceDirty(['selectedCompareSources'], true);
    },

    async runLibrarySearch(queryArg, sourcesArg) {
      const state = get();
      const query = (queryArg ?? state.searchQuery).trim();
      const sources = sourcesArg ?? state.selectedCompareSources;
      if (!state.host.searchSources) {
        set({ searchError: '当前宿主未提供跨资料检索接口。' });
        return;
      }
      set({ searchQuery: query, searchLoading: true, searchError: null });
      try {
        const res = await state.host.searchSources(state.conversationId, { query, sources });
        set({ searchResult: res, searchLoading: false, searchError: null });
      } catch (error) {
        set({
          searchLoading: false,
          searchError: error instanceof Error ? error.message : '跨资料检索失败',
        });
      }
    },

    async performPaperCardAction(source, action, correction) {
      const { host, conversationId } = get();
      if (!host.paperCard) {
        set({ cardError: '当前宿主未提供论文卡接口。' });
        return;
      }
      set({ cardLoading: true, cardError: null });
      try {
        const card = await host.paperCard(conversationId, source, action, correction);
        set({ activePaperCard: card, cardLoading: false, cardError: null });
        if (action !== 'read' && host.library) {
          const docs = await host.library(conversationId);
          set({ libraryDocs: docs });
        }
      } catch (error) {
        set({
          cardLoading: false,
          cardError: error instanceof Error ? error.message : '论文卡操作失败',
        });
      }
    },

    addLocalNote: (text, anchor) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      set((state) => ({
        localNotes: [
          {
            id: `note-${Date.now().toString(36)}`,
            resourceId: anchor?.resourceId ?? state.source?.resourceId,
            revision: anchor?.revision ?? state.source?.revision,
            sourceTitle: state.source?.title,
            page: anchor?.page ?? (state.source ? state.currentPage : undefined),
            quote: anchor?.quote,
            text: trimmed,
            savedToMemory: false,
            createdAt: Date.now(),
          },
          ...state.localNotes,
        ],
      }));
      markWorkspaceDirty(['localNotes'], true);
    },

    markNoteSavedToMemory: (noteId) => {
      set((state) => ({
        localNotes: state.localNotes.map((n) =>
          n.id === noteId ? { ...n, savedToMemory: true } : n,
        ),
      }));
      markWorkspaceDirty(['localNotes'], true);
    },

    async submitTurn(overrides) {
      const state = get();
      const text = (overrides?.text ?? state.draftText).trim();
      if (!text || state.activeTurnId || state.openingConversation || state.navigationBusy) return null;

      const turnId = `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const activity = overrides?.activity ?? state.activity;
      const action = overrides?.action ?? state.composerAction;
      const selection = overrides && 'selection' in overrides ? overrides.selection : state.selectedAnchor ?? undefined;
      const helpCeiling = overrides?.helpCeiling !== undefined ? overrides.helpCeiling : state.helpCeiling;
      const selected = state.selectedCompareSources.length ? state.selectedCompareSources : undefined;
      const sources = state.disableAutoRetrieval ? [] : overrides?.sources ?? selected;
      const customInstruction =
        overrides?.customInstruction ?? (activity === 'custom' && state.customInstruction.trim() ? state.customInstruction.trim() : undefined);
      const stance = currentStance({activity, action, helpCeiling});
      const intent = overrides?.intent ?? stance?.intent ??
        (activity === 'auto' && action === 'ask' && sources?.length ? 'direct' : undefined);
      const ownReasoning = overrides?.ownReasoning;

      const turn: Turn = {
        turnId,
        conversationId: state.conversationId,
        scope: state.scope,
        text,
        activity,
        action,
        workbench: turnWorkbench(state, sources?.length === 0),
        ...(customInstruction ? { customInstruction } : {}),
        ...(helpCeiling !== undefined ? { helpCeiling } : {}),
        ...(intent ? { intent } : {}),
        ...(ownReasoning ? { ownReasoning } : {}),
        ...(overrides?.materialPrompt ? { materialPrompt: true } : {}),
        ...(selection ? { selection } : {}),
        ...(sources !== undefined ? { sources } : {}),
        ...(overrides?.recall ? { recall: overrides.recall } : {}),
      };

      const initialRecord = createTurnRecord(turn);
      set((prev) => ({
        turns: [...prev.turns, initialRecord],
        activeTurnId: turnId,
        draftText: overrides?.text !== undefined ? prev.draftText : '',
        conversations: prev.conversations.map((c) =>
          c.conversationId === prev.conversationId ? { ...c, preview: text, updatedAt: '刚刚' } : c,
        ),
      }));
      if (overrides?.text === undefined) {
        markWorkspaceDirty(['draftText'], true);
      }

      const appliedEffects = new Set<string>();
      try {
        for await (const event of get().host.run(turn)) {
          let effect: AgentEffect | undefined;
          set((prev) => {
            if (prev.conversationId !== turn.conversationId || prev.activeTurnId !== turnId) return prev;
            const idx = prev.turns.findIndex((t) => t.turn.turnId === turnId);
            if (idx < 0) return prev;
            const applied = applyTurnEvent(prev.turns[idx], event);
            if (applied.ignored) return prev;
            if (event.type === 'activity' && event.activity.state === 'done' &&
                event.activity.effect && !appliedEffects.has(event.activity.id)) {
              effect = event.activity.effect;
              appliedEffects.add(event.activity.id);
            }
            const nextTurns = prev.turns.slice();
            const record = applied.record;
            if (event.type === 'delta' && event.text.trim()) {
              record.lastTextAt = performance.now();
            } else if (event.type === 'approval' || event.type === 'activity' ||
                       event.type === 'context' || event.type === 'end') {
              record.lastTextAt = undefined;
            }
            nextTurns[idx] = record;

            let boardBlocks = prev.boardBlocks;
            let boardOrder = prev.boardOrder;
            let highlightedBlockId = prev.highlightedBlockId;
            if (applied.boardPatch) {
              const { blockId, markdown } = applied.boardPatch;
              boardBlocks = {
                ...prev.boardBlocks,
                [blockId]: { blockId, markdown, turnId, updatedAt: Date.now() },
              };
              boardOrder = prev.boardOrder.includes(blockId)
                ? prev.boardOrder
                : [...prev.boardOrder, blockId];
              highlightedBlockId = blockId;
            }

            const isTerminal = event.type === 'end';
            return {
              turns: nextTurns,
              boardBlocks,
              boardOrder,
              highlightedBlockId,
              activeTurnId: isTerminal ? null : prev.activeTurnId,
            };
          });
          if (effect) await applyAgentEffect(effect, turn);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : '流式通道异常中断';
        set((prev) => ({
          activeTurnId: prev.activeTurnId === turnId ? null : prev.activeTurnId,
          turns: prev.turns.map((t) =>
            t.turn.turnId === turnId ? failTurnRecord(t, message) : t,
          ),
        }));
      } finally {
        set((prev) => ({
          activeTurnId: prev.activeTurnId === turnId ? null : prev.activeTurnId,
        }));
      }

      if (state.host.listConversations) await get().refreshSpaces();
      return get().turns.find((t) => t.turn.turnId === turnId) ?? null;
    },

    async cancelActiveTurn() {
      const { activeTurnId, host } = get();
      if (!activeTurnId) return;
      try {
        await host.cancel(activeTurnId);
      } catch {
        // Host stream handles final terminal state
      }
    },

    async decideApproval(turnId, requestId, allow) {
      set((prev) => ({
        turns: prev.turns.map((t) =>
          t.turn.turnId === turnId ? markApprovalDecision(t, requestId, 'deciding') : t,
        ),
      }));
      try {
        await get().host.decide(requestId, allow);
        set((prev) => ({
          turns: prev.turns.map((t) =>
            t.turn.turnId === turnId
              ? markApprovalDecision(t, requestId, allow ? 'allowed' : 'denied')
              : t,
          ),
        }));
      } catch (error) {
        set((prev) => ({
          turns: prev.turns.map((t) =>
            t.turn.turnId === turnId
              ? markApprovalDecision(
                  t,
                  requestId,
                  'error',
                  error instanceof Error ? error.message : '授权回执失败',
                )
              : t,
          ),
        }));
      }
    },

    openAssessmentEditor: (assessmentEditorTurnId) => set({ assessmentEditorTurnId }),

    async requestAssessment(request) {
      const host = get().host;
      if (typeof host.assess !== 'function') {
        set((prev) => ({
          assessmentsByTurn: {
            ...prev.assessmentsByTurn,
            [request.turnId]: {
              status: 'failed',
              request,
              error: '当前宿主未提供独立评估接口。',
              updatedAt: Date.now(),
            },
          },
        }));
        return;
      }

      set((prev) => ({
        assessmentEditorTurnId: null,
        assessmentsByTurn: {
          ...prev.assessmentsByTurn,
          [request.turnId]: {
            status: 'loading',
            request,
            updatedAt: Date.now(),
          },
        },
      }));

      try {
        const result = await host.assess(request);
        set((prev) => ({
          assessmentsByTurn: {
            ...prev.assessmentsByTurn,
            [request.turnId]: {
              status: 'completed',
              request,
              report: result.report,
              judgment: result.judgment,
              updatedAt: Date.now(),
            },
          },
        }));
        await get().refreshRoute();
        await get().refreshAbilities();
      } catch (error) {
        set((prev) => ({
          assessmentsByTurn: {
            ...prev.assessmentsByTurn,
            [request.turnId]: {
              status: 'failed',
              request,
              error: error instanceof Error ? error.message : '独立评估未能完成。',
              updatedAt: Date.now(),
            },
          },
        }));
      }
    },

    async refreshRoute() {
      const { host, conversationId } = get();
      if (!host.route) return;
      set({ routeLoading: true, routeError: null });
      try {
        const snap = await host.route(conversationId);
        if (conversationId !== get().conversationId) return;
        set({
          routeSnapshot: snap,
          routeLoading: false,
          routeError: null,
          filteredAbilities: snap.evidence,
        });
      } catch (error) {
        if (conversationId !== get().conversationId) return;
        set({
          routeLoading: false,
          routeError: error instanceof Error ? error.message : '读取学习路线失败',
        });
      }
    },

    async dispatchRouteAction(action) {
      const { host, conversationId } = get();
      if (!host.changeRoute) {
        set({ routeError: '当前宿主未提供路线调整接口。' });
        return;
      }
      set({ routeLoading: true, routeError: null });
      try {
        const snap = await host.changeRoute(conversationId, action);
        if (conversationId !== get().conversationId) return;
        set({
          routeSnapshot: snap,
          routeLoading: false,
          routeError: null,
          filteredAbilities: snap.evidence,
        });
        if (snap.restored) await restorePoint(snap.restored);
      } catch (error) {
        if (conversationId !== get().conversationId) return;
        set({
          routeLoading: false,
          routeError: error instanceof Error ? error.message : '更新学习路线失败',
        });
      }
    },

    async branchToShortLesson(title) {
      const s = get();
      const point: ReturnPoint = {
        ...(s.source
          ? {
              page: {
                resourceId: s.source.resourceId,
                revision: s.source.revision,
                page: s.currentPage,
              },
            }
          : {}),
        ...(s.selectedAnchor ? { selection: s.selectedAnchor } : {}),
        scrollTop: s.scrollByPage[s.currentPage] ?? 0,
        draft: s.draftText,
        activity: s.activity,
        ...(s.customInstruction.trim() ? { customInstruction: s.customInstruction.trim() } : {}),
        ...(s.helpCeiling !== undefined ? { helpCeiling: s.helpCeiling } : {}),
      };
      await get().dispatchRouteAction({
        type: 'branch',
        title: title.trim() || '临时补课短课',
        point,
      });
    },

    async refreshAbilities(abilityArg, dueOnlyArg) {
      const state = get();
      const ability = abilityArg !== undefined ? abilityArg : state.abilityFilter;
      const dueOnly = dueOnlyArg !== undefined ? dueOnlyArg : state.dueOnlyFilter;
      set({ abilityFilter: ability, dueOnlyFilter: dueOnly });
      if (!state.host.abilities) {
        const list = state.routeSnapshot?.evidence ?? [];
        const nowIso = new Date().toISOString();
        set({
          filteredAbilities: list.filter((ev) => {
            if (ability !== 'all' && ev.ability !== ability) return false;
            if (dueOnly && (!ev.due || ev.due > nowIso)) return false;
            return true;
          }),
        });
        return;
      }
      try {
        const records = await state.host.abilities(state.conversationId, {
          scope: state.scope,
          ...(ability !== 'all' ? { ability } : {}),
          ...(dueOnly ? { dueOnly: true } : {}),
        });
        set({ filteredAbilities: records });
      } catch (error) {
        set({
          routeError: error instanceof Error ? error.message : '查询能力证据失败',
        });
      }
    },

    async fetchCoaching(turn) {
      const { host } = get();
      if (!host.coaching) return;
      try {
        const coachingHint = await host.coaching(turn);
        set({ coachingHint });
      } catch {
        // non-blocking hint
      }
    },

    async refreshResearch() {
      const { host, conversationId, researchSnapshot: prevSnap, soundEnabled } = get();
      if (!host.research) return;
      set({ researchLoading: true, researchError: null });
      try {
        const snap = await host.research(conversationId);
        if (conversationId !== get().conversationId) return;
        if (prevSnap) {
          for (const task of snap.tasks) {
            const old = prevSnap.tasks.find((t) => t.id === task.id);
            if (task.status === 'completed' && old && old.status !== 'completed') {
              playTaskDoneSound(task.id, soundEnabled);
            }
          }
        }
        set({ researchSnapshot: snap, researchLoading: false, researchError: null });
      } catch (error) {
        if (conversationId !== get().conversationId) return;
        set({
          researchLoading: false,
          researchError: error instanceof Error ? error.message : '获取研究与任务状态失败',
        });
      }
    },

    async saveResearchQuestion(original, questionId) {
      const { host, conversationId } = get();
      if (!host.saveQuestion) {
        set({ researchError: '当前宿主未提供独立问题保存接口。' });
        return null;
      }
      set({ researchLoading: true, researchError: null });
      try {
        const saved = await host.saveQuestion(conversationId, original, questionId);
        await get().refreshResearch();
        return saved;
      } catch (error) {
        set({
          researchLoading: false,
          researchError: error instanceof Error ? error.message : '保存问题失败',
        });
        return null;
      }
    },

    async startResearchTask(request) {
      const { host, conversationId } = get();
      if (!host.startResearch) {
        set({ researchError: '当前宿主未提供后台研究接口。' });
        return;
      }
      set({ researchLoading: true, researchError: null });
      try {
        await host.startResearch(conversationId, request);
        await get().refreshResearch();
      } catch (error) {
        set({
          researchLoading: false,
          researchError: error instanceof Error ? error.message : '启动研究任务失败',
        });
      }
    },

    async controlResearchTask(taskId, action) {
      const { host, conversationId } = get();
      if (!host.controlResearch) {
        set({ researchError: '当前宿主未提供任务控制接口。' });
        return;
      }
      set({ researchLoading: true, researchError: null });
      try {
        await host.controlResearch(conversationId, taskId, action);
        await get().refreshResearch();
      } catch (error) {
        set({
          researchLoading: false,
          researchError: error instanceof Error ? error.message : '控制任务失败',
        });
      }
    },

    async setBackgroundExitPolicy(backgroundExitPolicy) {
      const { host } = get();
      if (!host.setExitPolicy) return;
      try {
        await host.setExitPolicy(backgroundExitPolicy);
        set({ backgroundExitPolicy, researchError: null });
      } catch (error) {
        set({ researchError: error instanceof Error ? error.message : '同步退出策略到宿主失败' });
      }
    },

    async refreshMemory(queryArg) {
      const state = get();
      const query = queryArg !== undefined ? queryArg : state.memoryQuery;
      if (!state.host.memory) return;
      set({ memoryQuery: query, memoryLoading: true, memoryError: null });
      try {
        const snap = await state.host.memory(state.conversationId, query.trim() || undefined);
        if (state.conversationId !== get().conversationId) return;
        set({ memorySnapshot: snap, memoryLoading: false, memoryError: null });
      } catch (error) {
        if (state.conversationId !== get().conversationId) return;
        set({
          memoryLoading: false,
          memoryError: error instanceof Error ? error.message : '读取记忆中心失败',
        });
      }
    },

    setMemoryQuery: (memoryQuery) => set({ memoryQuery }),

    async dispatchMemoryAction(action) {
      const { host, conversationId } = get();
      if (!host.updateMemory) {
        set({ memoryError: '当前宿主未提供记忆更新接口。' });
        return;
      }
      set({ memoryLoading: true, memoryError: null, memoryNotice: null });
      try {
        const snap = await host.updateMemory(conversationId, action);
        if (conversationId !== get().conversationId) return;
        if (action.type === 'setRange' && host.listConversations) {
          await get().refreshLibrary();
          if (conversationId !== get().conversationId) return;
        }
        const noticeMap: Partial<Record<MemoryAction['type'], string>> = {
          withdraw: '已撤回该条记忆，重建索引时不会再召回。',
          revokeSource: '已撤销该来源的证据支持，保留其他独立来源。',
          rebuild: '已完成索引重建，已撤回记忆保持隐藏。',
          acceptEdit: '已采纳外部文件修改并同步缓存。',
          discardEdit: '已放弃该外部差异，保留当前记忆版本。',
          export: '已触发开放格式导出。',
          import: '已触发外部手稿目录导入检查。',
        };
        set({
          memorySnapshot: snap,
          memoryLoading: false,
          memoryError: null,
          memoryNotice: noticeMap[action.type] ?? null,
        });
      } catch (error) {
        set({
          memoryLoading: false,
          memoryError: error instanceof Error ? error.message : '更新记忆状态失败',
        });
      }
    },

    clearMemoryNotice: () => set({ memoryNotice: null }),

    createDialectica(claim, anchor = get().selectedAnchor, origin) {
      const relatedAnchor = anchor ?? undefined;
      // “以此句进入辨析”也能选中先前自动生成的核对请求，不能把请求当成新的个人观点。
      const fromExcerptTurn = !origin && relatedAnchor && get().turns.some(({ turn }) =>
        turn.materialPrompt && turn.ownReasoning === 'not_shared' && turn.selection === relatedAnchor && turn.text === claim,
      );
      const trimmed = fromExcerptTurn
        ? relatedAnchor.quote.trim() || `第 ${relatedAnchor.page} 页框选区域`
        : claim.trim();
      const id = `dia-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const entry: DialecticaEntry = {
        id,
        originalClaim: trimmed,
        createdAt: Date.now(),
        relatedAnchor,
        origin: fromExcerptTurn ? 'excerpt' : dialecticaOrigin({ origin, originalClaim: trimmed, relatedAnchor }),
        aiJudgment: '',
        consensus: [],
        disputedPremises: [],
        supportingEvidence: [],
        opposingEvidence: [],
        verificationQuestions: [],
        status: 'draft',
        revisions: [],
      };
      set((prev) => ({
        dialecticaItems: [entry, ...prev.dialecticaItems],
        activeDialecticaId: id,
        workspaceTab: 'dialectica',
        immersiveTab: prev.displayMode === 'immersive' ? 'dialectica' : prev.immersiveTab,
      }));
      markWorkspaceDirty(['dialecticaItems', 'activeDialecticaId', 'workspaceTab'], true);
      return id;
    },

    setActiveDialectica: (activeDialecticaId) => {
      set({ activeDialecticaId });
      markWorkspaceDirty(['activeDialecticaId'], true);
    },

    async runDialecticaCompare(id) {
      const entry = get().dialecticaItems.find((item) => item.id === id);
      if (!entry || !entry.originalClaim.trim()) return;

      set((prev) => ({
        dialecticaItems: prev.dialecticaItems.map((item) =>
          item.id === id ? { ...item, status: 'comparing' } : item,
        ),
      }));

      const revision = entry.revisions.at(-1);
      const excerpt = dialecticaOrigin(entry) === 'excerpt';
      const onlyMaterial = excerpt && !revision;
      let text = entry.originalClaim;
      if (revision) {
        text = revision.text;
        const basis = excerpt && entry.revisions.length === 1 ? '判断依据' : '改判依据';
        if (revision.note) text += `\n\n${basis}：${revision.note}`;
      } else if (excerpt) {
        // 原句随 selection 单独传入，避免资料内容混进学生的请求和可执行指令。
        text = '请独立辨析这段待核原文。';
      }
      const turnResult = await get().submitTurn({
        text,
        activity: 'debate',
        action: 'compare',
        intent: onlyMaterial ? 'direct' : 'review',
        ownReasoning: onlyMaterial ? 'not_shared' : 'shared',
        ...(excerpt ? { materialPrompt: true } : {}),
        customInstruction: onlyMaterial
          ? '核对选段，不把摘录当作我的观点。请解释证据能说明什么、有哪些局限。'
          : '以本次陈述为准，独立判断，说明每项证据支持或质疑什么、有哪些局限。',
        selection: entry.relatedAnchor,
      });

      if (!turnResult) {
        set((prev) => ({
          dialecticaItems: prev.dialecticaItems.map((item) =>
            item.id === id ? { ...item, status: 'draft' } : item,
          ),
        }));
        markWorkspaceDirty(['dialecticaItems'], true);
        return;
      }

      if (turnResult.status === 'failed' || turnResult.status === 'cancelled') {
        set((prev) => ({
          dialecticaItems: prev.dialecticaItems.map((item) =>
            item.id === id
              ? {
                  ...item,
                  aiTurnId: turnResult.turn.turnId,
                  aiJudgment:
                    turnResult.text ||
                    (turnResult.status === 'cancelled' ? '辨析已由用户中断。' : `辨析失败：${turnResult.error ?? '未知错误'}`),
                  status: 'open',
                }
              : item,
          ),
        }));
        markWorkspaceDirty(['dialecticaItems'], true);
        return;
      }

      set((prev) => ({
        dialecticaItems: prev.dialecticaItems.map((item) =>
          item.id === id
            ? {
                ...item,
                aiTurnId: turnResult.turn.turnId,
                aiJudgment: turnResult.text,
                status: item.revisions.length === entry.revisions.length ? 'open' : 'revised',
              }
            : item,
        ),
      }));
      markWorkspaceDirty(['dialecticaItems'], true);
    },

    addDialecticaRevision(id, text, note) {
      const trimmed = text.trim();
      if (!trimmed) return;
      set((prev) => ({
        dialecticaItems: prev.dialecticaItems.map((item) =>
          item.id === id
            ? {
                ...item,
                status: 'revised',
                revisions: [...item.revisions, { text: trimmed, note: note.trim(), at: Date.now() }],
              }
            : item,
        ),
      }));
      markWorkspaceDirty(['dialecticaItems'], true);
    },

    setDialecticaStatus(id, status) {
      set((prev) => ({
        dialecticaItems: prev.dialecticaItems.map((item) =>
          item.id === id ? { ...item, status } : item,
        ),
      }));
      markWorkspaceDirty(['dialecticaItems'], true);
    },
  }));
  return storeApi;
}
