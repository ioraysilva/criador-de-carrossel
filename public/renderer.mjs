import { inlineRuns } from "./inline-text.mjs";
import { emojiKey, emojiWidth } from "./apple-emoji.mjs";
import { parseNativoBlocks, autoInk, applyNativoFinish, ORANGE, GOLD, BLACK, WHITE } from "./nativo-text.mjs";

export const WIDTH = 1080;
const graphemes = new Intl.Segmenter("pt-BR", { granularity: "grapheme" });

function fontSpec(style, size, bold = false) {
  return (bold ? "700 " : "400 ") + size + "px " + style.font;
}

function usesPair(style, slide) {
  return style.metrics.imageLayout === "pair" && Boolean(slide.media || slide.media2);
}

function hasMedia(slide) {
  return Boolean(slide.media || slide.media2);
}

function showsNumber(style, slide) {
  if (slide.numbered != null) return slide.numbered;
  if (style.metrics.numbers === false) return false;
  return hasMedia(slide);
}

function measurePart(context, token, size, bold, font, emoji) {
  if (emoji && emojiKey(token)) return emojiWidth(size);
  context.font = font(size, bold);
  return context.measureText(token).width;
}

// The same layout and renderer produce the preview, thumbnails, and PNG files.
function paragraphs(text) {
  return text.replace(/\r\n?/g, "\n").trim().split(/\n[\t ]*\n(?:[\t ]*\n)*/).map(paragraph => {
    const tokens = [];
    for (const [index, line] of paragraph.split("\n").entries()) {
      if (index) tokens.push({ token: "\n" });
      for (const { text: run, bold, color } of inlineRuns(line)) {
        for (const token of run.match(/\s+|\S+/gu) || []) tokens.push({ token, bold, color });
      }
    }
    return tokens;
  }).filter(tokens => tokens.some(part => /\S/u.test(part.token)));
}

function wrap(context, blocks, width, bodySize, headlineScale, font, emoji) {
  return blocks.map((tokens, index) => {
    const size = index === 0 ? Math.round(bodySize * headlineScale) : bodySize;
    const lines = [];
    let line = [];
    let used = 0;
    let pendingSpace = false;
    const nextLine = () => {
      lines.push(line);
      line = [];
      used = 0;
      pendingSpace = false;
    };

    // Keep parts of the same word together across color or weight changes.
    const words = [];
    for (const part of tokens) {
      if (/^\s/u.test(part.token)) {
        words.push(part.token === "\n" ? "\n" : " ");
      } else if (Array.isArray(words.at(-1))) {
        words.at(-1).push(part);
      } else {
        words.push([part]);
      }
    }

    context.font = font(size);
    const spaceWidth = context.measureText(" ").width;
    for (const word of words) {
      if (word === "\n") { nextLine(); continue; }
      if (word === " ") { pendingSpace = line.length > 0; continue; }
      const measured = word.map(part => {
        return { ...part, width: measurePart(context, part.token, size, part.bold, font, emoji) };
      });
      const wordWidth = measured.reduce((total, part) => total + part.width, 0);
      if (line.length && used + wordWidth + (pendingSpace ? spaceWidth : 0) > width) nextLine();
      if (pendingSpace) used += spaceWidth;
      pendingSpace = false;
      for (const part of measured) {
        if (wordWidth <= width) {
          line.push({ ...part, x: used });
          used += part.width;
          continue;
        }
        const key = emojiKey(part.token);
        if (key) {
          if (line.length && used + part.width > width) nextLine();
          line.push({ ...part, x: used });
          used += part.width;
          continue;
        }
        context.font = font(size, part.bold);
        for (const { segment } of graphemes.segment(part.token)) {
          const segmentWidth = context.measureText(segment).width;
          if (line.length && used + segmentWidth > width) nextLine();
          line.push({ token: segment, bold: part.bold, color: part.color, x: used });
          used += segmentWidth;
        }
      }
    }
    if (line.length || lines.length) nextLine();
    return { lines, size, lineHeight: Math.round(size * 1.22) };
  });
}

