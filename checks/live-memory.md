# 合成记忆的长短预算实测

在已配置主模型、当前进程已继承 `PARALLAX_API_KEY`，且获准发送两次请求时，从项目根目录手动运行：

```powershell
node checks/live-memory.mjs
```

脚本复制 `%LOCALAPPDATA%\Parallax\model.json` 到独立临时目录，使用相同模型和问题，先短后长各调用一次 Pi。每次新建内存会话，不带工具或个人资料。成功后仅写入 [artifacts/live-memory.json](../artifacts/live-memory.json)，按 `at` 判别本轮报告。脚本不加入自动检查。

- 合成时间线改编自 [B 的记忆用例](../intelligence/tests/memory.test.mjs)：猜想、固定排序的反例、修订、新准入策略的结果。另加一条同范围的天气预测记录作干扰。短、长预算分别为 640、3000 个 UTF-16 代码单元，只限制召回上下文。
- `pair.short`、`pair.long` 保存实际注入的 `context`、来源、当前记录 ID 和原始答案。对照答案时检查有没有把旧猜想当成现结论、把准入策略变化误归因于预测器，以及引用是否支持所述内容。
- `summary` 由 `compareMemoryRuns` 汇总。命中针对注入的四个预期来源；`stale` 只统计以当前状态注入的旧说法，`unrelated` 统计无关注入。三者不评价生成答案对错。
- `inputTokens` 取 Pi 回报的 `usage.input`，缓存读写另列。首答时间从提交提示前计至首个非空白可见文本片段，不计召回与会话初始化。若任一侧缺少用量或首答时间，配对均值留空。单次对照不能推断稳定性能差异。
