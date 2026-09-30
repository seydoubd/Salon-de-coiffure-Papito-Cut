import QRCode from "qrcode";

/** QR code en SVG (calcul synchrone : utilisable côté serveur comme côté client). */
export function QrCode({ value, className, label }: { value: string; className?: string; label?: string }) {
  const qr = QRCode.create(value, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const quiet = 2;
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (qr.modules.get(x, y)) path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    }
  }
  const dim = size + quiet * 2;
  return (
    <svg
      viewBox={`0 0 ${dim} ${dim}`}
      className={className}
      role="img"
      aria-label={label ?? "QR code"}
      shapeRendering="crispEdges"
    >
      <rect width={dim} height={dim} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
