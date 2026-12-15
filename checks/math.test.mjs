import assert from "node:assert/strict";
import test from "node:test";
import { calculate } from "../services/math/index.ts";

test("一元方程保留代入校验和原式定义域", async () => {
  const answer = JSON.parse(await calculate({ operation: "solve", expression: "x^2-5*x+6=0" }));
  assert.equal(answer.result, "{2, 3}");
  assert.match(answer.steps.at(-1), /代入 x = 3/);
  assert.ok(answer.latex);
  const excluded = JSON.parse(await calculate({ operation: "solve", expression: "(x^2-1)/(x-1)=2" }));
  assert.equal(excluded.result, "EmptySet");
  assert.ok(excluded.constraints.includes("x - 1 != 0"));
});

test("验算拒绝额外参数、越界输入及语法白名单外的调用", async () => {
  for (const fields of [
    { operation: "exec" }, { expression: "1".repeat(181) }, { variable: "e" }, { path: "." },
    { expression: "1;2" }, { expression: "open(1)" }, { expression: "(2^100)^100" },
  ]) {
    const input = { operation: "calculate", expression: "1", ...fields };
    const reply = JSON.parse(await calculate(input));
    assert.equal(reply.ok, false);
    assert.match(reply.error, /请检查|只允许|只支持/);
  }
});

test("取消正在运行的验算不返回伪结果", async () => {
  const controller = new AbortController();
  const pending = calculate({ operation: "calculate", expression: "1/3" }, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});
