import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCanvas, Path2D } from '@napi-rs/canvas';

export const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256];

const COLOR_CYAN = '#47D6C8';
const COLOR_BLUE = '#1987CF';
const COLOR_DEEP = '#084E84';

// Exact 120x120 vector paths from public/brand/B.svg
const PATH_CYAN_120 = 'M36 36V17Q36 8 45 8H103Q112 8 112 17V75Q112 84 103 84H84V36Z';
const PATH_BLUE_120 = 'M36 36H17Q8 36 8 45V112H75Q84 112 84 103V84H36Z';
const PATH_DEEP_120 = 'M36 36H84V84H36V36ZM48 48V72H60A12 12 0 1 0 60 48Z';

/**
 * Render the Parallax brand symbol onto a transparent size x size canvas.
 * Sizes <= 32 snap boundaries to integer pixel coordinates so edges and the
 * center D-shaped keyhole stay crisp on light and dark taskbars.
 *
 * @param {number} size
 * @returns {import('@napi-rs/canvas').Canvas}
 */
export function renderBrandIconCanvas(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  if (size <= 32) {
    const m = Math.round((size * 8) / 120);
    const max = Math.round((size * 112) / 120);
    const s0 = Math.round((size * 36) / 120);
    const s1 = Math.round((size * 84) / 120);
    const r = Math.max(1, Math.round((size * 9) / 120));

    const k0 = Math.round((size * 48) / 120);
    const kc = Math.round((size * 60) / 120);
    const k1 = Math.round((size * 72) / 120);
    const kr = Math.max(1, Math.round((k1 - k0) / 2));

    const cyanPath = new Path2D(
      `M${s0} ${s0}V${m + r}Q${s0} ${m} ${s0 + r} ${m}H${max - r}Q${max} ${m} ${max} ${m + r}V${s1 - r}Q${max} ${s1} ${max - r} ${s1}H${s1}V${s0}Z`,
    );
    const bluePath = new Path2D(
      `M${s0} ${s0}H${m + r}Q${m} ${s0} ${m} ${s0 + r}V${max}H${s1 - r}Q${s1} ${max} ${s1} ${max - r}V${s1}H${s0}Z`,
    );
    const deepPath = new Path2D(
      `M${s0} ${s0}H${s1}V${s1}H${s0}V${s0}ZM${k0} ${k0}V${k1}H${kc}A${kr} ${kr} 0 1 0 ${kc} ${k0}Z`,
    );

    ctx.fillStyle = COLOR_CYAN;
    ctx.fill(cyanPath);
    ctx.fillStyle = COLOR_BLUE;
    ctx.fill(bluePath);
    ctx.fillStyle = COLOR_DEEP;
    ctx.fill(deepPath, 'evenodd');
  } else {
    ctx.save();
    ctx.scale(size / 120, size / 120);
    ctx.fillStyle = COLOR_CYAN;
    ctx.fill(new Path2D(PATH_CYAN_120));
    ctx.fillStyle = COLOR_BLUE;
    ctx.fill(new Path2D(PATH_BLUE_120));
    ctx.fillStyle = COLOR_DEEP;
    ctx.fill(new Path2D(PATH_DEEP_120), 'evenodd');
    ctx.restore();
  }

  return canvas;
}

/**
 * Encode a square RGBA canvas as a Windows ICO DIB frame (BITMAPINFOHEADER +
 * bottom-up 32-bit BGRA XOR mask + 4-byte padded 1bpp AND mask).
 *
 * @param {import('@napi-rs/canvas').Canvas} canvas
 * @param {number} size
 * @returns {Buffer}
 */