export function isNativo(style) {
  return style?.family === "nativo" || style?.metrics?.layout === "nativo";
}

export function layout(context, style, formatId, slide, emoji, options) {
  if (isNativo(style)) return layoutNativo(context, style, formatId, slide, options);
  const format = style.formats[formatId];
  const metrics = style.metrics;
  const { avatar, imageGap, textInset, textSize, headlineScale = 1.33 } = metrics;
  const font = (size, bold) => fontSpec(style, size, bold);
  const pair = usesPair(style, slide);
  const media = hasMedia(slide);
  const inset = media ? format.mediaInset : textInset;
  const width = WIDTH - 2 * inset;
  const headerGap = metrics.headerGap ?? (media ? 50 : 53);
  const footerHeight = media && showsNumber(style, slide) ? 26 : 0;
  const innerHeight = format.height - 2 * inset;
  const pairGap = metrics.imagePairGap ?? 10;
  const cell = pair ? Math.floor((width - pairGap) / 2) : 0;
  const blocks = paragraphs(slide.text);
  const reservedImage = pair ? cell : format.mediaMin;
  const available = media
    ? innerHeight - reservedImage - imageGap - footerHeight - avatar - headerGap
    : format.height - 2 * 62 - avatar - headerGap;
  const preferred = available - (Math.round(format.mediaMax * .88) - format.mediaMin);
  const minSize = metrics.textMinSize ?? 28;
  let size = media ? format.mediaTextSize : textSize;
  let groups, paragraphGap, textHeight, overflow;
  const lineHeightRatio = metrics.lineHeight ?? 1.22;
  const paragraphGapRatio = metrics.paragraphGap ?? (media ? .58 : .54);

  for (; size >= minSize; size -= 1) {
    groups = wrap(context, blocks, width, size, slide.headline ? headlineScale : 1, font, emoji);
    for (const group of groups) group.lineHeight = Math.round(group.size * lineHeightRatio);
    paragraphGap = Math.round(size * paragraphGapRatio);
    textHeight = groups.reduce((total, group) => total + group.lines.length * group.lineHeight, 0)
      + Math.max(0, groups.length - 1) * paragraphGap;
    overflow = textHeight > available;
    const keepImageLarge = media && !pair && size > 36 && textHeight > preferred;
    if ((!overflow && !keepImageLarge) || size === minSize) break;
  }
  const blockHeight = avatar + (textHeight ? headerGap + textHeight : 0);
  const centered = Math.round((format.height - blockHeight) / 2) + (textHeight ? 10 : 0);
  let top = Math.max(62, centered);
  let imageTop, imageBottom, imageCell, imagePairGap;
  if (media) {
    // Keep the header, copy, and image together inside equal page margins.
    const imageHeight = pair ? cell : null;
    const beforeImage = Math.min(blockHeight, avatar + headerGap + available) + imageGap;
    const resolvedHeight = pair
      ? imageHeight
      : Math.min(format.mediaMax, innerHeight - beforeImage - footerHeight);
    const spare = innerHeight - beforeImage - resolvedHeight - footerHeight;
    top = inset + Math.floor(spare / 2);
    imageTop = top + beforeImage;
    imageBottom = imageTop + resolvedHeight;
    imageCell = pair ? cell : width;
    imagePairGap = pair ? pairGap : 0;
  }
  const textTop = top + avatar + headerGap;
  return { inset, width, top, avatar, textTop, groups, paragraphGap,
    imageTop, imageBottom, overflow, pair, imageCell, imagePairGap };
}

