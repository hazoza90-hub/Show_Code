import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BUILD_DIR = join(__dirname, '..', 'build');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const b = c1 / c2;
  return Math.hypot(px - (ax + b * vx), py - (ay + b * vy));
}

function signedDistRoundedBox(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function blendPixel(buf, idx, r, g, b, a) {
  if (a <= 0) return;
  const sa = Math.min(1, a);
  const da = buf[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * sa + buf[idx] * da * (1 - sa)) / outA);
  buf[idx + 1] = Math.round((g * sa + buf[idx + 1] * da * (1 - sa)) / outA);
  buf[idx + 2] = Math.round((b * sa + buf[idx + 2] * da * (1 - sa)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

/**
 * Renders the ShowCode icon at arbitrary square resolution into RGBA buffer.
 */
function renderIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 1.25 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      // Normalized [0..1] coordinates with pixel center
      const u = (px + 0.5) / size;
      const v = (py + 0.5) / size;
      const idx = (py * size + px) * 4;

      // Outer rounded square mask
      const boxSd = signedDistRoundedBox(u, v, 0.5, 0.5, 0.44, 0.44, 0.11);
      const boxAlpha = 1 - smoothstep(-aa, aa, boxSd);
      if (boxAlpha <= 0) continue;

      // Background diagonal gradient #0b0e14 -> #141d30 with subtle top-left cyan glow
      const t = u * 0.55 + v * 0.45;
      const glow = Math.exp(-(((u - 0.3) ** 2 + (v - 0.25) ** 2) * 5.0));
      let bgR = 11 + (20 - 11) * t + glow * 16;
      let bgG = 14 + (29 - 14) * t + glow * 34;
      let bgB = 20 + (48 - 20) * t + glow * 58;

      // Subtle indigo/cyan border ring
      const borderBand = Math.exp(-(((boxSd + 0.012) / 0.01) ** 2));
      bgR += borderBand * 42;
      bgG += borderBand * 88;
      bgB += borderBand * 165;

      buf[idx] = Math.min(255, Math.round(bgR));
      buf[idx + 1] = Math.min(255, Math.round(bgG));
      buf[idx + 2] = Math.min(255, Math.round(bgB));
      buf[idx + 3] = Math.round(boxAlpha * 255);

      const strokeW = 0.044;

      // Left bracket "<" in bright cyan (#38bdf8)
      const dLeft = Math.min(
        distToSegment(u, v, 0.36, 0.35, 0.21, 0.5),
        distToSegment(u, v, 0.21, 0.5, 0.36, 0.65),
      );
      const leftAlpha = 1 - smoothstep(strokeW - aa, strokeW + aa, dLeft);
      blendPixel(buf, idx, 56, 189, 248, leftAlpha);

      // Right bracket ">" in indigo-violet (#818cf8)
      const dRight = Math.min(
        distToSegment(u, v, 0.64, 0.35, 0.79, 0.5),
        distToSegment(u, v, 0.79, 0.5, 0.64, 0.65),
      );
      const rightAlpha = 1 - smoothstep(strokeW - aa, strokeW + aa, dRight);
      blendPixel(buf, idx, 129, 140, 248, rightAlpha);

      // Center slash "/" gradient from cyan to sky white
      const dSlash = distToSegment(u, v, 0.545, 0.3, 0.455, 0.7);
      const slashAlpha = 1 - smoothstep(strokeW * 0.9 - aa, strokeW * 0.9 + aa, dSlash);
      blendPixel(buf, idx, 224, 242, 254, slashAlpha);

      // Live emerald status dot in top-right corner (#10b981) with soft halo
      const dotDist = Math.hypot(u - 0.77, v - 0.23);
      const haloAlpha = Math.exp(-((dotDist / 0.075) ** 2)) * 0.45;
      blendPixel(buf, idx, 16, 185, 129, haloAlpha * boxAlpha);
      const dotAlpha = 1 - smoothstep(0.052 - aa, 0.052 + aa, dotDist);
      blendPixel(buf, idx, 16, 185, 129, dotAlpha);
    }
  }

  return buf;
}

/**
 * Packages multiple PNG buffers into a single valid Windows .ico container.
 */
function encodeIco(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = icon
  header.writeUInt16LE(entries.length, 4);

  let offset = headerSize + entries.length * dirEntrySize;
  const dirBuffers = [];
  const dataBuffers = [];

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0; // palette colors
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // color planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirBuffers.push(dir);
    dataBuffers.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...dataBuffers]);
}

mkdirSync(BUILD_DIR, { recursive: true });

const sizes = [256, 64, 48, 32, 16];
const pngEntries = sizes.map((size) => ({
  size,
  png: encodePng(size, size, renderIconRgba(size)),
}));

writeFileSync(join(BUILD_DIR, 'icon.png'), pngEntries[0].png);
writeFileSync(join(BUILD_DIR, 'icon.ico'), encodeIco(pngEntries));

console.log('Generated build/icon.png and build/icon.ico successfully.');
