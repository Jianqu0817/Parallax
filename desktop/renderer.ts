import type { Scope, WorkbenchHost } from "../contracts/v0.ts";
import type { WindowBridge } from "./bridge.ts";

declare global {
  interface Window { parallax: WindowBridge }
}

interface WorkbenchEntry {
  mountWorkbench(root: HTMLElement, host: WorkbenchHost): () => void;
  mountWorkbenchWithOptions?(root: HTMLElement, host: WorkbenchHost, options: {
    initialConversations: Awaited<ReturnType<WindowBridge["recent"]>>;
    initialScope: Scope;
    initialConversationId: string;
    isDemoMode: false;
  }): () => void;
}

export async function mount(entry: WorkbenchEntry) {
  const { recent, ...bridge } = window.parallax;
  const host: WorkbenchHost = {
    ...bridge,
    run(turn) {
      return { [Symbol.asyncIterator]: () => bridge.run(turn) };
    },
  };
  const root = document.getElementById("root")!;
  const conversations = await recent();
  const latest = conversations[0];
  const unmount = latest && entry.mountWorkbenchWithOptions
    ? entry.mountWorkbenchWithOptions(root, host, {
        initialConversations: conversations, initialScope: latest.scope,
        initialConversationId: latest.conversationId, isDemoMode: false,
      })
    : entry.mountWorkbench(root, host);
  window.addEventListener("pagehide", unmount, { once: true });
}