function drawImage(context, source, x, y, width, height, fit, horizontal = 50, vertical = 50) {
  const sourceWidth = source.naturalWidth ?? source.width;
  const sourceHeight = source.naturalHeight ?? source.height;
  const scale = (fit === "cover" ? Math.max : Math.min)(
    width / sourceWidth, height / sourceHeight
  );
  const imageWidth = sourceWidth * scale;
  const imageHeight = sourceHeight * scale;
  context.drawImage(source, x + (width - imageWidth) * horizontal / 100,
    y + (height - imageHeight) * vertical / 100, imageWidth, imageHeight);
}

function fillLabel(context, value, x, baseline, maxWidth) {
  if (context.measureText(value).width <= maxWidth) {
    context.fillText(value, x, baseline);
    return context.measureText(value).width;
  }
  let prefix = "";
  for (const { segment } of graphemes.segment(value)) {
    if (context.measureText(prefix + segment + "…").width > maxWidth) break;
    prefix += segment;
  }
  const drawn = prefix + "…";
  context.fillText(drawn, x, baseline);
  return context.measureText(drawn).width;
}

function drawVerifiedBadge(context, x, cy, size, color) {
  const r = size / 2;
  context.save();
  context.beginPath();
  context.arc(x + r, cy, r, 0, 2 * Math.PI);
  context.fillStyle = color;
  context.fill();
  context.strokeStyle = "#ffffff";
  context.lineWidth = Math.max(2.5, size * 0.13);
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  context.moveTo(x + size * 0.27, cy + size * 0.02);
  context.lineTo(x + size * 0.44, cy + size * 0.18);
  context.lineTo(x + size * 0.74, cy - size * 0.18);
  context.stroke();
  context.restore();
}

function drawOverflowMenu(context, right, cy, color) {
  const radius = 5.5;
  const step = 16;
  context.fillStyle = color;
  for (let i = 0; i < 3; i += 1) {
    context.beginPath();
    context.arc(right - (2 - i) * step, cy, radius, 0, 2 * Math.PI);
    context.fill();
  }
}

function drawRoundedImage(context, source, x, y, size, radius, fill, fit, horizontal, vertical) {
  context.save();
  context.beginPath();
  context.roundRect(x, y, size, size, radius);
  context.clip();
  context.fillStyle = fill;
  context.fillRect(x, y, size, size);
  if (source) {
    drawImage(context, source, x, y, size, size, fit, fit === "cover" ? horizontal : 50, fit === "cover" ? vertical : 50);
  }
  context.restore();
}

