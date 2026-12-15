import type { Activity, Anchor, Help, Scope, Turn } from "./v0.ts";
import type { PageRef } from "./v02.ts";

export type Ability = "explain" | "derive" | "compare" | "implement" | "critique";
export interface ReturnPoint {
  page?: PageRef;
  selection?: Anchor;
  scrollTop: number;
  draft: string;
  activity: Activity;
  customInstruction?: string;
  helpCeiling?: Help;
}
export interface RouteNode {
  id: string;
  title: string;
  requires: string[];
  branchFrom?: string;
  status: "ready" | "visiting" | "paused" | "skipped" | "done";
}
export interface RouteProposal { title: string; reason: string; steps: string[] }
export interface AbilityRecord {
  id: string; turnId: string; conversationId: string; ability: Ability; goal: string;
  quote: string; hints?: string; task?: string; reason: string; status: "pending" | "partial" | "insufficient" | "supported" | "assisted" | "counter" | "withdrawn";
  verification?: "failed"; // 评估输出或引文未核对成功，不是对学生的能力判断
  due?: string; // ISO
}
export interface StudyLink { kind: "domain" | "project" | "course" | "question" | "source" | "conversation"; id: string }
export interface RouteSnapshot {
  nodes: RouteNode[]; current?: string; links: StudyLink[];
  returnPoint?: ReturnPoint; restored?: ReturnPoint;
  proposal?: RouteProposal; evidence: AbilityRecord[];
  history: { at: string; action: string; title: string }[];
}
export type RouteAction =
  | { type: "add"; title: string; requires?: string[] }
  | { type: "visit" | "skip" | "pause" | "resume" | "complete"; nodeId: string }
  | { type: "branch"; title: string; point: ReturnPoint }
  | { type: "return" | "merge" | "undo" | "accept" | "reject" }
  | { type: "propose"; proposal: RouteProposal }
  | { type: "link" | "unlink"; target: StudyLink }
  | { type: "correct"; evidenceId: string; reason: string };
export interface Coaching {
  instruction: string; cards: string[]; suggestion?: RouteProposal; review?: string;
}
export type Coach = (input: { turn: Turn; route: RouteSnapshot; availableCards: {id:string;summary:string}[] }) => Coaching;
export interface TeacherHint {turnId:string; text:string; kind:"answer"|"board"}
export type AssessmentJudgment = Pick<AbilityRecord, "quote" | "status" | "reason" | "due" | "verification">;
export type JudgeEvidence = (input: { answer: Turn; goal: string; report: string; hints?: string; teacherHints?:TeacherHint[]; ability: Ability; now: string }) => AssessmentJudgment;
export interface LearningHost {
  route(conversationId: string): Promise<RouteSnapshot>;
  changeRoute(conversationId: string, action: RouteAction): Promise<RouteSnapshot>;
  coaching(turn: Turn): Promise<Coaching>;
  abilities(conversationId: string, filter?: {scope?: Scope; ability?: Ability; dueOnly?: boolean}): Promise<AbilityRecord[]>;
}
