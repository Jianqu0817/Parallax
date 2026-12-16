import { Activity, useState } from 'react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import type { ImmersiveTab } from '../state/workbenchStore.ts';
import { DialecticaPanel } from './DialecticaPanel.tsx';
import { LibraryPanel } from './LibraryPanel.tsx';
import { MemoryPanel } from './MemoryPanel.tsx';
import { NotesPanel } from './NotesPanel.tsx';
import { ResearchPanel } from './ResearchPanel.tsx';
import { RoadmapPanel } from './RoadmapPanel.tsx';

const forms = {
  library: LibraryPanel, roadmap: RoadmapPanel, research: ResearchPanel,
  memory: MemoryPanel, dialectica: DialecticaPanel, notes: NotesPanel,
};

// A tool may open a document while the learner is editing a different panel.
// Preserve those forms without running hidden panels' effects or sharing drafts across chats.
export function DraftPanels({ tab }: { tab: ImmersiveTab }) {
  const conversationId = useWorkbenchStore(s => s.conversationId);
  const [visited, setVisited] = useState<string[]>([]);
  if (tab in forms && !visited.includes(tab)) setVisited([...visited, tab]);
  return Object.entries(forms).map(([id, Panel]) => visited.includes(id) && (
    <Activity key={conversationId + ':' + id} mode={id === tab ? 'visible' : 'hidden'}>
      <Panel />
    </Activity>
  ));
}
