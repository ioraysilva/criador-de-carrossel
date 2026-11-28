import sharp from "sharp";
import decodeHeic from "heic-decode";
import { AppError } from "./model.mjs";

export const imageLimit = 8 * 1024 * 1024;
const mimeByFormat = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
// HEIC (iPhone) e AVIF chegam como estão e são guardados como JPEG, ou PNG quando têm transparência,
// porque o canvas do servidor e alguns navegadores não desenham esses formatos.
export const convertedMimes = ["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence", "image/avif"];
export const acceptedMimes = [...Object.values(mimeByFormat), ...convertedMimes];
const avifBrands = new Set(["avif", "avis"]);
const heicBrands = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);
const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export async function normalizeImage(bytes, declared) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new AppError(400, "Envie uma imagem.");
  if (bytes.length > imageLimit) throw new AppError(413, "Cada imagem pode ter até 8 MB.");
  const format = bytes.subarray(0, 8).equals(pngMagic) ? "png"
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? "jpeg"
    : bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" ? "webp" : null;
  const container = format ? null : heifKind(bytes);
  if (container) return convertHeif(bytes, container, declared);
  if (!format || mimeByFormat[format] !== declared) throw new AppError(415, unsupported);
  try {
    const source = sharp(bytes, { limitInputPixels: 24_000_000, failOn: "error" });
    const content = await source.rotate().resize(2560, 2560, { fit: "inside", withoutEnlargement: true })
      .toFormat(format).toBuffer();
    if (content.length > imageLimit) throw new AppError(413, "A imagem processada ultrapassa 8 MB.");
    return { content, mime: mimeByFormat[format] };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, "Imagem inválida ou grande demais para processar.");
  }
}

const unsupported = "Use arquivos PNG, JPEG, WebP, HEIC ou AVIF válidos.";

// Lê a caixa ftyp do ISO-BMFF: marca principal e marcas compatíveis.
function heifKind(bytes) {
  if (bytes.length < 16 || bytes.toString("ascii", 4, 8) !== "ftyp") return null;
  const size = Math.min(bytes.readUInt32BE(0), bytes.length, 256);
  const brands = [bytes.toString("ascii", 8, 12)];
  for (let offset = 16; offset + 4 <= size; offset += 4) brands.push(bytes.toString("ascii", offset, offset + 4));
  if (brands.some(brand => avifBrands.has(brand))) return "avif";
  if (brands.some(brand => heicBrands.has(brand))) return "heic";
  return null;
}

async function convertHeif(bytes, kind, declared) {
  if (!convertedMimes.includes(declared) && declared !== "application/octet-stream") throw new AppError(415, unsupported);
  try {
    let source;
    if (kind === "avif") source = sharp(bytes, { limitInputPixels: 24_000_000, failOn: "error" }).rotate();
    else {
      const { width, height, data } = await decodeHeic({ buffer: bytes });
      if (width * height > 24_000_000) throw new AppError(400, "Imagem grande demais para processar.");
      source = sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 } });
    }
    const { isOpaque } = await source.clone().stats();
    const resized = source.resize(2560, 2560, { fit: "inside", withoutEnlargement: true });
    const content = isOpaque ? await resized.flatten().jpeg({ quality: 90, mozjpeg: true }).toBuffer()
      : await resized.png().toBuffer();
    if (content.length > imageLimit) throw new AppError(413, "A imagem processada ultrapassa 8 MB.");
    return { content, mime: isOpaque ? "image/jpeg" : "image/png" };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, "Não foi possível ler esta imagem " + kind.toUpperCase() + ".");
  }
}
