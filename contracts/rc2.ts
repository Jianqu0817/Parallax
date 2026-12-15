import type { Activity, Anchor, Help, Scope, SourceInfo, Turn } from "./v0.ts";
import type { SourceRef } from "./v02.ts";

export type SpaceScope = Exclude<Scope,{kind:"free"}>;
export interface Space extends SpaceScope { name:string; archived:boolean; parentId?:string; domainIds?:string[]; deleted?:boolean }
export interface ConversationItem {
  conversationId:string; scope:Scope; preview:string; deleted?:boolean;
  notes:{id:string;text:string}[]; documents:SourceInfo[];
}
export type ConversationEdit = {type:"move";conversationId:string;scope:Scope}
  | {type:"trash"|"recover";conversationId:string};
export type SpaceEdit = {type:"create";kind:SpaceScope["kind"];name:string;parentId?:string;domainIds?:string[]}
  | {type:"domains";id:string;domainIds:string[]} | {type:"trash"|"recover";id:string}
  | {type:"rename";id:string;name:string} | {type:"archive"|"restore";id:string};
export interface LocalNote {
  id:string; text:string; createdAt:number; resourceId?:string; revision?:string;
  sourceTitle?:string; page?:number; quote?:string; savedToMemory?:boolean;
}
export interface ReaderHighlight extends Anchor {id:string; note?:string; createdAt:number}
export interface DialecticaEntry {
  origin?:'excerpt'|'student';
  id:string; originalClaim:string; createdAt:number; relatedAnchor?:Anchor; aiTurnId?:string;
  aiJudgment:string; consensus:string[]; disputedPremises:string[];
  supportingEvidence:{text:string;anchor?:Anchor}[]; opposingEvidence:{text:string;anchor?:Anchor}[];
  verificationQuestions:string[]; status:"draft"|"comparing"|"open"|"revised"|"suspended";
  revisions:{text:string;note:string;at:number}[];
}
type Bookmark = SourceRef & { title:string;page:number;scrollTop:number;quote?:string };
export interface WorkspaceState {
  draftText?:string; activity?:Activity; customInstruction?:string; helpCeiling?:Help|null;
  disableAutoRetrieval?:boolean;
  composerAction?:Turn["action"]; selectedCompareSources?:SourceRef[];
  source?:SourceInfo|null; secondarySource?:SourceInfo|null; dualReadEnabled?:boolean;
  openTabs?:SourceInfo[]; pageByDoc?:Record<string,number>; scrollByDocPage?:Record<string,number>;
  currentPage?:number; secondaryPage?:number; selectedAnchor?:Anchor|null;
  readingBookmark?:Bookmark|null; returnBookmark?:Bookmark|null;
  localNotes?:LocalNote[]; readerHighlights?:ReaderHighlight[]; dialecticaItems?:DialecticaEntry[];
  activeDialecticaId?:string|null; workspaceTab?:string;
}
export const studyPresets = {
  "study-500k": { contextWindow: 500_000, maxTokens: 65_536 },
  "study-1m": { contextWindow: 1_000_000, maxTokens: 65_536 },
} as const;
export function supportsStudyProfile(model: string) {
  return model.trim().toLowerCase() === "glm-5.3-flash";
}
export type SearchMode = "free" | "zai" | "off";
export function searchEndpoint(baseUrl:string):string|undefined {
  let url:URL;
  try { url=new URL(baseUrl); } catch { return; }
  if (url.origin==="https://api.z.ai" || url.origin==="https://open.bigmodel.cn")
    return url.origin+"/api/paas/v4/web_search";
}
export interface ModelSettings {
  searchMode?:SearchMode;
  model:string; baseUrl:string; api:"openai-completions"|"anthropic-messages";
  contextWindow?:number; maxTokens?:number;
  contextProfile?: keyof typeof studyPresets;
  thinking?: "server" | "enabled";
}
export interface DiscussionState {
  discussion: string;
  correction: string;
  estimatedInput?: number;
  maxOutput?: number;
  stopReason?: string;
  keptFrom?: string;
  inputTokens?: number;
  outputTokens?: number;
}
export interface RC2Host {
  getDiscussion(id:string): Promise<DiscussionState>;
  correctDiscussion(id:string, correction:string): Promise<DiscussionState>;
  listSpaces():Promise<Space[]>;
  listConversations():Promise<ConversationItem[]>;
  changeConversation(edit:ConversationEdit):Promise<void>;
  changeSpace(edit:SpaceEdit):Promise<Space>;
  loadWorkspace(id:string):Promise<WorkspaceState>; // {} when new
  saveWorkspace(id:string,patch:WorkspaceState):Promise<{savedAt:string}>;
  onBeforeClose(flush:()=>Promise<void>):()=>void;
  getModelSettings():Promise<ModelSettings & {hasKey:boolean}>;
  saveModelSettings(settings:ModelSettings & {apiKey?:string}):Promise<{hasKey:boolean}>;
  findInSource(id:string,source:SourceRef,query:string):Promise<{hits:Anchor[]; unavailablePages:number[]}>;
  revokeSource(id:string,resourceId:string):Promise<void>;
}
export const accessLabels = {
  read:"仅阅读：可提问与本地验算，不能写工作文件或启动研究。笔记与会话进度保存在本机。",
  autonomous:"自主权限：可读本轮指定路径并新建笔记。覆盖文件、对外发送私人内容、保存记忆和后台研究需确认。",
  full:"完全访问：自由对话也可直接另存手稿。覆盖文件、对外发送私人内容、保存记忆和后台研究仍需确认。",
};
