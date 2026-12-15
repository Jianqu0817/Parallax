import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HistoryStore } from "../../runtime/history.ts";

test("提示只取此前同会话相关公开内容，排除撤权、异版和泛题重合", t => {
  const dir = mkdtempSync(join(tmpdir(), "teacher-hints-"));
  const store = new HistoryStore(dir);
  t.after(() => {
    store.db.close();
    rmSync(dir, {recursive:true});
  });
  const scope = {kind:"free"};
  const {conversationId} = store.open(scope);
  const task = "比较两篇论文的量化误差";
  const answer = {
    scope, conversationId, turnId:"student", activity:"teach_back", action:"ask",
    text:"量化前两个分数的排序可能翻转。", sources:[{resourceId:"paper",revision:"v2"}],
  };
  function teacher(turnId, change={}, text=answer.text) {
    store.begin({...answer,turnId,text:"比较两篇论文的实验时长",...change});
    store.record({turnId,seq:1,type:"delta",text});
  }
  teacher("other",store.open(scope));
  teacher("old",{sources:[{resourceId:"paper",revision:"v1"}]});
  teacher("topic",{},"只看运行时长即可。");
  teacher("revoked");
  store.record({turnId:"revoked",seq:2,type:"source",anchor:{resourceId:"withdrawn"}});
  store.db.prepare("INSERT INTO revoked_sources VALUES(?)").run("withdrawn");
  const proof = "先按顺序写下两项。选定一个很小的扰动。只要间距更小，顺序就会交换。";
  teacher("exact-task",{text:task},proof);
  teacher("same",{},answer.text+"另一件事暂不讨论。");
  store.begin(answer);
  teacher("later");
  assert.deepEqual(store.teacherHints(answer,task),[
    {turnId:"same",kind:"answer",text:answer.text},
    {turnId:"exact-task",kind:"answer",text:proof},
  ]);
});
