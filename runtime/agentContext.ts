import type { Access, Turn, ToolActivity } from "../contracts/v0.ts";
import type { AgentEffect } from "../contracts/agent.ts";
import type { SourceRef } from "../contracts/v02.ts";
import type { TurnFiles } from "../services/turnFiles/index.ts";
import type { DesktopHost } from "./index.ts";
import type { openMemory } from "../services/memory/index.ts";

export interface ActionResult {
  data: unknown;
  detail: string;
  effect?: AgentEffect;
  links?: ToolActivity["links"];
}
export interface AgentContext {
  dataDir:string;
  root?:string;
  turn:Turn;
  signal:AbortSignal;
  files:TurnFiles;
  host:DesktopHost;
  memory:ReturnType<typeof openMemory>;
  online:boolean;
  access():Access;
  verifyWorkspace?():Promise<void>;
  deferDomains?(spaceId:string,domainIds:string[]):void;
  approve(operation:string, target:string):Promise<boolean>;
  writesBlocked():boolean;
  declineWrite(reason:string):void;
  permit(destination:string, value:string, personal?:boolean):Promise<void>;
  allows(ref:SourceRef):boolean;
  track(refs:SourceRef[],memoryIds?:string[]):void;
  run(id:string,label:string,task:()=>Promise<ActionResult>):Promise<{
    content:{type:"text";text:string}[];
    details:Record<string,never>;
  }>;
}
