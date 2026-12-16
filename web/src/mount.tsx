import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { WorkbenchHost } from '../../contracts/v0.ts';
import { App } from './App.tsx';
import type { DemoHostController } from './host/demoHost.ts';
import { DemoControllerContext, WorkbenchStoreContext } from './state/WorkbenchContext.tsx';
import { createWorkbenchStore, type WorkbenchOptions } from './state/workbenchStore.ts';

export function mountWorkbenchWithOptions(
  root: HTMLElement,
  host: WorkbenchHost,
  options?: WorkbenchOptions,
  demoController?: DemoHostController | null,
): () => void {
  const store = createWorkbenchStore(host, options);
  const unregisterBeforeClose = host.onBeforeClose?.(() =>
    store.getState().flushWorkspaceSave(undefined, { throwOnError: true }),
  );
  const unregisterAgent = host.onAgentChange?.(conversationId => {
    const current = store.getState();
    if (current.conversationId === conversationId && current.workspaceHydratedId === conversationId) {
      void current.updateAgentWorkspace();
    }
  });
  void store.getState().openConversation(
    options?.initialScope ?? { kind: 'free' },
    options?.initialConversationId,
  );

  const reactRoot = createRoot(root);
  reactRoot.render(
    <StrictMode>
      <WorkbenchStoreContext.Provider value={store}>
        <DemoControllerContext.Provider value={demoController ?? null}>
          <App />
        </DemoControllerContext.Provider>
      </WorkbenchStoreContext.Provider>
    </StrictMode>,
  );

  return () => {
    unregisterAgent?.();
    unregisterBeforeClose?.();
    store.getState().disposeStore();
    reactRoot.unmount();
  };
}

/**
 * Production Workbench entrypoint injected by the host (Codex / Electron / WebView).
 * Strictly isolated from demo data; never falls back to synthetic hosts.
 */
export function mountWorkbench(root: HTMLElement, host: WorkbenchHost): () => void {
  return mountWorkbenchWithOptions(root, host, { isDemoMode: false }, null);
}
