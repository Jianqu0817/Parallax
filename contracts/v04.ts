import type { SourceRef, SearchResult } from "./v02.ts";
export interface Question {
  id:string; original:string; conversationIds:string[]; created:string;
}
export interface ResearchRequest {
  questionId:string; scope:string; sources:SourceRef[];
  publicQuery?:string; // explicit public title keywords sent to Crossref
  experiment?: "rank-always" | "rank-sometimes"; // local synthetic replay
  review?: boolean; // independent Pi review on explicitly selected evidence
}
export interface ResearchTask extends ResearchRequest {
  id:string; conversationId:string;
  status:"running"|"waiting"|"paused"|"completed"|"cancelled"|"failed";
  stage:string; checkpoints:{at:string;detail:string}[];
  approval?:string; error?:string; evidence?:SearchResult;
  papers?:{title:string;url:string;abstract:string;year?:number}[];
  plan?:string; reviewText?:string; conflicts?:string[];
  artifact?:string; observation?:string; inference?:string; gaps?:string[];
}
export type ResearchAction = {type:"pause"|"resume"|"cancel"|"approve"|"deny"} |
  {type:"narrow";scope:string;sources:SourceRef[]; publicQuery?:string};
export interface ResearchSnapshot { questions:Question[]; tasks:ResearchTask[] }
export interface ResearchHost {
  research(id:string): Promise<ResearchSnapshot>; // id = conversationId, poll active tasks
  saveQuestion(id:string,original:string,questionId?:string):Promise<Question>; // with questionId link existing
  startResearch(id:string,request:ResearchRequest):Promise<ResearchTask>;
  controlResearch(id:string,taskId:string,action:ResearchAction):Promise<ResearchTask>;
}