export function paint(context, state, slide, index) {
  if (isNativo(state.style)) return paintNativo(context, state, slide, index);
  const { style } = state;
  const format = style.formats[state.format];
  const { colors } = style;
  const metrics = style.metrics;
  const { nameSize = 32, handleSize = 24 } = metrics;
  const font = (size, bold) => fontSpec(style, size, bold);
  const geometry = layout(context, style, state.format, slide, state.emoji);
  const { inset, width, top, avatar, textTop, groups, paragraphGap,
    imageTop, imageBottom, overflow, pair, imageCell, imagePairGap } = geometry;
  const name = state.name.trim();
  const handle = state.handle.trim().replace(/^@+/, "");
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillStyle = colors.paper;
  context.fillRect(0, 0, WIDTH, format.height);

  context.save();
  context.beginPath();
  context.arc(inset + avatar / 2, top + avatar / 2, avatar / 2, 0, 2 * Math.PI);
  context.clip();
  if (state.avatar) {
    drawImage(context, state.avatar, inset, top, avatar, avatar, "cover");
  } else {
    context.fillStyle = colors.avatar;
    context.fillRect(inset, top, avatar, avatar);
    context.fillStyle = colors.initial;
    const initialSize = Math.round(avatar * .42);
    context.font = font(initialSize, true);
    context.textAlign = "center";
    const initial = graphemes.segment(name || handle || "X")[Symbol.iterator]().next().value.segment;
    context.fillText(initial.toLocaleUpperCase("pt-BR"), inset + avatar / 2, top + Math.round(avatar / 2 + initialSize * .35), avatar - 12);
  }
  context.restore();

  const profileGap = metrics.profileGap ?? 20;
  const profileX = inset + avatar + profileGap;
  const menuReserve = metrics.overflowMenu ? 64 : 0;
  const badgeSize = metrics.verified ? Math.round(nameSize * 0.62) : 0;
  const badgeGap = metrics.verified ? 10 : 0;
  const nameMax = width - avatar - profileGap - menuReserve - (badgeSize ? badgeSize + badgeGap : 0);
  context.fillStyle = colors.ink;
  const center = top + avatar / 2;
  const nameHandleGap = metrics.nameHandleGap ?? 10;
  const nameY = Math.round(center + (handle ? -(handleSize * .25) : nameSize * .35));
  context.font = font(nameSize, true);
  const nameWidth = fillLabel(context, name, profileX, nameY, nameMax);
  if (metrics.verified) {
    const badgeY = nameY - Math.round(nameSize * 0.32);
    drawVerifiedBadge(context, profileX + nameWidth + badgeGap, badgeY, badgeSize, colors.badge || "#1d9bf0");
  }
  if (metrics.overflowMenu) {
    const menuCy = nameY - Math.round(nameSize * 0.32);
    drawOverflowMenu(context, WIDTH - inset - 6, menuCy, colors.menu || colors.handle);
  }
  if (handle) {
    context.fillStyle = colors.handle;
    context.font = font(handleSize);
    fillLabel(context, "@" + handle, profileX, nameY + handleSize + nameHandleGap, width - avatar - profileGap - menuReserve);
  }

  context.save();
  const textBottom = hasMedia(slide) ? imageTop - 22 : format.height - 44;
  context.beginPath();
  context.rect(inset, textTop, width, Math.max(0, textBottom - textTop));
  context.clip();
  context.lineJoin = "round";
  let y = textTop;
  for (const { lines, size, lineHeight } of groups) {
    const baseline = Math.round(size * .93);
    context.lineWidth = size * .024;
    for (const line of lines) {
      for (const part of line) {
        const key = emojiKey(part.token);
        if (key && state.emoji?.[key]) {
          const side = Math.round(size * 1.05);
          const dx = inset + part.x;
          const dy = y + baseline - Math.round(side * 0.86);
          context.drawImage(state.emoji[key], dx, dy, side, side);
          continue;
        }
        context.font = font(size, part.bold);
        context.fillStyle = part.color || colors.ink;
        // Thicken the bold glyphs without changing their measured width.
        if (part.bold) {
          context.strokeStyle = context.fillStyle;
          context.strokeText(part.token, inset + part.x, y + baseline);
        }
        context.fillText(part.token, inset + part.x, y + baseline);
      }
      y += lineHeight;
    }
    y += paragraphGap;
  }
  context.restore();

  if (hasMedia(slide)) {
    const height = imageBottom - imageTop;
    if (pair) {
      const gap = imagePairGap || 0;
      const cell = imageCell;
      drawRoundedImage(context, slide.media, inset, imageTop, cell, metrics.imageRadius,
        colors.image, slide.fit || "cover", slide.x ?? 50, slide.y ?? 50);
      drawRoundedImage(context, slide.media2, inset + cell + gap, imageTop, cell, metrics.imageRadius,
        colors.image, slide.fit2 || "cover", slide.x2 ?? 50, slide.y2 ?? 50);
    } else if (slide.media) {
      context.save();
      context.beginPath();
      context.roundRect(inset, imageTop, width, height, metrics.imageRadius);
      context.clip();
      context.fillStyle = colors.image;
      context.fillRect(inset, imageTop, width, height);
      drawImage(context, slide.media, inset, imageTop, width, height, slide.fit,
        slide.fit === "cover" ? slide.x : 50, slide.fit === "cover" ? slide.y : 50);
      context.restore();
    }
  }

  if (showsNumber(style, slide)) {
    context.fillStyle = colors.number;
    context.font = font(16);
    context.textAlign = "right";
    const numberY = hasMedia(slide) ? imageBottom + 22 : format.height - 22;
    context.fillText(String(index + 1), WIDTH - inset, numberY);
  }
  return overflow;
}


