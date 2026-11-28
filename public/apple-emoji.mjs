// PNG do emoji Apple (iOS), não Noto. Arquivos em /emoji-apple/.
export const APPLE_EMOJI_FILES = {
  "🚨": "emoji-apple/1f6a8.png"
};

export function emojiKey(token) {
  const key = String(token || "").replace(/\uFE0F/g, "");
  return Object.hasOwn(APPLE_EMOJI_FILES, key) ? key : null;
}

export function emojiWidth(size) {
  return Math.round(size * 1.12);
}

// Qualquer emoji no padrão iOS: o PNG é procurado pelo nome em codepoints
// (1f680.png, 2764-fe0f.png), primeiro em public/emoji-apple/ e depois no
// pacote emoji-datasource-apple, servido em /emoji-apple/ pelo servidor.
const emojiGraphemes = new Intl.Segmenter("pt-BR", { granularity: "grapheme" });
const PICTOGRAPHIC = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

export function emojiNormal(token) {
  return String(token || "").replace(/️/g, "");
}

export function emojiFileNames(token) {
  const points = [...String(token || "")].map(character => character.codePointAt(0).toString(16).padStart(4, "0"));
  const full = points.join("-");
  const bare = points.filter(point => point !== "fe0f").join("-");
  const withVariation = points.length === 1 ? full + "-fe0f" : full;
  return [...new Set([full, bare, withVariation])].map(name => name + ".png");
}

export function emojiSegments(text) {
  const found = new Set();
  for (const { segment } of emojiGraphemes.segment(String(text || ""))) {
    if (PICTOGRAPHIC.test(segment)) found.add(segment);
  }
  return [...found];
}
