# 公开原文阅读

宿主获准联网后调用 `readWeb(url, { signal, page, offset })`。结果的 `url` 是最终地址，`text` 是正文片段。网页用 `pdfUrl` 标出元数据声明的全文链接，不自动打开。PDF 从第 1 页开始，返回 `page/pages`，无文字层时看 `detail`。同一页或同一网页有 `nextOffset` 时，把它作为下次的 `offset`；翻页时重置偏移量。续读会重新请求原文，不缓存或落盘。

参考 [ZCode 的搜索与网页读取分工](https://zcode.z.ai/cn/docs/mcp-services)，不用其远端 MCP 或密钥。直接访问目标站点，以 [htmlparser2](https://github.com/fb55/htmlparser2) 提取静态正文，复用 [unpdf](https://github.com/unjs/unpdf) 在内存中按页取字。不会运行网页脚本、登录、加载嵌入资源或做 OCR。PDF 下载上限 24 MiB，网页和纯文本 4 MiB，压缩前后均限量；单次返回最多 12,000 个 UTF-16 码元。

按 [OWASP 的服务器端请求防护建议](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)，每次跳转都用 [tldts](https://github.com/remusao/tldts) 核对公开后缀，并用 [ipaddr.js](https://github.com/whitequark/ipaddr.js) 检查连接实际使用的整组地址。系统代理可能使用 [198.18.0.0/16 虚拟映射](https://wiki.metacubex.one/en/config/dns/)；该段只允许以公开域名通过 HTTPS 访问，须通过原主机证书验证，实际出口由本机代理管理。拒绝 IP 字面量、非标准端口、URL 用户名密码、常见令牌参数和 HTTPS 降级。不附带浏览器身份。

离线检查：`node --test checks/web-reader.test.mjs`。公开样例：[arXiv 摘要](https://arxiv.org/abs/1706.03762) → 全文第 2 页（共 15 页）；[W3C 规范](https://www.w3.org/TR/PNG/) → 重定向后的静态正文；[RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.txt) → 纯文本续读。
