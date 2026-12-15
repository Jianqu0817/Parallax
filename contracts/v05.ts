import type { Anchor } from "./v0.ts";
export type MemoryKind = "idea"|"preference"|"opinion"|"ability"|"claim"|"observation"|"task"|"episode";
export interface MemoryInput {
  kind:MemoryKind; text:string; conditions?:string; questionId?:string;
  turnId?:string; anchor?:Anchor; taskId?:string; evidenceId?:string;
  supersedes?:string; revisionReason?:string; supports?:string; counters?:string;
  stable?:boolean; expiresAt?:number;
}
export interface MemoryItem extends MemoryInput {
  inherited?:boolean; // 关联领域的只读投影
  id:string; conversationId:string; at:number; author:string;
  status:"current"|"superseded"|"contested"|"expired"|"withdrawn"|"unsupported";
  sourceId:string; quote:string;
}
export type MemoryRange = {mode:"isolated"|"current"|"global"}|{mode:"selected";conversationIds:string[]};
export interface MemorySnapshot {
  range:MemoryRange; items:MemoryItem[]; changes:{id:string;before:string;after:string}[];
}
export type MemoryAction =
  | {type:"save";item:MemoryInput}
  | {type:"withdraw"|"acceptEdit"|"discardEdit";id:string}
  | {type:"revokeSource";sourceId:string}
  | {type:"setRange";range:MemoryRange}
  | {type:"rebuild"|"export"|"import"};
export interface MemoryHost {
  memory(id:string,query?:string):Promise<MemorySnapshot>;
  updateMemory(id:string,action:MemoryAction):Promise<MemorySnapshot>;
}
