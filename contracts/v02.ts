import type { Anchor, SourceInfo } from "./v0.ts";

export type SourceRef = Pick<SourceInfo, "resourceId" | "revision">;
export interface Region { x: number; y: number; width: number; height: number } // fractions, top left = 0,0
export type PageRef = SourceRef & { page: number };
export type Stage = "registered" | "indexed" | "initial" | "deep" | "verified" | "failed";
export interface DocumentInfo extends SourceInfo {
  grant?: "conversation" | "project" | "domain";
  stage: Stage;
  current: boolean;
  status?: string;
  indexedPages: number;
  format: "pdf" | "text";
}
export interface PageView extends PageRef {
  text: string;
  image?: string; // PNG data URL, PDF only
  status: "text" | "image_only" | "empty" | "failed";
  detail?: string;
  spans: { text: string; region: Region }[];
}
export interface PageBlock extends PageRef {
  title: string;
  text: string;
  lexicalScore?: number;
  semanticScore?: number; // absent if no model; cosine similarity
}
export interface SearchInput {
  query: string;
  sources: SourceRef[]; // explicitly requested versions; [] = active library
}
export interface RetrievalInput extends SearchInput { blocks: PageBlock[] }
export interface Evidence {
  anchor: Anchor;
  reason: string;
  score: number;
  kind: "body" | "abstract" | "table" | "figure" | "caption" | "other";
  metric?: string;
  conditions?: string[];
}
export interface SearchResult {
  evidence: Evidence[];
  gaps: (SourceRef & { reason: string })[];
  limitations: string[];
}
export interface PaperCard extends SourceRef {
  title: string;
  summary: string;
  limitations: string[];
  evidence: Evidence[];
  correction?: string;
}
export type Retrieve = (input: RetrievalInput) => SearchResult;
export type BuildCard = (input: { source: SourceInfo; blocks: PageBlock[]; depth: "initial" | "deep" }) => PaperCard;

export interface LibraryHost {
  library(id: string): Promise<DocumentInfo[]>; // id = conversationId; includes previous revisions
  importSources(id: string, mode: "files" | "directory" | "refresh", grant?: "conversation" | "project" | "domain"): Promise<DocumentInfo[]>;
  pageView(id: string, ref: PageRef): Promise<PageView>;
  ocrPage(id:string, ref:PageRef, language?:string):Promise<{text:string;language:string;engine:string}>;
  selectRegion(id: string, ref: PageRef, region: Region): Promise<Anchor>; // quote empty for image only
  searchSources(id: string, request: SearchInput): Promise<SearchResult>;
  paperCard(id: string, source: SourceRef, action: "read" | "initial" | "deep" | "correct" | "verify", correction?: string): Promise<PaperCard | null>;
}