function nativoDefaults(style, slide) {
  const boxed = style.metrics?.defaultBoxed !== false;
  const fill = boxed ? ORANGE : null;
  const ink = boxed ? autoInk(ORANGE) : (style.colors.ink || BLACK);
  const background = slide.background || style.colors.paper || (boxed ? BLACK : WHITE);
  const highlight = slide.highlight || style.colors.gold || GOLD;
  const align = slide.align || "center";
  return { fill, ink, align, highlight, background, boxed };
}


function measureNativoPart(context, part, size, font) {
  context.font = font(size, part.bold);
  return { ...part, width: context.measureText(part.token).width };
}

function paintNativoText(context, style, part, x, baseline, size, color) {
  context.fillStyle = color;
  context.font = fontSpec(style, size, part.bold);
  context.fillText(part.token, x, baseline);
}

function wrapNativo(context, marked, width, size, font, style) {
  const tokens = [];
  for (const [index, line] of marked.replace(/\r\n?/g, "\n").split("\n").entries()) {
    if (index) tokens.push({ token: "\n" });
    for (const { text: run, bold, color } of inlineRuns(line)) {
      for (const token of run.match(/\s+|\S+/gu) || []) {
        tokens.push({ token, bold, color });
      }
    }
  }
  const lines = [];
  let line = [];
  let used = 0;
  let pendingSpace = false;
  const nextLine = () => {
    lines.push({ parts: line, width: used });
    line = [];
    used = 0;
    pendingSpace = false;
  };
  const words = [];
  for (const part of tokens) {
    if (/^\s/u.test(part.token)) words.push(part.token === "\n" ? "\n" : " ");
    else if (Array.isArray(words.at(-1))) words.at(-1).push(part);
    else words.push([part]);
  }
  context.font = font(size);
  const spaceWidth = context.measureText(" ").width;
  for (const word of words) {
    if (word === "\n") { nextLine(); continue; }
    if (word === " ") { pendingSpace = line.length > 0; continue; }
    const measured = word.map(part => measureNativoPart(context, part, size, font));
    const wordWidth = measured.reduce((total, part) => total + part.width, 0);
    if (line.length && used + wordWidth + (pendingSpace ? spaceWidth : 0) > width) nextLine();
    if (pendingSpace && line.length) used += spaceWidth;
    pendingSpace = false;
    for (const part of measured) {
      if (wordWidth <= width) {
        line.push({ ...part, x: used });
        used += part.width;
        continue;
      }
      for (const { segment } of graphemes.segment(part.token)) {
        const piece = measureNativoPart(context, { ...part, token: segment }, size, font);
        if (line.length && used + piece.width > width) nextLine();
        line.push({ ...piece, x: used });
        used += piece.width;
      }
    }
  }
  if (line.length || !lines.length) nextLine();
  return lines.filter(item => item.parts.length || item.width);
}

