import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { GlobalFonts } from "@napi-rs/canvas";

const fontsDir = fileURLToPath(new URL("../public/fonts/", import.meta.url));

// Fontes registradas no servidor com o mesmo nome usado no navegador (public/app.css).
export const NATIVO_FONT_FILES = {
  "Nativo Classic": "instrument-sans/InstrumentSans-Regular.ttf"
};

let registered = false;

export function registerNativoFonts() {
  if (registered) return GlobalFonts;
  for (const [name, relative] of Object.entries(NATIVO_FONT_FILES)) {
    GlobalFonts.registerFromPath(join(fontsDir, relative), name);
  }
  registered = true;
  return GlobalFonts;
}

export function nativoFontLoaded(name) {
  registerNativoFonts();
  return GlobalFonts.has(name);
}
