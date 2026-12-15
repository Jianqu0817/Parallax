import { createContext, useContext } from 'react';
import { useStore, type StoreApi } from 'zustand';
import type { DemoHostController } from '../host/demoHost.ts';
import type { WorkbenchState } from './workbenchStore.ts';

export const WorkbenchStoreContext = createContext<StoreApi<WorkbenchState> | null>(null);
export const DemoControllerContext = createContext<DemoHostController | null>(null);

export function useWorkbenchStore<T>(selector: (state: WorkbenchState) => T): T {
  const store = useContext(WorkbenchStoreContext);
  if (!store) {
    throw new Error('WorkbenchStoreContext is missing.');
  }
  return useStore(store, selector);
}

export function useDemoController(): DemoHostController | null {
  return useContext(DemoControllerContext);
}
