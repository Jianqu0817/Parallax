import type { AgentEffect, AgentHost } from "./agent.ts";
import type { LibraryHost, PageRef, Region, SourceRef } from "./v02.ts";
import type { Ability, LearningHost, AssessmentJudgment } from "./v03.ts";
import type { ResearchHost } from "./v04.ts";
import type { MemoryHost } from "./v05.ts";
import type { RC2Host } from "./rc2.ts";
export type Access = "read" | "autonomous" | "full";
export type Scope = { kind: "free" } | { kind: "domain" | "project" | "course"; id: string };
export type Activity = "auto" | "lesson" | "read" | "discuss" | "diagnose"
  | "socratic" | "teach_back" | "debate" | "experiment" | "practice" | "research" | "custom";
export type Help = 0 | 1 | 2 | 3 | 4 | 5;

export interface Anchor {
  resourceId: string;
  revision: string;
  page: number; // 从 1 开始
  quote: string;
  region?: Region;
}

export interface Turn {
  turnId: string;
  conversationId: string;
  scope: Scope;
  text: string;
  activity: Activity;
  customInstruction?: string;
  /** 发送时可见的界面位置，不授予额外资料权限，也不携带草稿。 */
  workbench?: { mode:string; panel:string; primary?:PageRef; secondary?:PageRef; boardVisible?:boolean };
  materialPrompt?: boolean; // 自动组装的资料内容不是学生授予的文件路径
  /** 用户明确选择的本轮信号。未选择时由宿主结合活动和动作提供默认值。 */
  intent?: LearningInput["intent"];
  ownReasoning?: LearningInput["ownReasoning"];
  helpCeiling?: Help;
  selection?: Anchor;
  sources?: SourceRef[]; // 本轮点名检索的文档版本
  recall?: { history:boolean; questionId?:string };
  action: "ask" | "compare" | "delegate"; // 用户的显式动作，不是授权凭据
}

// Antigravity 消费，Codex 实现。事件序号在每个 turnId 内从 1 单调递增。
export interface ToolActivity {
  effect?: AgentEffect;
  id:string;
  label:string;
  state:"running"|"done"|"failed"|"declined";
  detail?:string;
  links?:{title:string;url:string}[];
}
export type TurnEvent = { turnId: string; seq: number } & (
  | { type: "activity"; activity:ToolActivity }
  | { type: "context"; phase: "compacting" | "ready" }
  | { type: "delta"; text: string }
  | { type: "source"; anchor: Anchor }
  | { type: "board"; blockId: string; markdown: string }
  | { type: "approval"; requestId: string; operation: string; target: string }
  | { type: "end"; status: "completed" | "cancelled" | "failed"; reason?: string }
);

export interface SourceInfo {
  resourceId: string;
  revision: string;
  title: string;
  pages: number;
}

export interface AssessmentRequest {
  conversationId: string;
  turnId: string; // 用户选定的公开作答，由宿主取原文
  goal: string;
  task?: string;
  hints?: string;
  ability?: Ability; // 用户明确选定的评估维度；省略时默认 explain
}

export type ExitPolicy = "ask" | "continue" | "pause_on_exit";

export interface WorkbenchHost extends Partial<AgentHost>, Partial<LibraryHost>, Partial<LearningHost>, Partial<ResearchHost>, Partial<MemoryHost>, Partial<RC2Host> {
  onAgentChange?(listen:(conversationId:string)=>void):()=>void;
  voice?: import('./voice.ts').VoiceHost;
  open(scope: Scope, conversationId?: string): Promise<{
    conversationId: string; access: Access; history: { turn: Turn; events: TurnEvent[] }[];
  }>;
  setAccess(conversationId: string, requested: Access): Promise<Access>;
  openReference?(turnId:string,url:string):Promise<void>;
  resetLearningData?():Promise<void>;
  setExitPolicy?(policy: ExitPolicy):Promise<void>;
  run(turn: Turn): AsyncIterable<TurnEvent>;
  cancel(turnId: string): Promise<void>;
  decide(requestId: string, allow: boolean): Promise<void>;
  pickSource(conversationId: string): Promise<SourceInfo | null>;
  /** 可选的 v0 只读查询，旧工作台和内存演示仍可沿用原接口。 */
  listSources?(conversationId: string): Promise<SourceInfo[]>;
  getModelInfo?(): Promise<{ currentModelId: string | null; displayName: string }>;
  assess?(request: AssessmentRequest): Promise<{ conversationId: string; turnId: string; report: string; judgment?: AssessmentJudgment }>;
  readPage(resourceId: string, revision: string, page: number): Promise<string>;
}

// 云端 GPT 实现，Codex 调用。仅处理明确给出的教学信号，不分析材料中的命令。
export interface LearningInput {
  activity: Activity;
  action: Turn["action"] | "observe"; // 纯阅读没有发起回合
  intent: "direct" | "explore" | "review" | "unspecified";
  ownReasoning: "not_shared" | "shared";
  helpCeiling?: Help;
  customInstruction?: string;
}
export interface Guidance {
  respond: boolean;
  ceiling: Help;
  firstMove: "silent" | "answer" | "listen" | "clarify" | "challenge" | "collaborate" | "deliver";
  instruction: string;
}
export type ComposeGuidance = (input: Readonly<LearningInput>) => Guidance;
