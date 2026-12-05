import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildChromeExtensionFiles } from '../src/core/urlUtils.ts';

// Pure zero-dependency PNG generator for crisp VagaPilot emerald-teal "V" brand icons
function crc32Png(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, Buffer.from(data)]);
  crcBuf.writeUInt32BE(crc32Png(combined), 0);
  return Buffer.concat([len, typeBuf, Buffer.from(data), crcBuf]);
}

function generateBrandPng(size: number): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const radius = size * 0.22;
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x += 1) {
      const idx = rowStart + 1 + x * 4;
      // Rounded square mask
      const dx = Math.max(0, Math.max(radius - x, x - (size - 1 - radius)));
      const dy = Math.max(0, Math.max(radius - y, y - (size - 1 - radius)));
      const inside = dx * dx + dy * dy <= radius * radius;
      if (!inside) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Normalized coordinates 0..1
      const nx = x / (size - 1);
      const ny = y / (size - 1);
      // Draw crisp dark "V" glyph in center
      const vProgress = (ny - 0.22) / 0.56;
      let isV = false;
      if (vProgress >= 0 && vProgress <= 1) {
        const leftCenter = 0.25 + vProgress * 0.25;
        const rightCenter = 0.75 - vProgress * 0.25;
        const halfStroke = 0.085;
        if (Math.abs(nx - leftCenter) <= halfStroke || Math.abs(nx - rightCenter) <= halfStroke) {
          isV = true;
        }
      }

      if (isV) {
        // Deep dark slate-emerald glyph (#06211c)
        raw[idx] = 6;
        raw[idx + 1] = 33;
        raw[idx + 2] = 28;
        raw[idx + 3] = 255;
      } else {
        // Gradient from teal (#2dd4bf) to emerald (#10b981)
        const t = (nx + ny) * 0.5;
        raw[idx] = Math.round(45 * (1 - t) + 16 * t);
        raw[idx + 1] = Math.round(212 * (1 - t) + 185 * t);
        raw[idx + 2] = Math.round(191 * (1 - t) + 129 * t);
        raw[idx + 3] = 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}

const targetOrigin = process.env.VAGAPILOT_ORIGIN || process.env.APP_URL || 'http://localhost:3000';
const outDir = path.resolve(process.cwd(), 'vagapilot-extension');
const iconsDir = path.join(outDir, 'icons');

fs.mkdirSync(iconsDir, { recursive: true });

// Generate 16x16, 48x48, 128x128 PNG brand icons
for (const sz of [16, 48, 128]) {
  fs.writeFileSync(path.join(iconsDir, `icon${sz}.png`), generateBrandPng(sz));
}

const files = buildChromeExtensionFiles({
  appOrigin: targetOrigin,
  resumes: [],
  activeResumeId: '',
});

for (const file of files) {
  let content = file.content;
  if (file.filename === 'manifest.json') {
    const manifest = JSON.parse(content);
    manifest.icons = {
      '16': 'icons/icon16.png',
      '48': 'icons/icon48.png',
      '128': 'icons/icon128.png',
    };
    manifest.action = {
      ...(manifest.action || {}),
      default_icon: {
        '16': 'icons/icon16.png',
        '48': 'icons/icon48.png',
      },
    };
    content = JSON.stringify(manifest, null, 2);
  }
  fs.writeFileSync(path.join(outDir, file.filename), content, 'utf8');
}

const manifestFile = files.find((f) => f.filename === 'manifest.json');
const version = manifestFile ? JSON.parse(manifestFile.content).version : '2.5.0';
console.log(
  `Exported ${files.length} Chrome Extension v${version} files + 3 PNG icons (16/48/128) to ${outDir} (origin: ${targetOrigin})`
);
