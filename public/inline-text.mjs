const markers = /\\[\\*\[]|\*\*|\[cor=(#[a-f\d]{6})\]|\[\/cor\]/gi;

function readLine(line) {
  const tokens = [...line.matchAll(markers)];
  const colorStack = [];
  const paired = new Set();
  let boldStart;
  for (const token of tokens) {
    const [marker, color] = token;
    if (marker === "**") {
      if (!boldStart) boldStart = token;
      else if (token.index === boldStart.index + 2) boldStart = token;
      else {
        paired.add(boldStart);
        paired.add(token);
        boldStart = undefined;
      }
    } else if (color) {
      colorStack.push(token);
    } else if (marker.toLowerCase() === "[/cor]" && colorStack.length) {
      paired.add(colorStack.pop());
      paired.add(token);
    }
  }

  const characters = [];
  const colors = [];
  let bold = false;
  let cursor = 0;
  function append(text, source) {
    for (let index = 0; index < text.length; index += 1) {
      characters.push({ value: text[index], source: source + index, bold, color: colors.at(-1) || null });
    }
  }
  for (const token of tokens) {
    const [marker, color] = token;
    append(line.slice(cursor, token.index), cursor);
    if (marker.startsWith("\\")) append(marker.slice(1), token.index + 1);
    else if (!paired.has(token)) append(marker, token.index);
    else if (marker === "**") bold = !bold;
    else if (color) colors.push(color.toLowerCase());
    else colors.pop();
    cursor = token.index + marker.length;
  }
  append(line.slice(cursor), cursor);
  return characters;
}

export function inlineRuns(text) {
  const runs = [];
  for (const { value, bold, color } of readLine(text)) {
    const previous = runs.at(-1);
    if (previous?.bold === bold && previous.color === color) previous.text += value;
    else runs.push({ text: value, bold, color });
  }
  return runs;
}

export function formatSelection(value, start, end, change) {
  let offset = 0;
  const lines = value.split("\n").map(raw => {
    const characters = readLine(raw);
    const from = offset;
    offset += raw.length + 1;
    for (const character of characters) {
      const source = from + character.source;
      character.selected = source >= start && source < end;
    }
    return { raw, characters };
  });
  const selected = lines.flatMap(line => line.characters.filter(character => character.selected));
  if (!selected.some(character => /\S/u.test(character.value))) return null;
  const style = typeof change.bold === "boolean" ? { bold: !selected.every(character => character.bold) } : change;
  for (const character of selected) Object.assign(character, style);

  let text = "";
  let selectionStart;
  let selectionEnd;
  for (const [index, { raw, characters }] of lines.entries()) {
    if (index) text += "\n";
    if (!characters.some(character => character.selected)) {
      text += raw;
      continue;
    }
    let bold = false;
    let color = null;
    for (const character of characters) {
      const boldChanged = bold !== character.bold;
      const colorChanged = color !== character.color || boldChanged;
      if (colorChanged && color) text += "[/cor]";
      if (boldChanged) text += "**";
      if (colorChanged && character.color) text += "[cor=" + character.color + "]";
      bold = character.bold;
      color = character.color;
      if (/[\\*\[]/.test(character.value)) text += "\\";
      if (character.selected) selectionStart ??= text.length;
      text += character.value;
      if (character.selected) selectionEnd = text.length;
    }
    if (color) text += "[/cor]";
    if (bold) text += "**";
  }
  return { text, start: selectionStart, end: selectionEnd };
}