function encodeBmpIcoFrame(canvas, size) {
  const ctx = canvas.getContext('2d');
  const rgba = ctx.getImageData(0, 0, size, size).data;

  const headerSize = 40;
  const xorSize = size * size * 4;
  const andRowBytes = Math.ceil(size / 32) * 4;
  const andSize = andRowBytes * size;

  const buf = Buffer.alloc(headerSize + xorSize + andSize);

  // BITMAPINFOHEADER (40 bytes, little-endian)
  buf.writeUInt32LE(headerSize, 0); // biSize
  buf.writeInt32LE(size, 4); // biWidth
  buf.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  buf.writeUInt16LE(1, 12); // biPlanes
  buf.writeUInt16LE(32, 14); // biBitCount
  buf.writeUInt32LE(0, 16); // biCompression = BI_RGB
  buf.writeUInt32LE(xorSize + andSize, 20); // biSizeImage
  buf.writeInt32LE(0, 24); // biXPelsPerMeter
  buf.writeInt32LE(0, 28); // biYPelsPerMeter
  buf.writeUInt32LE(0, 32); // biClrUsed
  buf.writeUInt32LE(0, 36); // biClrImportant

  const xorOffset = headerSize;
  const andOffset = headerSize + xorSize;

  for (let row = 0; row < size; row++) {
    const srcY = size - 1 - row; // DIB rows are stored bottom-up
    for (let x = 0; x < size; x++) {
      const srcIdx = (srcY * size + x) * 4;
      const dstIdx = xorOffset + (row * size + x) * 4;
      const r = rgba[srcIdx];
      const g = rgba[srcIdx + 1];
      const b = rgba[srcIdx + 2];
      const a = rgba[srcIdx + 3];

      buf[dstIdx] = b;
      buf[dstIdx + 1] = g;
      buf[dstIdx + 2] = r;
      buf[dstIdx + 3] = a;

      if (a < 128) {
        const andByteIdx = andOffset + row * andRowBytes + (x >> 3);
        buf[andByteIdx] |= 0x80 >> (x & 7);
      }
    }
  }

  return buf;
}

/**
 * Pack rendered frames into a multi-resolution Windows ICO container.
 *
 * @param {Array<{ size: number, data: Buffer }>} frames
 * @returns {Buffer}
 */
function buildIcoBuffer(frames) {
  const count = frames.length;
  const headerSize = 6;
  const entrySize = 16;
  const dirSize = headerSize + count * entrySize;
  const totalDataSize = frames.reduce((sum, f) => sum + f.data.length, 0);

  const ico = Buffer.alloc(dirSize + totalDataSize);

  // ICONDIR header
  ico.writeUInt16LE(0, 0); // idReserved
  ico.writeUInt16LE(1, 2); // idType = 1 (icon)
  ico.writeUInt16LE(count, 4); // idCount

  let dataOffset = dirSize;
  for (let i = 0; i < count; i++) {
    const { size, data } = frames[i];
    const entryOffset = headerSize + i * entrySize;
    const dim = size >= 256 ? 0 : size;

    ico.writeUInt8(dim, entryOffset); // bWidth
    ico.writeUInt8(dim, entryOffset + 1); // bHeight
    ico.writeUInt8(0, entryOffset + 2); // bColorCount
    ico.writeUInt8(0, entryOffset + 3); // bReserved
    ico.writeUInt16LE(1, entryOffset + 4); // wPlanes
    ico.writeUInt16LE(32, entryOffset + 6); // wBitCount
    ico.writeUInt32LE(data.length, entryOffset + 8); // dwBytesInRes
    ico.writeUInt32LE(dataOffset, entryOffset + 12); // dwImageOffset

    data.copy(ico, dataOffset);
    dataOffset += data.length;
  }

  return ico;
}

/**
 * Generate parallax.png (256x256) and multi-size parallax.ico in outDir.
 *
 * @param {string} outDir
 * @returns {Promise<{ pngPath: string, icoPath: string }>}
 */
export async function writeBrandIcons(outDir) {
  const resolvedOutDir = path.resolve(outDir);
  await mkdir(resolvedOutDir, { recursive: true });

  let png256Buffer = null;
  const frames = [];

  for (const size of ICON_SIZES) {
    const canvas = renderBrandIconCanvas(size);
    if (size === 256) {
      png256Buffer = canvas.toBuffer('image/png');
      frames.push({ size, data: png256Buffer });
    } else {
      frames.push({ size, data: encodeBmpIcoFrame(canvas, size) });
    }
  }

  const icoBuffer = buildIcoBuffer(frames);
  const pngPath = path.join(resolvedOutDir, 'parallax.png');
  const icoPath = path.join(resolvedOutDir, 'parallax.ico');

  await Promise.all([
    writeFile(pngPath, png256Buffer),
    writeFile(icoPath, icoBuffer),
  ]);

  return { pngPath, icoPath };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const targetDir = process.argv[2] ?? path.resolve('public/brand');
  const result = await writeBrandIcons(targetDir);
  console.log(`Generated ${result.pngPath} and ${result.icoPath}`);
}