function layoutNativo(context, style, formatId, slide, options) {
  const format = style.formats[formatId];
  const metrics = applyNativoFinish(style, options?.finish).metrics;
  const defaults = nativoDefaults(style, slide);
  const font = (size, bold = false) => fontSpec(style, size, bold);
  const blocks = parseNativoBlocks(slide.text || "", defaults);
  const minSize = metrics.textMinSize ?? 42;
  let size = metrics.textSize;
  let laid = [];
  let overflow = false;
  const available = format.height - metrics.topMargin - metrics.bottomMargin;
  for (; size >= minSize; size -= 1) {
    laid = blocks.map(block => {
      const padX = block.boxed ? metrics.padX : 0;
      const padTop = block.boxed ? metrics.padTop : 0;
      const padBottom = block.boxed ? metrics.padBottom : 0;
      const maxWidth = WIDTH - 2 * metrics.sideMargin - 2 * padX;
      const lines = wrapNativo(context, block.marked, maxWidth, size, font, style);
      const lineHeight = Math.round(size * (metrics.lineHeight ?? 1.18));
      const contentW = Math.max(0, ...lines.map(line => line.width));
      const boxW = Math.min(WIDTH - 2 * metrics.sideMargin, Math.ceil(contentW + 2 * padX));
      const boxH = padTop + lines.length * lineHeight + padBottom;
      return { ...block, lines, size, lineHeight, boxW, boxH, contentW, padX, padTop, padBottom };
    });
    const stackH = laid.reduce((total, block) => total + block.boxH, 0)
      + Math.max(0, laid.length - 1) * metrics.blockGap;
    overflow = stackH > available;
    if (!overflow || size === minSize) break;
  }
  const stackH = laid.reduce((total, block) => total + block.boxH, 0)
    + Math.max(0, laid.length - 1) * metrics.blockGap;
  const position = slide.position === "middle" ? "middle" : "bottom";
  let stackTop = position === "middle"
    ? Math.round((format.height - stackH) / 2)
    : format.height - metrics.bottomMargin - stackH;
  stackTop = Math.max(metrics.topMargin, Math.min(stackTop, format.height - metrics.bottomMargin - stackH));
  let y = stackTop;
  for (const block of laid) {
    if (block.align === "left") block.boxX = metrics.sideMargin;
    else if (block.align === "right") block.boxX = WIDTH - metrics.sideMargin - block.boxW;
    else block.boxX = Math.round((WIDTH - block.boxW) / 2);
    block.boxY = y;
    y += block.boxH + metrics.blockGap;
  }
  return { blocks: laid, overflow, stackTop, stackH, position, background: defaults.background, metrics };
}

function paintNativo(context, state, slide) {
  const { style } = state;
  const format = style.formats[state.format];
  const geometry = layoutNativo(context, style, state.format, slide, { finish: state.finish });
  const metrics = geometry.metrics;
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillStyle = geometry.background;
  context.fillRect(0, 0, WIDTH, format.height);
  if (slide.media) {
    context.save();
    context.beginPath();
    context.rect(0, 0, WIDTH, format.height);
    context.clip();
    drawImage(context, slide.media, 0, 0, WIDTH, format.height, slide.fit || "cover",
      slide.x ?? 50, slide.y ?? 50);
    context.restore();
  }
  for (const block of geometry.blocks) {
    const padX = block.padX ?? (block.boxed ? metrics.padX : 0);
    const padTop = block.padTop ?? (block.boxed ? metrics.padTop : 0);
    if (block.boxed && block.fill) {
      context.fillStyle = block.fill;
      const radius = metrics.blockRadius || 0;
      if (radius) {
        context.beginPath();
        context.roundRect(block.boxX, block.boxY, block.boxW, block.boxH, radius);
        context.fill();
      } else {
        context.fillRect(block.boxX, block.boxY, block.boxW, block.boxH);
      }
    }
    context.font = fontSpec(style, block.size);
    const ascent = context.measureText("Ag").actualBoundingBoxAscent || Math.round(block.size * 0.8);
    const textWidth = block.boxW - 2 * padX;
    let y = block.boxY + padTop;
    for (const line of block.lines) {
      let startX;
      if (block.align === "left") startX = block.boxX + padX;
      else if (block.align === "right") startX = block.boxX + padX + (textWidth - line.width);
      else startX = block.boxX + padX + Math.round((textWidth - line.width) / 2);
      const baseline = y + ascent;
      for (const part of line.parts) {
        paintNativoText(context, style, part, startX + part.x, baseline, block.size, part.color || block.ink);
      }
      y += block.lineHeight;
    }
  }
  return geometry.overflow;
}
