import type {ResearchRequest,ResearchAction} from "./v04.ts";
export const rank:ResearchRequest = {questionId:"q-1",scope:"仅比较排序，不改变准入",sources:[],experiment:"rank-always"};
export const decline:ResearchAction = {type:"deny"}; // 只拒绝待审批操作，不抹去已完成证据
