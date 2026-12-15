# 本地图片识字

宿主核对资料授权和版本后，将单张 PNG 或 JPEG 的字节传给 `recognizeImage(bytes, signal, language?)`。结果包括分行文字 `text`、实际识别语言 `language` 和引擎 `engine`。取消会抛出 `AbortError`；图片损坏、识别不到文字和缺语言包会给出不同提示。

省略语言时优先使用简体中文，再尝试系统偏好。实测同一张中英混排图，`zh-CN` 读到了两行，`en-US` 漏掉中文。纯英文可指定 `en-US`。引擎可能把「识别」读成「识另刂」，要保留页码和原图入口，不能把识别结果写回 PDF 文字层当作已核验引文。

实现借鉴 [PowerToys Text Extractor](https://learn.microsoft.com/windows/powertoys/text-extractor) 与 [Advanced Paste 的语言选择和识别流程](https://github.com/microsoft/PowerToys/blob/main/src/modules/AdvancedPaste/AdvancedPaste/Helpers/OcrHelpers.cs)（MIT），直接通过 Windows PowerShell 5.1 调用 [Windows.Media.Ocr](https://learn.microsoft.com/uwp/api/windows.media.ocr.ocrengine)。无需安装 PowerToys、另配密钥或打包模型。子进程只经标准输入接收图片，在内存解码和识别，不读取屏幕、剪贴板或用户文件，不联网。上层负责决定识别结果是否可传给模型。

在仓库根目录运行 `node --test checks/ocr.test.mjs`，使用合成图片调用本机引擎。缺少相应语言包的识别样本会标为跳过。
