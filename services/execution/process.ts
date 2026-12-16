import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { DEFAULT_MAX_BYTES } from "@earendil-works/pi-coding-agent";

const windows = process.platform === "win32";
const system32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
export const terminal = windows ? "PowerShell" : "sh";

// Resolve before approval, not via the child cwd. In particular, never pick up
// a python.exe dropped into the project in place of the user's interpreter.
function executable(name: string) {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    const path = join(dir, name);
    try {
      const file = statSync(path, { throwIfNoEntry: false });
      if (file?.isFile() && file.size) return path;
    } catch (error) {
      // WindowsApps execution aliases may deny stat even when later PATH entries work.
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EACCES" && code !== "EPERM") throw error;
    }
  }
}

export function prepareCommand(kind: "python" | "terminal", source: string) {
  if (!source.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/u.test(source)) {
    throw new Error("请输入非空且不含隐藏控制符的代码。");
  }
  if (kind === "python") {
    const program = executable(windows ? "python.exe" : "python3");
    if (!program) throw new Error("未找到 Python 3，请检查本机 Python 安装和 PATH。");
    return { program, args: ["-I", "-B", "-X", "utf8", "-"], input: source };
  }
  if (!windows) return { program: "/bin/sh", args: ["-c", source] };
  const program = executable("pwsh.exe") ?? join(system32, "WindowsPowerShell/v1.0/powershell.exe");
  const command = "[Console]::OutputEncoding = [Text.Encoding]::UTF8\n" + source;
  return { program, args: ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command] };
}

function environment() {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["PATH", "PATHEXT", "SystemRoot", "ComSpec", "TEMP", "TMP", "HOME", "USERPROFILE",
    "LOCALAPPDATA", "APPDATA", "ProgramFiles", "ProgramFiles(x86)", "LANG"]) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

// One foreground process tree for both tools. Pi's PowerShell runner adds
// -ExecutionPolicy Bypass; leave the machine's policy in force instead.
export async function runCommand(command: ReturnType<typeof prepareCommand>, cwd: string,
  timeout: number, signal: AbortSignal) {
  signal.throwIfAborted();
  const env = environment();
  const child = spawn(command.program, command.args, { cwd, env, windowsHide: true, detached: !windows });
  const output = Buffer.alloc(DEFAULT_MAX_BYTES);
  let size = 0;
  let truncated = false;
  function collect(chunk: Buffer) {
    const written = chunk.copy(output, size);
    size += written;
    if (written < chunk.length) truncated = true;
  }
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  child.stdin.on("error", () => {}); // interpreter may exit before consuming stdin
  child.stdin.end(command.input);

  function stop() {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    if (windows) {
      execFile(join(system32, "taskkill.exe"), ["/T", "/F", "/PID", String(child.pid)],
        { windowsHide: true, timeout: 5000, env }, error => { if (error) child.kill(); });
    } else {
      try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    }
  }
  const deadline = AbortSignal.timeout(timeout * 1000);
  const cancellation = AbortSignal.any([signal, deadline]);
  cancellation.addEventListener("abort", stop, { once: true });
  // Don't wait indefinitely on a pipe inherited by a background program.
  child.once("exit", () => {
    setTimeout(() => {
      child.stdout.destroy();
      child.stderr.destroy();
    }, 200).unref();
  });
  try {
    const [exitCode] = await once(child, "close") as [number | null];
    signal.throwIfAborted();
    return { ok: exitCode === 0 && !deadline.aborted, exitCode, timedOut: deadline.aborted,
      output: output.toString("utf8", 0, size), truncated };
  } finally {
    cancellation.removeEventListener("abort", stop);
  }
}
