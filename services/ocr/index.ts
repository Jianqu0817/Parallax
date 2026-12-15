import { execFile } from "node:child_process";
import { dirname, join } from "node:path";

// Windows PowerShell 5.1 hosts WinRT. Keep the script constant: image bytes travel
// over stdin, never via a command line, file, screen capture or clipboard.
const recognize = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$ocr = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$language = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]
$decoder = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$bitmap = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$result = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]

# Adapt the IAsyncOperation<T> overload, not IAsyncAction or progress overloads.
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1'
}
function Await-Result($operation, [type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  $task.GetAwaiter().GetResult()
}

$data = [IO.MemoryStream]::new()
[Console]::OpenStandardInput().CopyTo($data)
$data.Position = 0
$stream = [IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($data)
try {
  $image = Await-Result ($decoder::CreateAsync($stream)) $decoder
  if ($image.PixelWidth -gt $ocr::MaxImageDimension -or $image.PixelHeight -gt $ocr::MaxImageDimension) {
    exit 11
  }
  $pixels = Await-Result ($image.GetSoftwareBitmapAsync()) $bitmap
} catch { exit 12 }

if ($env:OCR_LANGUAGE) {
  $engine = $ocr::TryCreateFromLanguage($language::new($env:OCR_LANGUAGE))
} else {
  $engine = $ocr::TryCreateFromLanguage($language::new('zh-CN'))
  if (!$engine) { $engine = $ocr::TryCreateFromUserProfileLanguages() }
}
if (!$engine) { exit 13 }
$page = Await-Result ($engine.RecognizeAsync($pixels)) $result
$lines = foreach ($line in $page.Lines) { $line.Text }
[Console]::Write((@{ language = $engine.RecognizerLanguage.LanguageTag; text = $lines -join [Environment]::NewLine } | ConvertTo-Json -Compress))
`;

export async function recognizeImage(
  bytes: Uint8Array, signal: AbortSignal, language?: string,
): Promise<{ text: string; language: string; engine: string }> {
  signal.throwIfAborted();
  const systemRoot = process.env.SystemRoot;
  if (process.platform !== "win32" || !systemRoot) throw new Error("本地 OCR 需要 Windows 10 或更高版本。");
  if (language && !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(language)) {
    throw new Error("请使用 OCR 语言代码，例如 zh-CN 或 en-US。");
  }
  const executable = join(systemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  const args = ["-NoProfile", "-NonInteractive", "-Command", recognize];
  const output = await new Promise<string>((resolve, reject) => {
    const child = execFile(executable, args, {
      cwd: dirname(executable), windowsHide: true, signal, timeout: 20_000,
      env: { SystemRoot: systemRoot, OCR_LANGUAGE: language?.toLowerCase() === "zh" ? "zh-CN" : language },
    }, (error, stdout) => {
      if (error?.name === "AbortError") return reject(error);
      if (error?.killed) return reject(new Error("本地 OCR 超时，请缩小识别区域。"));
      if (error?.code === 11) return reject(new Error("图片尺寸超过 Windows OCR 上限，请缩小图片。"));
      if (error?.code === 12) return reject(new Error("无法读取图片，请提供完整的 PNG 或 JPEG。"));
      if (error?.code === 13) return reject(new Error("找不到对应的 Windows OCR 语言包，请安装后再试或更换语言。"));
      if (error) return reject(new Error("本地 OCR 未能运行，请检查 Windows PowerShell 5.1 和系统 OCR 组件。"));
      resolve(stdout);
    });
    child.stdin?.on("error", () => reject(new Error("未能将图片传给本地 OCR。")));
    child.stdin?.end(bytes);
  });
  const result = JSON.parse(output);
  // WinRT inserts word separators even between adjacent Chinese characters.
  const text = result.text.trim().replace(/(?<=\p{Script=Han}) +(?=\p{Script=Han})/gu, "");
  if (!text) throw new Error("未识别出文字，请检查图片清晰度和识别语言。");
  return { text, language: result.language, engine: "Windows.Media.Ocr" };
}
