import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { emojiFileNames } from "./public/apple-emoji.mjs";

const require = createRequire(import.meta.url);
const publicEmoji = fileURLToPath(new URL("./public/emoji-apple/", import.meta.url));

// Pastas com PNGs de emoji Apple: os da pasta do projeto têm prioridade sobre os do pacote.
const vendored = fileURLToPath(new URL("./vendor/package/", import.meta.url));

// Pacote emoji-datasource-apple: baixado em vendor/ por "npm run emoji" (e no docker build)
// ou instalado em node_modules. Usa o maior tamanho disponível.
export function datasourceEmojiDirs() {
  const bases = [];
  if (existsSync(join(vendored, "package.json"))) bases.push(vendored);
  try { bases.push(dirname(require.resolve("emoji-datasource-apple/package.json"))); } catch {}
  for (const base of bases) {
    const dirs = ["160", "128", "96", "64"].map(size => join(base, "img", "apple", size)).filter(existsSync);
    if (dirs.length) return dirs;
  }
  return [];
}

export function findAppleEmoji(segment) {
  for (const dir of [publicEmoji, ...datasourceEmojiDirs()]) {
    for (const name of emojiFileNames(segment)) {
      const file = join(dir, name);
      if (existsSync(file)) return file;
    }
  }
  return null;
}
