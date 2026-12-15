import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ICON_SIZES, writeBrandIcons } from '../brand-icon.mjs';

const WEB_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const EXPECTED_COLORS = [
  { name: 'cyan', r: 0x47, g: 0xd6, b: 0xc8 },
  { name: 'blue', r: 0x19, g: 0x87, b: 0xcf },
  { name: 'deep', r: 0x08, g: 0x4e, b: 0x84 },
];

function hasExactOpaqueColor(rgbaData, { r, g, b }) {
  for (let i = 0; i < rgbaData.length; i += 4) {
    if (
      rgbaData[i] === r &&
      rgbaData[i + 1] === g &&
      rgbaData[i + 2] === b &&
      rgbaData[i + 3] === 255
    ) {
      return true;
    }
  }
  return false;
}

test('writeBrandIcons generates valid multi-size parallax.ico and 256x256 transparent parallax.png', async () => {
  const tmpDir = await mkdtemp(path.join(WEB_DIR, '.tmp-brand-icon-'));
  try {
    const { pngPath, icoPath } = await writeBrandIcons(tmpDir);
    const [pngBuf, icoBuf] = await Promise.all([readFile(pngPath), readFile(icoPath)]);

    // Validate 256x256 PNG via signature and @napi-rs/canvas loadImage
    assert.ok(pngBuf.subarray(0, 8).equals(PNG_SIGNATURE), 'parallax.png must start with PNG signature');
    const img = await loadImage(pngBuf);
    assert.equal(img.width, 256);
    assert.equal(img.height, 256);

    const canvas = createCanvas(256, 256);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const pngData = ctx.getImageData(0, 0, 256, 256).data;

    const alphaAt = (x, y) => pngData[(y * 256 + x) * 4 + 3];
    // Four outer corners must stay 100% transparent
    assert.equal(alphaAt(0, 0), 0);
    assert.equal(alphaAt(255, 0), 0);
    assert.equal(alphaAt(0, 255), 0);
    assert.equal(alphaAt(255, 255), 0);
    // Center parallax keyhole (60, 60 in 120x120 -> 128, 128 in 256x256) must stay 100% transparent
    assert.equal(alphaAt(128, 128), 0);
    assert.equal(alphaAt(116, 128), 0);
    assert.equal(alphaAt(140, 128), 0);

    for (const color of EXPECTED_COLORS) {
      assert.ok(
        hasExactOpaqueColor(pngData, color),
        `parallax.png must contain opaque ${color.name} (#${color.r.toString(16)}${color.g.toString(16)}${color.b.toString(16)})`,
      );
    }

    // Parse ICO header (ICONDIR)
    assert.equal(icoBuf.readUInt16LE(0), 0, 'ICONDIR idReserved must be 0');
    assert.equal(icoBuf.readUInt16LE(2), 1, 'ICONDIR idType must be 1');
    const count = icoBuf.readUInt16LE(4);
    assert.equal(count, ICON_SIZES.length, 'ICONDIR idCount must match ICON_SIZES');
    assert.deepEqual(ICON_SIZES, [16, 24, 32, 48, 64, 128, 256]);

    const parsedSizes = [];
    for (let i = 0; i < count; i++) {
      const entryOffset = 6 + i * 16;
      const rawW = icoBuf.readUInt8(entryOffset);
      const rawH = icoBuf.readUInt8(entryOffset + 1);
      const size = rawW === 0 ? 256 : rawW;
      assert.equal(rawH === 0 ? 256 : rawH, size, 'ICONDIRENTRY width and height must match');
      assert.equal(icoBuf.readUInt8(entryOffset + 2), 0, 'bColorCount must be 0');
      assert.equal(icoBuf.readUInt8(entryOffset + 3), 0, 'bReserved must be 0');
      assert.equal(icoBuf.readUInt16LE(entryOffset + 4), 1, 'wPlanes must be 1');
      assert.equal(icoBuf.readUInt16LE(entryOffset + 6), 32, 'wBitCount must be 32');

      const bytesInRes = icoBuf.readUInt32LE(entryOffset + 8);
      const imageOffset = icoBuf.readUInt32LE(entryOffset + 12);
      assert.ok(imageOffset + bytesInRes <= icoBuf.length, 'frame bounds must fit inside ICO buffer');

      const frame = icoBuf.subarray(imageOffset, imageOffset + bytesInRes);
      parsedSizes.push(size);

      if (size === 256) {
        assert.ok(frame.subarray(0, 8).equals(PNG_SIGNATURE), '256px ICO frame must be raw PNG');
        assert.ok(frame.equals(pngBuf), '256px ICO frame must match parallax.png bytes');
      } else {
        const andRowBytes = Math.ceil(size / 32) * 4;
        const expectedBytesInRes = 40 + size * size * 4 + andRowBytes * size;
        assert.equal(bytesInRes, expectedBytesInRes, `DIB frame bytesInRes mismatch for ${size}px`);

        assert.equal(frame.readUInt32LE(0), 40, 'biSize must be 40');
        assert.equal(frame.readInt32LE(4), size, 'biWidth must match size');
        assert.equal(frame.readInt32LE(8), size * 2, 'biHeight must be size * 2');
        assert.equal(frame.readUInt16LE(12), 1, 'biPlanes must be 1');
        assert.equal(frame.readUInt16LE(14), 32, 'biBitCount must be 32');
        assert.equal(frame.readUInt32LE(16), 0, 'biCompression must be BI_RGB (0)');

        // Decode bottom-up BGRA XOR + 1bpp AND mask back to top-down RGBA and verify crisp pixels
        const decodedRgba = Buffer.alloc(size * size * 4);
        const xorOffset = 40;
        const andOffset = 40 + size * size * 4;

        for (let row = 0; row < size; row++) {
          const dstY = size - 1 - row;
          for (let x = 0; x < size; x++) {
            const srcIdx = xorOffset + (row * size + x) * 4;
            const dstIdx = (dstY * size + x) * 4;
            const b = frame[srcIdx];
            const g = frame[srcIdx + 1];
            const r = frame[srcIdx + 2];
            const a = frame[srcIdx + 3];
            decodedRgba[dstIdx] = r;
            decodedRgba[dstIdx + 1] = g;
            decodedRgba[dstIdx + 2] = b;
            decodedRgba[dstIdx + 3] = a;

            const andBit = (frame[andOffset + row * andRowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
            assert.equal(andBit, a < 128 ? 1 : 0, `AND mask bit mismatch at ${size}px (${x},${dstY})`);
          }
        }

        const frameAlpha = (x, y) => decodedRgba[(y * size + x) * 4 + 3];
        assert.equal(frameAlpha(0, 0), 0, `${size}px top-left corner must be transparent`);
        assert.equal(frameAlpha(size - 1, 0), 0, `${size}px top-right corner must be transparent`);
        assert.equal(frameAlpha(0, size - 1), 0, `${size}px bottom-left corner must be transparent`);
        assert.equal(frameAlpha(size - 1, size - 1), 0, `${size}px bottom-right corner must be transparent`);

        const center = Math.floor(size / 2);
        assert.equal(frameAlpha(center, center), 0, `${size}px center keyhole must be transparent`);

        for (const color of EXPECTED_COLORS) {
          assert.ok(
            hasExactOpaqueColor(decodedRgba, color),
            `${size}px DIB must contain solid opaque ${color.name}`,
          );
        }
      }
    }

    assert.deepEqual(parsedSizes, ICON_SIZES);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
