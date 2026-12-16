import type { Turn, WorkbenchHost } from '../../../contracts/v0.ts';
import type { DisplayMode, ImmersiveTab, WorkbenchState, WorkspaceTab } from './workbenchStore.ts';

export const modeLabels: Record<DisplayMode, string> = {
  focus: '专注工作台', immersive: '沉浸课堂', research: '纯研究',
};
export const workspaceLabels: Record<WorkspaceTab, string> = {
  library: '资料库', reader: '原文阅读', roadmap: '路线·认知', research: '问题·研究',
  memory: '记忆中心', board: '白板', dialectica: '辨析', notes: '手稿笔记',
};
export const classroomLabels: Record<ImmersiveTab, string> = {
  ...workspaceLabels, board: '板书', reader: '原文', roadmap: '路线', research: '研究',
  memory: '记忆', notes: '笔记', transcript: '对话',
};

export function documentCount(docs: WorkbenchState['libraryDocs']) {
  return new Set(docs.map(doc => doc.resourceId)).size;
}

export function tabAvailable(host: WorkbenchHost, tab: ImmersiveTab) {
  switch (tab) {
    case 'library': return !!host.library;
    case 'roadmap': return !!host.route;
    case 'research': return !!host.research;
    case 'memory': return !!host.memory;
    default: return true;
  }
}

export function workspacePanel(state: WorkbenchState) {
  const tab = tabAvailable(state.host, state.workspaceTab) ? state.workspaceTab : 'reader';
  if (tab !== 'reader' || state.source || state.boardOrder.length || state.dialecticaItems.length ||
      state.localNotes.length || state.searchResult) return tab;
  return null;
}

export function classroomPanel(state: WorkbenchState) {
  return tabAvailable(state.host, state.immersiveTab) ? state.immersiveTab : 'board';
}

// Keep views, drafts and document content local. A page reference describes the UI, not a grant.
export function turnWorkbench(state: WorkbenchState, selectionOnly: boolean): NonNullable<Turn['workbench']> {
  const mode = modeLabels[state.displayMode];
  const classroom = state.displayMode === 'immersive';
  if (classroom && state.soloCleanView) return { mode, panel: '纯享画面', boardVisible: false };
  const tab = classroom ? classroomPanel(state) : workspacePanel(state);
  if (!tab) return { mode, panel: '对话', boardVisible: false };
  const panel = classroom || tab === 'transcript' ? classroomLabels[tab] : workspaceLabels[tab];
  const { source, secondarySource } = state;
  if (tab !== 'reader' || !source) return { mode, panel, boardVisible: tab === 'board' };

  const view: NonNullable<Turn['workbench']> = { mode, panel, boardVisible: state.readerSplitBoard };
  if (selectionOnly) return view;
  if (!state.pageLoading && !state.pageError) {
    view.primary = { resourceId: source.resourceId, revision: source.revision, page: state.currentPage };
  }
  if (state.dualReadEnabled && secondarySource && state.secondaryPageView &&
      !state.secondaryPageLoading && !state.secondaryPageError) {
    view.secondary = {
      resourceId: secondarySource.resourceId, revision: secondarySource.revision, page: state.secondaryPage,
    };
  }
  return view;
}
