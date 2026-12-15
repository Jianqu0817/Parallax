# 内置验算

宿主以 mathParameters 声明工具，调用 calculate(input, signal)。每次只提交一个表达式，例如：

    { "operation": "solve", "expression": "x^2-5*x+6=0" }

返回 JSON 字符串。仅在 ok 为 true 时引用 result、latex、steps 和 constraints；例如上式得到 {2, 3}，并有两次代入校验。ok 为 false 时 error 说明失败原因；取消抛出 AbortError。

| operation | 用途 | expression 示例 |
| --- | --- | --- |
| calculate | 精确算术 | 0.1+1/3 |
| simplify | 化简，保留原式条件 | (x^2-1)/(x-1) |
| expand | 展开 | (x+1)^2 |
| factor | 因式分解 | x^2-1 |
| solve | 一元实数方程；省去等号表示等于零 | x^2-5*x+6=0 |
| differentiate | 求导 | sin(x^2) |
| integrate | 不定积分，求导复核 | 2*x*cos(x^2) |

variable 默认 x，可换成 e 以外的小写单字母。限 180 字符，乘法写 *，整数次幂写 ^ 或 **；支持 pi、e、sqrt、exp、log、sin、cos、tan。程序仅接受受限算式，不运行模型提供的代码。

## 从仓库根目录运行

~~~powershell
uv sync --locked
node --test checks/math.test.mjs
pwsh -NoProfile -File services/math/build.ps1
~~~

源码用仓库 .venv；发行包将整个 dist/math-worker（包括 _internal）放到桌面主程序同级。构建从锁文件解析 SymPy，在临时环境中使用 PyInstaller。Node 直接启动单次计算进程，经标准输入输出传递 JSON；宿主负责 8 秒超时及取消，独立运行 worker 不启动计时器。

独立 Node 加载发行包的 `resources/app/host.mjs` 时，也按该文件的安装位置找到包根下的 `math-worker/math-worker.exe`，不使用启动目录或系统 Python。运行 `node checks/math-package.mjs` 可在隔离临时目录用 Pi 回环验证同一布局；加 `--rc2` 则读取现有 RC2 宿主包。

复用 [Classic 验算内核](../../reuse/classic_math/_math_engine.py)，参数约束沿用其 src/harness/tools_math.py，来源与许可范围见[复用清单](../../docs/05-delivery.md)。宿主子进程取代 Classic 的 Python 多进程包装，避免取消后遗留计算进程。
