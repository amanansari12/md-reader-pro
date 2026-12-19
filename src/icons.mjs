import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

// CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter type 0
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Signed distance to a rounded rectangle centered at (cx, cy)
function sdRoundedBox(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - (halfW - r);
  const qy = Math.abs(py - cy) - (halfH - r);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

// Signed distance to a line segment
function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

// Render crisp anti-aliased M↓ gradient icon at size x size
function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const pad = size <= 16 ? 0.5 : size * 0.04;
  const half = size * 0.5 - pad;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const radius = size * 0.24;

  // Stroke thickness scaled to icon size (sharper on 16px tab icon)
  const stroke = size <= 16 ? 1.5 : size <= 32 ? 2.6 : Math.max(1.2, size * 0.088);

  // Normalized coordinates (0..1) for the "M" and down-arrow "↓"
  const s = (v) => v * size;
  const segments = [
    // M
    [0.19, 0.71, 0.19, 0.29],
    [0.19, 0.29, 0.36, 0.53],
    [0.36, 0.53, 0.53, 0.29],
    [0.53, 0.29, 0.53, 0.71],
    // ↓
    [0.75, 0.29, 0.75, 0.69],
    [0.64, 0.57, 0.75, 0.70],
    [0.86, 0.57, 0.75, 0.70],
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;

      const boxDist = sdRoundedBox(px, py, cx, cy, half, half, radius);
      const bgAlpha = Math.max(0, Math.min(1, 0.5 - boxDist));
      if (bgAlpha <= 0) continue;

      // Diagonal blue (#2563eb) to teal (#0d9488) gradient
      const t = Math.max(0, Math.min(1, (x + y) / (size * 2)));
      let r = 37 + (13 - 37) * t;
      let g = 99 + (148 - 99) * t;
      let b = 235 + (136 - 235) * t;

      // Subtle top highlight
      const hl = Math.max(0, 1 - y / (size * 0.55)) * 0.14;
      r = Math.min(255, r + (255 - r) * hl);
      g = Math.min(255, g + (255 - g) * hl);
      b = Math.min(255, b + (255 - b) * hl);

      // Glyph distance
      let minSeg = Infinity;
      for (const [ax, ay, bx, by] of segments) {
        const d = sdSegment(px, py, s(ax), s(ay), s(bx), s(by));
        if (d < minSeg) minSeg = d;
      }
      const glyphAlpha = Math.max(0, Math.min(1, 0.5 + (stroke * 0.5 - minSeg)));

      // Composite crisp white glyph over gradient
      r = r * (1 - glyphAlpha) + 255 * glyphAlpha;
      g = g * (1 - glyphAlpha) + 255 * glyphAlpha;
      b = b * (1 - glyphAlpha) + 255 * glyphAlpha;

      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(r);
      rgba[idx + 1] = Math.round(g);
      rgba[idx + 2] = Math.round(b);
      rgba[idx + 3] = Math.round(bgAlpha * 255);
    }
  }

  return encodePng(size, size, rgba);
}

export function generateIcons(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const size of [16, 32, 48, 128]) {
    const png = renderIcon(size);
    fs.writeFileSync(path.join(outDir, `icon${size}.png`), png);
  }
}
