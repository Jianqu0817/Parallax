import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { recognizeImage } from "../services/ocr/index.ts";

function image(...lines) {
  const canvas = createCanvas(960, 240);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "black";
  ctx.font = '46px "Microsoft YaHei"';
  lines.forEach((line, index) => ctx.fillText(line, 34, 76 + 84 * index));
  return canvas;
}

const windows = { skip: process.platform !== "win32" };

test("Windows OCR：本机语言包识别中英 PNG 与英文 JPEG", windows, async t => {
  for (const [language, mime, lines] of [
    ["zh-CN", "image/png", ["这里有中文和数字 2026", "Experimental data 12345"]],
    ["en-US", "image/jpeg", ["Paper reading 2026", "Experimental data 12345"]],
  ]) {
    await t.test(language, async sample => {
      const bytes = image(...lines).toBuffer(mime);
      const signal = new AbortController().signal;
      let result;
      try {
        result = await recognizeImage(bytes, signal, language);
      } catch (error) {
        if (error.message.includes("找不到对应的 Windows OCR 语言包")) return sample.skip(error.message);
        throw error;
      }
      sample.diagnostic(JSON.stringify(result));
      assert.equal(result.engine, "Windows.Media.Ocr");
      assert.equal(result.language.split("-")[0], language.split("-")[0]);
      assert.deepEqual(result.text.split(/\r?\n/), lines);
    });
  }
});

test("Windows OCR：区分空白图、损坏文件和不支持的语言", windows, async () => {
  const blank = image().toBuffer("image/png");
  const signal = new AbortController().signal;
  await assert.rejects(recognizeImage(blank, signal), /未识别出文字|找不到对应的 Windows OCR 语言包/);
  await assert.rejects(recognizeImage(blank.subarray(0, 15), signal), /无法读取图片/);
  await assert.rejects(recognizeImage(blank, signal, "zz-ZZ"), /找不到对应的 Windows OCR 语言包/);
});

test("Windows OCR：取消正在处理的图片", windows, async () => {
  const controller = new AbortController();
  const pending = recognizeImage(image("Paper reading").toBuffer("image/png"), controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});
