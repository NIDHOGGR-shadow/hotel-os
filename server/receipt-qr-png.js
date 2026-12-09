// Encode a restricted ASCII receipt reference using the unmodified upstream
// QRCode for JavaScript engine bundled in qrcode-terminal 0.12.0. The PNG
// container uses only Node's native zlib. No network or npm runtime install.
import QRCode from './vendor/qrcode-terminal-0.12.0/index.js';
import errorCorrection from './vendor/qrcode-terminal-0.12.0/QRErrorCorrectLevel.js';
import {crc32, deflateSync} from 'node:zlib';

const signature = Buffer.from([137,80,78,71,13,10,26,10]);
const width = 240;
const margin = 4;

function chunk(type, data) {
  const name = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])) >>> 0);
  return Buffer.concat([length, name, data, checksum]);
}

export function encodeReceiptPng(reference) {
  // The engine's byte mode is intentionally limited here to ASCII references.
  if (typeof reference !== 'string' || !/^(?:hotel|food)-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(reference)) {
    throw new Error('Invalid receipt reference');
  }
  const qr = new QRCode(-1, errorCorrection.M);
  qr.addData(reference);
  qr.make();
  const size = qr.getModuleCount();
  const scale = Math.floor(width / (size + margin * 2));
  if (scale < 1) throw new Error('QR image too small');
  // Integer-sized modules, centered with at least four white modules on each edge.
  const offset = Math.floor((width - size * scale) / 2);
  const stride = width + 1;
  const pixels = Buffer.alloc(width * stride, 255);
  for (let y = 0; y < width; y++) pixels[y * stride] = 0; // PNG filter None
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!qr.isDark(row, col)) continue;
      for (let y = 0; y < scale; y++) {
        const start = (offset + row * scale + y) * stride + 1 + offset + col * scale;
        pixels.fill(0, start, start + scale);
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(width, 4);
  ihdr[8] = 8; // 8-bit grayscale, no alpha or interlace
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}
