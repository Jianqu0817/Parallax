# Windows x64 桌面与安装程序

按根 README 安装锁定依赖和 Electron，确保 web 的独立依赖已就绪。开发时在仓库根目录执行：

~~~powershell
npm run build:math
npm run check:desktop
npm run build:release
npm run check:package -- --release
npm run check:workbench -- --release
foreach ($scenario in 'v0.2','v0.3','v0.4','v0.5') { node checks/version.mjs $scenario --release }
node checks/context-desktop.mjs --release
node checks/rc2-project.mjs --release
~~~

## Windows 安装程序

发布构建将 `web/brand-icon.mjs` 的多分辨率图标打入 Parallax.exe，窗口、托盘、安装与卸载程序共用这套资源。项目桌面用例使用本机 QA 论文目录下的 PolyKV 与 CSR 原件（文件名见 `checks/rc2-project.mjs`）。安装后也可用 `node checks/rc2-project.mjs "--installed=完整的Parallax.exe路径"` 对安装副本做隔离检查。

编译器使用 [electron-builder 的 NSIS 3.13 Windows 包](https://github.com/electron-userland/electron-builder-binaries/releases/tag/nsis%402.0.4)。首次准备，在 PowerShell 7 从项目根执行，确认 GitHub 发布证明验证通过后再解包：

~~~powershell
$tools = "artifacts/nsis"
New-Item -ItemType Directory -Force $tools | Out-Null
gh release download nsis@2.0.4 -R electron-userland/electron-builder-binaries --pattern nsis-bundle-3.13.tar.gz --dir $tools
gh release verify-asset nsis@2.0.4 "$tools/nsis-bundle-3.13.tar.gz" -R electron-userland/electron-builder-binaries
if ($LASTEXITCODE) { throw "NSIS 包来源验证失败" }
tar -xf "$tools/nsis-bundle-3.13.tar.gz" -C $tools nsis-bundle/windows
$env:NSISDIR = (Resolve-Path "$tools/nsis-bundle/windows").Path
npm run build:installer
~~~

后续使用同一工具目录，只需设置 NSISDIR，先运行 build:release，再运行 build:installer。安装程序位于 `dist/Parallax-<版本>-win-x64-Setup.exe`，程序安装在当前账户的 `%LOCALAPPDATA%\Programs\Parallax\app`，工作区在独立位置，卸载不清除学习数据。

- **打包范围。** 工作台依赖就绪后加 `--web`，以 `web/src/mount.tsx` 为入口并复制 `web/public/`。教学策略与独立评估提示由运行时直接引用，不需要额外开关。省去 `--web` 只做宿主验证，启动时提示工作台未接入。构建先写入临时目录，已有包保留为 `dist/desktop-*.previous`。
- **启动和存储。** 整个 `dist/v1.0.0/` 一起使用，含 `math-worker/` 和运行依赖。默认数据目录 `%LOCALAPPDATA%\Parallax`，可用 `PARALLAX_DATA_DIR` 隔离测试。模型由[宿主](../runtime/HANDOFF.md)配置；页面仅得到 WorkbenchHost。工作台按原会话 ID 恢复，浏览器数据在独立的 `browser/` 中。重复启动激活原窗口。研究运行中关闭窗口可留在托盘；明确退出取消前台回合，并保存研究检查点。
- **版本。** build:release 从锁文件取版本并写入独立目录。检查命令附加 --release 时，v0.2 至 v0.5 仅表示功能场景，均针对当前版本；不加则仍测试历史包。普通 build:desktop 默认输出 dist/Parallax。真实 API 另需授权与配置，参见[本版记录](../docs/07-release-1.0.md)。
- **技术取舍。** 借鉴 Classic 的单窗口和关闭处理。用 [Electron 预编译包](https://www.electronjs.org/docs/latest/tutorial/application-distribution)（45.7.0，MIT）直接运行 Pi，省去独立 Node 进程及本地 HTTP 服务。按 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security)使用沙箱、隔离上下文和仅限主窗口本地页面的 IPC；不向页面开放通用调用、文件路径和任意导航。
- **验证。** Windows 本机上，`check:desktop` 用合成文件和回环端点跑真实 Electron、Pi、IPC 和重开恢复；`check:package` 在临时副本复测，并验证子进程求根结果 `{2, 3}` 进入下一次模型请求。两者均替换工作台和系统选框的交互，交付包不含探针。另已验证单实例、窗口退出、同源小Z资料／场景／字体可读、宿主脚本不可经资源协议访问。实际工作台操作、真实模型及干净机验收由集成阶段记录。
