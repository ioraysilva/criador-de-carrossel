export const PRESETS = {
  preto: "#000000",
  branco: "#ffffff",
  laranja: "#cc2d15",
  dourado: "#e0b04a"
};

export const ORANGE = "#cc2d15";
export const GOLD = "#e0b04a";
export const BLACK = "#000000";
export const WHITE = "#ffffff";

export const NATIVO_FINISHES = {
  original: { blockRadius: 0, padX: 32, padTop: 32, padBottom: 22 },
  refinada: { blockRadius: 10, padX: 40, padTop: 28, padBottom: 30 }
};

export function applyNativoFinish(style, finish) {
  const pack = NATIVO_FINISHES[finish] || NATIVO_FINISHES.original;
  return { ...style, metrics: { ...style.metrics, ...pack } };
}


const ALIGN_ALIASES = {
  centro: "center", center: "center",
  esquerda: "left", left: "left",
  direita: "right", right: "right"
};

const ALIGN_LABEL = { center: "centro", left: "esquerda", right: "direita" };
const PREFIX = /^\{([^{}\n]*)\}\s*/;

export function normalizeHex(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return PRESETS[trimmed.toLowerCase()] || (/^#[a-f0-9]{6}$/i.test(trimmed) ? trimmed.toLowerCase() : null);
}

export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function autoInk(fill) {
  return luminance(fill) < 140 ? WHITE : BLACK;
}

export function presetName(hex) {
  const value = normalizeHex(hex);
  return value ? Object.keys(PRESETS).find(name => PRESETS[name] === value) || null : null;
}

function parsePrefix(raw) {
  const result = { fill: null, ink: null, align: null, highlight: null, boxed: null };
  if (!raw?.trim()) return result;
  const trimmed = raw.trim();
  if (/^(livre|sem-bloco)$/i.test(trimmed)) {
    result.boxed = false;
    return result;
  }
  if (/^(preto|branco|laranja)$/i.test(trimmed) || /^#[a-f0-9]{6}$/i.test(trimmed)) {
    result.fill = normalizeHex(trimmed);
    result.boxed = true;
    return result;
  }
  for (const token of trimmed.split(/\s+/)) {
    if (/^(livre|sem-bloco)$/i.test(token)) { result.boxed = false; continue; }
    const eq = token.indexOf("=");
    if (eq < 0) {
      if (/^(preto|branco|laranja)$/i.test(token) || /^#[a-f0-9]{6}$/i.test(token)) {
        result.fill = normalizeHex(token) || result.fill;
        if (result.boxed == null) result.boxed = true;
      }
      continue;
    }
    const key = token.slice(0, eq).toLowerCase();
    const value = token.slice(eq + 1);
    if (key === "bloco" || key === "caixa") {
      if (/^(nao|não|no|off|0|livre)$/i.test(value)) result.boxed = false;
      else if (/^(sim|yes|on|1)$/i.test(value)) result.boxed = true;
      else {
        result.fill = normalizeHex(value) || result.fill;
        if (result.fill && result.boxed == null) result.boxed = true;
      }
    } else if (key === "fundo" || key === "fill") {
      if (/^(nenhum|none|livre)$/i.test(value)) result.boxed = false;
      else {
        result.fill = normalizeHex(value) || result.fill;
        if (result.fill && result.boxed == null) result.boxed = true;
      }
    } else if (key === "texto" || key === "ink" || key === "cor") result.ink = normalizeHex(value) || result.ink;
    else if (key === "alinhar" || key === "align") result.align = ALIGN_ALIASES[value.toLowerCase()] || result.align;
    else if (key === "destaque" || key === "highlight") result.highlight = normalizeHex(value) || result.highlight;
  }
  return result;
}

export function writePrefix(style, defaults = {}) {
  const defaultAlign = defaults.align || "center";
  const defaultHighlight = (normalizeHex(defaults.highlight) || GOLD);
  const boxed = style.boxed;
  const fill = boxed === false ? null : (style.fill || null);
  const ink = style.ink || null;
  const align = style.align && style.align !== defaultAlign ? style.align : null;
  const highlight = style.highlight && style.highlight.toLowerCase() !== defaultHighlight
    ? style.highlight.toLowerCase() : null;
  if (boxed === false) {
    const parts = ["livre"];
    if (ink) {
      const name = presetName(ink);
      parts.push("texto=" + (name === "preto" || name === "branco" ? name : ink));
    }
    if (align) parts.push("alinhar=" + ALIGN_LABEL[align]);
    if (highlight) parts.push("destaque=" + (presetName(highlight) || highlight));
    return "{" + parts.join(" ") + "}";
  }
  if (!fill && !ink && !align && !highlight) return "";
  if (fill && !ink && !align && !highlight) {
    const name = presetName(fill);
    return name && name !== "dourado" ? "{" + name + "}" : "{fundo=" + fill + "}";
  }
  const parts = [];
  if (fill) {
    const name = presetName(fill);
    parts.push("fundo=" + (name && name !== "dourado" ? name : fill));
  }
  if (ink) {
    const name = presetName(ink);
    parts.push("texto=" + (name === "preto" || name === "branco" ? name : ink));
  }
  if (align) parts.push("alinhar=" + ALIGN_LABEL[align]);
  if (highlight) parts.push("destaque=" + (presetName(highlight) || highlight));
  return "{" + parts.join(" ") + "}";
}

export function highlightMarkup(line, color) {
  const gold = (normalizeHex(color) || GOLD);
  return line
    .replace(/==([^=\n]+)==/g, "[cor=" + gold + "]$1[/cor]")
    .replace(/\[(?!cor=|\/cor\])([^\]]+)\]/gi, "[cor=" + gold + "]$1[/cor]");
}

