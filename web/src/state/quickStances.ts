import type { Turn } from '../../../contracts/v0.ts';

// A shortcut sets existing controls. Derive its meaning from the same saved
// controls on send and on reopen; it is never evidence of a student's reasoning.
type Controls = Pick<Turn, 'activity' | 'action' | 'helpCeiling'>;
type Stance = Controls & { id: string; label: string; intent?: Turn['intent'] };

export const quickStances = [
  { id: 'auto', label: '自动', activity: 'auto', action: 'ask', helpCeiling: undefined },
  { id: 'hints_only', label: '只给线索', activity: 'socratic', action: 'ask', helpCeiling: 3, intent: 'direct' },
  { id: 'direct', label: '直接讲', activity: 'lesson', action: 'ask', helpCeiling: 4, intent: 'direct' },
  { id: 'listen_first', label: '听我说完再评', activity: 'diagnose', action: 'ask', helpCeiling: 1, intent: 'explore' },
  { id: 'review_my_view', label: '质疑我的观点', activity: 'debate', action: 'compare', helpCeiling: undefined, intent: 'review' },
] as const satisfies readonly Stance[];

export type QuickStance = typeof quickStances[number]['id'];

export function currentStance({activity, action, helpCeiling}: Controls): Stance | undefined {
  return quickStances.find(s => s.activity === activity && s.action === action && s.helpCeiling === helpCeiling);
}
