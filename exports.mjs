import { createCanvas, loadImage } from "@napi-rs/canvas";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { paint, WIDTH } from "./public/renderer.mjs";
import { APPLE_EMOJI_FILES } from "./public/apple-emoji.mjs";
import { findAppleEmoji } from "./emoji-files.mjs";
import { findStyle } from "./styles/catalog.mjs";
import { registerNativoFonts } from "./styles/fonts.mjs";
import { AppError } from "./model.mjs";

const publicDir = fileURLToPath(new URL("./public/", import.meta.url));
let emojiCache;

export async function loadAppleEmoji() {
  if (emojiCache) return emojiCache;
  const images = {};
  // PNG da pasta public/ ou, se faltar, do pacote emoji-datasource-apple (npm run emoji).
  for (const [key, relative] of Object.entries(APPLE_EMOJI_FILES)) {
    const local = join(publicDir, relative);
    const file = existsSync(local) ? local : findAppleEmoji(key);
    if (file) images[key] = await loadImage(file);
  }
  emojiCache = images;
  return images;
}

export async function exportPNG(store, owner, project, number) {
  registerNativoFonts();
  const slide = project.slides[number - 1];
  if (!slide) throw new AppError(404, "Slide não encontrado.");
  const getImage = id => id ? loadImage(Buffer.from(store.getAsset(owner, id).content)) : null;
  const [avatar, media, media2, emoji] = await Promise.all([
    getImage(project.identity.avatar),
    getImage(slide.media),
    getImage(slide.media2),
    loadAppleEmoji()
  ]);
  const style = findStyle(project.styleId);
  const canvas = createCanvas(WIDTH, style.formats[project.format].height);
  const state = { ...project, ...project.identity, avatar, style, emoji };
  if (paint(canvas.getContext("2d"), state, { ...slide, media, media2 }, number - 1)) {
    throw new AppError(422, "Encurte o texto do slide antes de exportar.");
  }
  const name = "carrossel-" + project.id + "-slide-" + String(number).padStart(2, "0") + ".png";
  return { content: await canvas.encode("png"), name };
}
