# Praxis · 公开检索与合成回放

### 受托研究

宿主通过 tasks.ts 的 openResearch 接入 v04 协议。会话仅凭已知问题 ID 关联原话，不能读取或控制另一会话的任务。空资料列表不检索全库；非空先核对会话及版本。按需执行：本地取证和规划 → 单独批准合成回放 → 单独批准公开检索 → 用户明确勾选且有已核原句时，才提交独立模型审查。拒绝某步保留此前交件。收窄仅接受原资料子集；更改尚未执行的公开检索词需重新批准。

问题及关联在 workbench.sqlite 的 questions、question_links；research_tasks 以 id 和 conversation 查找，body 为 ResearchTask（含 checkpoints），state 为内部执行记录。实验 UUID 就是任务 ID。退出调用 close() 中止在途请求并等待暂停落库，再关资料库及 SQLite。重开不自动执行；恢复时先检查已发布产物，不重发无回执的模型请求。等待批准的任务无需在后台运行。

运行 node --test checks/praxis-tasks.test.mjs 可用临时数据库、真实本地资料服务与合成文件验证权限、暂停恢复、实验和证据合并。测试中的独立审查和在途网络使用替身。

### 两个固定执行器

- `searchPapers(query, signal)`：只传公开检索词。使用 [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) 的题名查询，免密钥，返回前 5 项中带题名和 DOI 的记录。缺少摘要时返回空字符串。题录用于找线索，不能替代全文证据。失败或取消抛错。
- `runExperiment(dataDir, runId, signal)`：每次委托使用宿主分配的固定 UUID，返回 `{path, summary}`。相对路径 `实验/<runId>.json` 保存合成标记、方法、原始输入、逐请求记录及完成时间；与手稿一样需要支持硬链接的文件系统。完整产物原子发布即为提交，之后收到取消也保留回执。
- `readExperiment(dataDir, runId)`：恢复时按原 UUID 查找，未发布返回 `null`。再次调用运行接口会复用已发布的回执。若先前检查点显示已完成但产物缺失，宿主应先提示核对，不把它当成新实验。

在项目根目录运行 `node --test checks/praxis.test.mjs`。PowerShell 中先设置 `$env:PARALLAX_CHECK_CROSSREF="1"` 可启用真实 Crossref 检索和取消测试；默认离线。公开样例为 PagedAttention（[DOI](https://doi.org/10.1145/3600006.3613165)）。合成回放与该论文无关：两预测器的平均绝对误差分别为 3 和 1 token，顺序均为 2、3、1，均按时交付 2/3。
