# Clair · 澄明｜Gemini 的品牌输入

[返回 UI 任务书](../../local/ui-gemini-rc2.md) · [原型播放](Parallax.html) · [21 条题句与出处](题句与说明.md)

直接使用下列文件，不依赖 artifacts/。本目录是设计输入，Gemini 仅将运行需要的文件复制或适配到 web/。不要把整个设计稿、演示站和视频编进产品。

| 文件 | 用途 |
| --- | --- |
| [B.svg](B.svg) | 唯一独立图标。标准画布 120 × 120。适合侧栏收起、等待、关于页 |
| [B-horizontal.svg](B-horizontal.svg) | Parallax 工作台横标，文字为矢量路径 |
| [B-signature.svg](B-signature.svg) | P A R A L L A X 竖排组合，校准开场最终帧 |
| [brand.json](brand.json) | 以 motto 为固定格言，quotes 为 21 条出处独立的选句；不要把 url 或 note 显示为互动控件 |
| [motion-reference.mjs](motion-reference.mjs) | 从用户选择的第二版独立样稿提取的纯绘制函数，不执行音频、定时器或网络请求。宿主渲染器参考，不作跨目录运行时依赖 |
| [full.wav](full.wav) / [short.wav](short.wav) / [done.wav](done.wav) | 首次启动、日常启动、后台长任务完成音，48 kHz 单声道 |
| [完整版](Parallax-B.mp4) / [精简版](Parallax-B-short.mp4) | 设计比对用，结尾留帧不是启动时长 |
| [浅色定格](Poster.png) / [深色选句](Reading.png) / [题句放映](题句放映.html) | 静态排版与文字可读性对照。放映仅供审阅，不复制到生产 |

**绘制参考。** 在浏览器里调用 draw(canvas, seconds, mode, dark, motto, quote)。mode 为 full 或 short；时间以秒为单位，从 0 渲染到 2.6 或 1；不传 quote 时显示品牌格言。格言里的双破折号就是换行位置，不要自行改写。使用 drawMark(ctx, seconds, dark, true) 绘制加载标志：调用端先把坐标系按 120 × 120 缩放并在帧前清空。参考文件使用浏览器 Path2D，不在 Node 主进程执行。音频和位置过渡由接入侧处理，播放完或组件卸载后释放动画帧和声音资源。

**颜色。** 原标 B 的填色分别为 #47D6C8、#1987CF、#084E84。品牌识别色不随主题任意改变，深色对照采用 #61E7D8、#47B3EB、#2365A0，字标保证深浅对比。横标与启动组合采用不同文件名，避免 Windows 忽略大小写后相互覆盖。
