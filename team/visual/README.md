# 视觉基线｜沿用 Classic 现在的方案

![Classic 当前雾蓝浅色沉浸课堂，作为本地迁移对照](mist-desktop.png)

图源：D:\LearnHarness-Classic\web\evidence\mist-desktop.png，2026-12-14 工作树现场已有截图（未跟踪），本地设计对照，不是 Parallax 实现截图。不要将整张截图当背景或放进云端交接包。

1. 直接从 [tokens.css](../../reuse/classic-web/web/src/theme/tokens.css) 取变量。浅雾底、暖白纸面 #FCFBF9、墨蓝正文 #1E293B；深色使用现有夜蓝纸面与柔白文字。默认雾蓝，保留松石、琥珀、鸢尾、蔷薇及明暗联动。
2. 保留纸面阅读层、细边高光、克制的悬浮工具条、中文无衬线界面与衬线阅读层、深绿板书、柔和动效和减少动态效果的设置。不要因为哲学命名换成黑金古典、赛博霓虹或全站图谱。
3. 专注工作台让正文居中，角色让出阅读空间；沉浸保留中央课件、左工具轨、右小Z、底部对白和分拍联动。纯研究视图收起角色后回收宽度。权限常驻易辨，不能被玻璃层遮盖。哲学名作副标，主按钮用「辨析」「查看原文」。
4. 本地参考：Classic 的 docs/DESKTOP_UI_REDESIGN_SPEC.md、web/src/theme/{StagePalette.tsx,stage-palette.css,MotionShell.tsx,AvatarRenderer.tsx}、web/src/components/classroom/GalgameStageView.tsx、web/src/app/classroom.css。旧文档中的执行指令与旧界面结构不覆盖 Parallax 的决定。角色、引擎和字体按原来源及授权核对后再接入。
5. 验收比较构图、层次与行为，不追求像素级克隆。缩窄窗口优先保留原文宽度、可操作输入和返回入口；宽屏不让工作台变成一墙卡片。
