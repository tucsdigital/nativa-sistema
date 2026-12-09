export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
export const MAX_LOGO_DIMENSION = 4096;

export function inspectPromotionLogo(bytes, mime) {
  const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  if (!bytes.length || bytes.length > MAX_LOGO_BYTES) fail("El logo debe pesar como máximo 2 MB.");
  let width = 0;
  let height = 0;
  if (mime === "image/png" && bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && bytes.toString("ascii", 12, 16) === "IHDR") {
    width = bytes.readUInt32BE(16); height = bytes.readUInt32BE(20);
  } else if (mime === "image/webp" && bytes.length >= 30 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    const kind = bytes.toString("ascii", 12, 16);
    if (kind === "VP8X") { width = bytes.readUIntLE(24, 3) + 1; height = bytes.readUIntLE(27, 3) + 1; }
    else if (kind === "VP8 " && bytes.toString("hex", 23, 26) === "9d012a") { width = bytes.readUInt16LE(26) & 0x3fff; height = bytes.readUInt16LE(28) & 0x3fff; }
    else if (kind === "VP8L" && bytes[20] === 0x2f) { const bits = bytes.readUInt32LE(21); width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1; }
  }
  if (!width || !height) fail("El archivo no es un PNG o WebP válido.");
  if (width > MAX_LOGO_DIMENSION || height > MAX_LOGO_DIMENSION) fail("El logo no puede superar los 4096 píxeles de ancho o alto.");
  return { width, height, extension: mime === "image/png" ? "png" : "webp" };
}
