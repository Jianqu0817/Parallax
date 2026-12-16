import type { Anchor, ToolActivity, Turn, TurnEvent } from '../../../contracts/v0.ts';

export type ApprovalStatus = 'pending' | 'deciding' | 'allowed' | 'denied' | 'error';

export interface ApprovalRecord {
  requestId: string;
  operation: string;
  target: string;
  status: ApprovalStatus;
  error?: string;
}

export type TurnStatus = 'streaming' | 'awaiting_approval' | 'completed' | 'cancelled' | 'failed';

export interface TurnRecord {
  turn: Turn;
  status: TurnStatus;
  compacting?: boolean;
  lastSeq: number;
  // Renderer clock only. History replay must not restart lip motion.
  lastTextAt?: number;
  text: string;
  sources: Anchor[];
  boardIds: string[];
  activities: ToolActivity[];
  approvals: ApprovalRecord[];
  endReason?: string;
  error?: string;
}

export interface BoardPatchResult {
  blockId: string;
  markdown: string;
  turnId: string;
}

export function createTurnRecord(turn: Turn): TurnRecord {
  return {
    turn,
    status: 'streaming',
    lastSeq: 0,
    text: '',
    sources: [],
    boardIds: [],
    activities: [],
    approvals: [],
  };
}

function sameAnchor(a: Anchor, b: Anchor): boolean {
  return a.resourceId === b.resourceId && a.revision === b.revision && a.page === b.page && a.quote === b.quote
    && a.region?.x === b.region?.x && a.region?.y === b.region?.y
    && a.region?.width === b.region?.width && a.region?.height === b.region?.height;
}

export function applyTurnEvent(
  record: TurnRecord,
  event: TurnEvent,
): { record: TurnRecord; boardPatch?: BoardPatchResult; ignored: boolean } {
  if (event.turnId !== record.turn.turnId) {
    return { record, ignored: true };
  }
  if (event.seq <= record.lastSeq) {
    return { record, ignored: true };
  }

  const base: TurnRecord = {
    ...record,
    lastSeq: event.seq,
  };

  switch (event.type) {
    case 'activity': {
      const activities = [...base.activities];
      const index = activities.findIndex((entry) => entry.id === event.activity.id);
      if (index === -1) activities.push(event.activity);
      else activities[index] = { ...activities[index], ...event.activity };
      return { record: { ...base, activities }, ignored: false };
    }
    case 'context':
      return { record: { ...base, compacting: event.phase === 'compacting' }, ignored: false };
    case 'delta': {
      return {
        record: {
          ...base,
          text: base.text + event.text,
        },
        ignored: false,
      };
    }
    case 'source': {
      const exists = base.sources.some((s) => sameAnchor(s, event.anchor));
      return {
        record: {
          ...base,
          sources: exists ? base.sources : [...base.sources, event.anchor],
        },
        ignored: false,
      };
    }
    case 'board': {
      const exists = base.boardIds.includes(event.blockId);
      return {
        record: {
          ...base,
          boardIds: exists ? base.boardIds : [...base.boardIds, event.blockId],
        },
        boardPatch: {
          blockId: event.blockId,
          markdown: event.markdown,
          turnId: event.turnId,
        },
        ignored: false,
      };
    }
    case 'approval': {
      const existing = base.approvals.find((a) => a.requestId === event.requestId);
      const approvals = existing
        ? base.approvals
        : [
            ...base.approvals,
            {
              requestId: event.requestId,
              operation: event.operation,
              target: event.target,
              status: 'pending' as const,
            },
          ];
      return {
        record: {
          ...base,
          status: 'awaiting_approval',
          approvals,
        },
        ignored: false,
      };
    }
    case 'end': {
      return {
        record: {
          ...base,
          status: event.status,
          compacting: false,
          endReason: event.reason,
          error: event.status === 'failed' ? event.reason || '执行失败' : base.error,
        },
        ignored: false,
      };
    }
  }
}

export function markApprovalDecision(
  record: TurnRecord,
  requestId: string,
  status: ApprovalStatus,
  error?: string,
): TurnRecord {
  const approvals = record.approvals.map((item) =>
    item.requestId === requestId ? { ...item, status, error } : item,
  );
  const waiting = approvals.some((item) =>
    item.status === 'pending' || item.status === 'deciding' || item.status === 'error',
  );
  return {
    ...record,
    status: record.status === 'awaiting_approval' && !waiting ? 'streaming' : record.status,
    approvals,
  };
}

export function failTurnRecord(record: TurnRecord, reason: string): TurnRecord {
  if (record.status === 'completed' || record.status === 'cancelled' || record.status === 'failed') {
    return record;
  }
  return {
    ...record,
    status: 'failed',
    compacting: false,
    endReason: reason,
    error: reason,
  };
}
