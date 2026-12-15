import { DEMO_CONVERSATIONS, createDemoHost } from './host/demoHost.ts';
import { mountWorkbenchWithOptions } from './mount.tsx';

declare global {
  interface Window {
    __PARALLAX_DEMO__?: ReturnType<typeof createDemoHost>['demo'];
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  const demoHost = createDemoHost({ chunkDelayMs: 90 });
  window.__PARALLAX_DEMO__ = demoHost.demo;

  mountWorkbenchWithOptions(
    rootEl,
    demoHost,
    {
      isDemoMode: true,
      initialConversations: DEMO_CONVERSATIONS,
      initialConversationId: 'demo-01',
      initialScope: { kind: 'free' },
    },
    demoHost.demo,
  );
}
