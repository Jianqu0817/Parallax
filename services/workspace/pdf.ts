import type { PageViewport, TextItem, TextStyle } from "unpdf/pdfjs";
import type { PageView, Region } from "../../contracts/v02.ts";

// 送给模型的整页和局部图均限制长边。局部图从 PDF 重新渲染，不放大阅读器的预览。
const imageEdge = 1536;
const cropRenderEdge = 3840;

export async function pdfPixels(bytes: Uint8Array, pageNumber: number, region?: Region, signal?: AbortSignal) {
  const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
  const pdf = await getDocumentProxy({ data: bytes, verbosity: 0 });
  try {
    const page = await pdf.getPage(pageNumber);
    const { width, height } = page.getViewport({ scale: 1 });
    const scale = region
      ? Math.min(imageEdge / Math.max(width * region.width, height * region.height),
          cropRenderEdge / Math.max(width, height))
      : imageEdge / Math.max(width, height);
    signal?.throwIfAborted();
    const png = await renderPageAsImage(pdf, pageNumber, {
      canvasImport: () => import("@napi-rs/canvas"), scale,
    });
    signal?.throwIfAborted();
    if (!region) return Buffer.from(png).toString("base64");

    const { createCanvas, loadImage } = await import("@napi-rs/canvas");
    const bitmap = await loadImage(Buffer.from(png));
    // 向框内取整，避免将选区以外的像素发给模型。
    const left = Math.ceil(bitmap.width * region.x);
    const top = Math.ceil(bitmap.height * region.y);
    const cropWidth = Math.floor(bitmap.width * (region.x + region.width)) - left;
    const cropHeight = Math.floor(bitmap.height * (region.y + region.height)) - top;
    if (cropWidth < 1 || cropHeight < 1) throw new Error("框选范围太小，请扩大选区。");
    const crop = createCanvas(cropWidth, cropHeight);
    crop.getContext("2d").drawImage(bitmap, -left, -top);
    return (await crop.encode("png")).toString("base64");
  } finally {
    await pdf.loadingTask.destroy();
  }
}

// PDF 坐标以文字基线为原点。先沿基线取四角，再由同一页的 viewport 处理裁切和旋转。
function textBox(item: TextItem, style: TextStyle, viewport: PageViewport): Region {
  const [a, b, , , x, y] = item.transform;
  const angle = Math.atan2(b, a) - (style.vertical ? Math.PI / 2 : 0);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const width = style.vertical ? item.height : item.width;
  const height = style.vertical ? item.width : item.height;
  const top = height * (style.ascent ?? 0.8);
  const corners = [0, width].flatMap(along => [top - height, top].map(up =>
    viewport.convertToViewportPoint(x + along * cos - up * sin, y + along * sin + up * cos)));
  const xs = corners.map(point => Math.min(1, Math.max(0, point[0] / viewport.width)));
  const ys = corners.map(point => Math.min(1, Math.max(0, point[1] / viewport.height)));
  const left = Math.min(...xs);
  const upper = Math.min(...ys);
  return { x: left, y: upper, width: Math.max(...xs) - left, height: Math.max(...ys) - upper };
}

export async function renderPdf(view: PageView, bytes: Uint8Array): Promise<PageView> {
  const { getDocumentProxy, inspectPages, renderPageAsImage } = await import("unpdf");
  const pdf = await getDocumentProxy({ data: bytes, verbosity: 0 });
  try {
    const page = await pdf.getPage(view.page);
    const viewport = page.getViewport({ scale: 1 });
    const image = await renderPageAsImage(pdf, view.page, {
      canvasImport: () => import("@napi-rs/canvas"), toDataURL: true,
      scale: Math.min(2, 2400 / Math.max(viewport.width, viewport.height)),
    });
    if (!view.text.trim()) {
      const { pages } = await inspectPages(pdf, { pages: [view.page] });
      if (!pages[0].imageCount && !await hasInk(image)) {
        return { ...view, image, status: "empty", detail: "此页为空白页。" };
      }
      const kind = pages[0].imageCoverage > 0.8 ? "疑似扫描页" : "图像页";
      return { ...view, image, status: "image_only", detail: `${kind}，无可提取的文字。未做 OCR，框选只记录位置。` };
    }
    const { items, styles } = await page.getTextContent();
    const spans: PageView["spans"] = [];
    for (const item of items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const region = textBox(item, styles[item.fontName], viewport);
      if (region.width > 0 && region.height > 0) spans.push({ text: item.str, region });
    }
    return { ...view, image, spans, detail: "仅提取文字层；图表可框选定位，未做 OCR 或图像解读。" };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

// 区分没有文字层的图与空白区域，不将像素解释成文字。
async function hasInk(image: string, region: Region = { x: 0, y: 0, width: 1, height: 1 }) {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const bitmap = await loadImage(Buffer.from(image.slice(image.indexOf(",") + 1), "base64"));
  const left = Math.floor(bitmap.width * region.x);
  const top = Math.floor(bitmap.height * region.y);
  const width = Math.ceil(bitmap.width * (region.x + region.width)) - left;
  const height = Math.ceil(bitmap.height * (region.y + region.height)) - top;
  const context = createCanvas(width, height).getContext("2d");
  context.drawImage(bitmap, -left, -top);
  return context.getImageData(0, 0, width, height).data.some(value => value < 250);
}

export async function selectedQuote(view: PageView, region: Region): Promise<string> {
  if (!view.image) throw new Error(view.detail ?? "只能在 PDF 页图上框选。");
  if (view.status === "empty") throw new Error("空白页没有可引用的内容。");
  // 双栏或表格的文本顺序可能不连续。只引用框内最长的连续原文，不拼接跨栏文字。
  let cursor = 0;
  let start = 0;
  let end = 0;
  let quote = "";
  for (const span of view.spans) {
    const index = view.text.indexOf(span.text, cursor);
    if (index === -1) throw new Error("页图文字与快照不符，请重新导入。");
    cursor = index + span.text.length;
    const box = span.region;
    if (box.x >= region.x + region.width || box.y >= region.y + region.height ||
        box.x + box.width <= region.x || box.y + box.height <= region.y) continue;
    if (view.text.slice(end, index).trim()) start = index;
    end = cursor;
    if (end - start > quote.length) quote = view.text.slice(start, end).trim();
  }
  if (!quote && !await hasInk(view.image, region)) throw new Error("框选区域为空白，请重新框选。");
  return quote;
}
