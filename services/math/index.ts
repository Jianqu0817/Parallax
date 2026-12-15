import { execFile } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

// Classic src/harness/tools_math.py: MathArgs, without Python's provider layer.
export const mathParameters = Type.Object({
  operation: Type.Enum([
    "calculate", "simplify", "expand", "factor", "solve", "differentiate", "integrate",
  ], {
    type: "string",
    description: "精确算术、化简、展开、因式分解、一元实数方程、求导或不定积分。",
  }),
  expression: Type.String({
    minLength: 1, maxLength: 180, pattern: "^[a-zA-Z0-9+*/.() =^-]+$",
    description: "乘法写 *，整数幂写 ^ 或 **。支持 pi、e、sqrt、exp、log、sin、cos、tan。仅 solve 可写等式，如 x^2-5*x+6=0。",
  }),
  variable: Type.Optional(Type.String({
    pattern: "^[a-df-z]$", default: "x", description: "除 e 外的单个小写字母，默认 x。",
  })),
}, { additionalProperties: false });

function workerCommand() {
  if (process.versions.electron && !("defaultApp" in process && process.defaultApp)) {
    return {
      executable: join(dirname(process.execPath), "math-worker", "math-worker.exe"),
      args: [],
    };
  }
  // Node QA imports the same installed host without launching Parallax.exe.
  // Resolve only its fixed package layout, never a worker on PATH or in cwd.
  if (!process.versions.electron && import.meta.url.endsWith("/resources/app/host.mjs")) {
    return { executable: resolve(import.meta.dirname, "../../math-worker/math-worker.exe"), args: [] };
  }
  const venv = resolve(import.meta.dirname, "../../.venv");
  return {
    executable: join(venv, process.platform === "win32" ? "Scripts/python.exe" : "bin/python"),
    args: ["-I", "-B", join(import.meta.dirname, "worker.py")],
  };
}

export async function calculate(
  input: Static<typeof mathParameters>, signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted();
  if (!Value.Check(mathParameters, input)) {
    return JSON.stringify({
      ok: false, error: "请检查操作、表达式或变量名。表达式限 180 字符，变量为除 e 外的小写字母。",
    });
  }
  // One direct child, so timeout and cancellation both stop the actual SymPy operation.
  const { executable, args } = workerCommand();
  return new Promise((resolve, reject) => {
    const child = execFile(executable, args, {
      cwd: dirname(executable), windowsHide: true, timeout: 8_000, signal,
      env: { SystemRoot: process.env.SystemRoot },
    }, (error, stdout) => {
      if (error?.name === "AbortError") return reject(error);
      if (error) {
        const reason = error.killed
          ? "计算超时，请将表达式拆成较小的步骤。"
          : "本地计算进程不可用，未获得核验结果。";
        return resolve(JSON.stringify({ ok: false, error: reason }));
      }
      resolve(stdout);
    });
    child.stdin?.end(JSON.stringify(input));
  });
}
