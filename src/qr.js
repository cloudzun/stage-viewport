import qrcode from 'qrcode-generator';

/**
 * Render an offline crisp inline SVG QR code data URI.
 */
export function createQrSvgDataUrl(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const svg = qr.createSvgTag({
    cellSize: 4,
    margin: 2,
    scalable: true,
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
