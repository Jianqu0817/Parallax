import type {MemoryAction} from "./v05.ts";
export const idea:MemoryAction = {type:"save",item:{kind:"idea",text:"降低误差未必改变排序",turnId:"t1"}};
export const isolate:MemoryAction = {type:"setRange",range:{mode:"isolated"}}; // 其他会话连标题也不返回
