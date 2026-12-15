import type { RouteAction } from "./v03.ts";
export const branch: RouteAction = { type:"branch", title:"补排队论", point:{
  page:{resourceId:"a",revision:"r1",page:3}, scrollTop:80,draft:"我的判断",activity:"research",helpCeiling:2
}};
export const decline: RouteAction = {type:"reject"}; // 拒绝当前 proposal，原主线不变
