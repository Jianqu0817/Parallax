import type { PageRef } from "./v02.ts";
import type { ReturnPoint } from "./v03.ts";
import type { LocalNote, DialecticaEntry } from "./rc2.ts";

export interface AgentEffect {
  refresh?: ("spaces" | "library" | "route" | "research" | "memory" | "files" | "tasks")[];
  reader?: { primary:PageRef; secondary?:PageRef };
  note?: LocalNote;
  dialectica?: DialecticaEntry;
  restored?: ReturnPoint;
}
export interface FileRevision { id:string; at:number; label:string; path:string; undone?:boolean }
export type LibraryGrant = "conversation" | "project" | "domain";
export interface AgentJob {
  id:string;
  kind:"sync" | "review";
  title:string;
  status:"running" | "paused" | "failed" | "completed";
  detail:string;
  updatedAt:number;
  result?:string;
}
export interface AgentWorkspace {
  root?:string;
  trusted:boolean;
  autoSync:boolean;
  hasInstructions:boolean;
  skills:{name:string;description:string}[];
  history:FileRevision[];
  jobs:AgentJob[];
  issue?:string;
}
export type AgentChange =
  | {type:"bind"}
  | {type:"unbind"}
  | {type:"trust"; enabled:boolean}
  | {type:"autoSync"; enabled:boolean}
  | {type:"undo"; id:string}
  | {type:"sync"; grant:LibraryGrant}
  | {type:"pause"|"resume"; id:string};

export interface AgentHost {
  agentWorkspace(conversationId:string):Promise<AgentWorkspace>;
  changeAgentWorkspace(conversationId:string, action:AgentChange):Promise<AgentWorkspace>;
}
