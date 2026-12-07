import {encodeReceiptPng} from './receipt-qr-png.js';
// Receipt rendering is not a financial transaction. A paid receipt must retain
// its verified reference even if the optional image cannot be generated.
const prefix = 'data:image/png;base64,';
export const receiptReference = /^(?:hotel|food)-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export async function renderReceiptQr(reference) {
  if (typeof reference !== 'string' || !receiptReference.test(reference)) throw new Error('Invalid receipt reference');
  return prefix + encodeReceiptPng(reference).toString('base64');
}

export async function receiptQrFields(reference, render = renderReceiptQr) {
  try {
    if (typeof reference !== 'string' || !receiptReference.test(reference)) throw new Error('Invalid receipt reference');
    const qr = await render(reference);
    const png = typeof qr === 'string' && qr.startsWith(prefix) && qr.length <= 128 * 1024
      ? Buffer.from(qr.slice(prefix.length), 'base64') : null;
    if (!png || png.length < 45 || !png.subarray(0, 8).equals(pngSignature) ||
        png.readUInt32BE(8) !== 13 || png.toString('ascii', 12, 16) !== 'IHDR' ||
        png.readUInt32BE(16) !== 240 || png.readUInt32BE(20) !== 240 ||
        png.subarray(-8, -4).toString('ascii') !== 'IEND') {
      throw new Error('Invalid QR image');
    }
    return {qr, qrStatus: 'ready'};
  } catch (error) {
    // Never log the payment reference, customer data, exception message or key.
    console.error('receipt_qr_unavailable', JSON.stringify({
      reason: error?.code === 'ERR_MODULE_NOT_FOUND' || error?.code === 'MODULE_NOT_FOUND'
        ? 'dependency_unavailable' : 'render_failed'
    }));
    return {qrStatus: 'unavailable'};
  }
}
