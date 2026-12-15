import type { WorkbenchHost } from "./v0.ts";
export async function resume(host:Required<WorkbenchHost>) {
  const {id} = await host.changeSpace({type:"create",kind:"project",name:"排序研究"});
  const {conversationId} = await host.open({kind:"project",id});
  await host.importSources(conversationId,"directory","project");
  await host.saveWorkspace(conversationId,{draftText:"等待时间",helpCeiling:3,
    localNotes:[{id:"n1",createdAt:1,text:"计时口径"}]});
  return host.loadWorkspace(conversationId);
}
export async function restricted(host:Required<WorkbenchHost>) {
  const {conversationId} = await host.open({kind:"free"});
  return host.importSources(conversationId,"files","project"); // rejects before opening picker
}
