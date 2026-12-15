# 普通对话的公开检索

宿主确认可外发的关键词和服务后调用 `searchWeb(query, { kind, signal, zai? })`。返回的 `provider` 标明来源及部分失败；`results` 最多 10 条，每条带标题、原链接、最多 600 字符的摘要和可用日期。网页摘要和论文题录供老师选取原文，不是已核对的原文。取消会中断请求，全部失败抛错，检索成功但无命中返回空数组。

| 用途 | 发往哪里 |
| --- | --- |
| `web`，不传 `zai` | [Mwmbl v2](https://api.mwmbl.org/api/v2/docs)，[匿名额度](https://developer.mwmbl.org/)按 IP 每月 1,000 次、每秒 1 次。中文覆盖较弱，含汉字的检索词也发往[中文维基百科](https://www.mediawiki.org/wiki/API:REST_API/Reference#Search_pages)。 |
| `web`，传 `zai` | 只向选定的[国际站](https://docs.z.ai/api-reference/tools/web-search) `https://api.z.ai/api/paas/v4/web_search` 或[国内站](https://docs.bigmodel.cn/api-reference/工具-api/网络搜索) `https://open.bigmodel.cn/api/paas/v4/web_search` 发送查询和对应 API 密钥。走普通 API，按服务商计费，不使用 [Coding Plan MCP](https://docs.z.ai/devpack/faq)，失败不换源。 |
| `papers` | 复用 [Praxis 的 Crossref 题名检索](../praxis/README.md)，并行查询 [arXiv](https://info.arxiv.org/help/api/user-manual.html)，保留 DOI 和预印本版本。可直接提供 `arXiv:2309.06180v1`。不使用模型密钥。 |

在项目根目录运行 `node --test checks/search-web.test.mjs`，默认离线，付费协议用回环服务验证。设置 `$env:PARALLAX_CHECK_WEB_SEARCH="1"` 会另用公开样例实查 Python 教程、反向传播及 PagedAttention，不调用付费端点。