function splitParagraphs(text) {
  return text.replace(/\r\n?/g, "\n").trim().split(/\n[\t ]*\n(?:[\t ]*\n)*/);
}

export function parseNativoBlocks(text, defaults = {}) {
  const defaultBoxed = defaults.boxed !== false;
  const defaultFill = normalizeHex(defaults.fill) || ORANGE;
  const defaultInk = normalizeHex(defaults.ink) || (defaultBoxed ? autoInk(defaultFill) : BLACK);
  const defaultAlign = defaults.align || "center";
  const defaultHighlight = normalizeHex(defaults.highlight) || GOLD;
  return splitParagraphs(text).map((raw, index) => {
    const match = raw.match(PREFIX);
    const prefix = match ? parsePrefix(match[1]) : { fill: null, ink: null, align: null, highlight: null, boxed: null };
    const body = match ? raw.slice(match[0].length) : raw;
    const boxed = prefix.boxed != null ? prefix.boxed : (prefix.fill ? true : defaultBoxed);
    const fill = boxed ? (prefix.fill || defaultFill) : null;
    const ink = prefix.ink || (boxed ? autoInk(fill) : defaultInk);
    const align = prefix.align || defaultAlign;
    const highlight = prefix.highlight || defaultHighlight;
    return {
      index, raw, body, prefix, boxed,
      fill, ink, align, highlight,
      marked: highlightMarkup(body, highlight)
    };
  }).filter(block => /\S/u.test(block.body));
}

export function blockAtCursor(text, cursor, defaults = {}) {
  const normalized = text.replace(/\r\n?/g, "\n");
  const position = Math.max(0, Math.min(cursor ?? 0, normalized.length));
  const parts = [];
  const splitter = /\n[\t ]*\n(?:[\t ]*\n)*/g;
  let last = 0;
  let match;
  while ((match = splitter.exec(normalized))) {
    parts.push({ start: last, end: match.index, raw: normalized.slice(last, match.index) });
    last = match.index + match[0].length;
  }
  parts.push({ start: last, end: normalized.length, raw: normalized.slice(last) });
  let index = parts.findIndex(part => position <= part.end);
  if (index < 0) index = parts.length - 1;
  const part = parts[index];
  const prefixMatch = part.raw.match(PREFIX);
  const prefix = prefixMatch ? parsePrefix(prefixMatch[1]) : { fill: null, ink: null, align: null, highlight: null, boxed: null };
  const defaultBoxed = defaults.boxed !== false;
  const boxed = prefix.boxed != null ? prefix.boxed : (prefix.fill ? true : defaultBoxed);
  const fill = boxed ? (prefix.fill || defaults.fill || ORANGE) : null;
  const ink = prefix.ink || (boxed ? autoInk(fill) : (defaults.ink || BLACK));
  return {
    index,
    start: part.start,
    end: part.end,
    raw: part.raw,
    prefix,
    boxed, fill, ink,
    body: prefixMatch ? part.raw.slice(prefixMatch[0].length) : part.raw,
    prefixLength: prefixMatch ? prefixMatch[0].length : 0
  };
}

export function updateBlockPrefix(text, cursor, patch, defaults = {}) {
  const normalized = text.replace(/\r\n?/g, "\n");
  const current = blockAtCursor(normalized, cursor);
  const next = {
    fill: patch.fill !== undefined ? patch.fill : current.prefix.fill,
    ink: patch.ink !== undefined ? patch.ink : current.prefix.ink,
    align: patch.align !== undefined ? patch.align : current.prefix.align,
    highlight: patch.highlight !== undefined ? patch.highlight : current.prefix.highlight,
    boxed: patch.boxed !== undefined ? patch.boxed : current.prefix.boxed
  };
  if (next.boxed === false) next.fill = null;
  else if (next.boxed === true && !next.fill) next.fill = defaults.fill || ORANGE;
  const prefix = writePrefix(next, defaults);
  const body = current.body.replace(/^\n/, "");
  const written = prefix ? prefix + (body ? "\n" + body : "") : body;
  return {
    text: normalized.slice(0, current.start) + written + normalized.slice(current.end),
    start: current.start + (prefix ? prefix.length + (body ? 1 : 0) : 0),
    prefix: next
  };
}

export function wrapHighlight(text, start, end, color) {
  if (start === end) return null;
  const selected = text.slice(start, end);
  if (!/\S/u.test(selected)) return null;
  const gold = normalizeHex(color) || GOLD;
  const wrapped = gold === GOLD ? "==" + selected + "==" : "[cor=" + gold + "]" + selected + "[/cor]";
  return { text: text.slice(0, start) + wrapped + text.slice(end), start, end: start + wrapped.length };
}
