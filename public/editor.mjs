import { WIDTH, layout, paint, isNativo } from "./renderer.mjs";
import { formatSelection } from "./inline-text.mjs";
import { initWorkspace } from "./workspace.mjs";
import { APPLE_EMOJI_FILES, emojiFileNames, emojiNormal, emojiSegments } from "./apple-emoji.mjs";
import { autoInk, GOLD, ORANGE, BLACK, normalizeHex, blockAtCursor, updateBlockPrefix, wrapHighlight } from "./nativo-text.mjs";

const $ = id => document.getElementById(id);
const preview = $("preview");
const previewContext = preview.getContext("2d");
const exportCanvas = document.createElement("canvas");
const exportContext = exportCanvas.getContext("2d");
const thumbs = new Map();
const uploads = new WeakMap();
let project;
let frame = 0;
let exporting = false;
let statusTimer;
let emojiImages;

let appleMapLoaded = false;
async function loadAppleEmoji() {
  if (appleMapLoaded) return emojiImages;
  const images = {};
  await Promise.all(Object.entries(APPLE_EMOJI_FILES).map(async ([key, relative]) => {
    const image = new Image();
    image.src = "/" + relative;
    await image.decode();
    images[key] = image;
  }));
  emojiImages = { ...(emojiImages || {}), ...images };
  appleMapLoaded = true;
  return emojiImages;
}

// Busca no servidor o PNG iOS de cada emoji usado nos slides (public/emoji-apple/ ou pacote).
const emojiTried = new Set();
function loadEmojiFile(segment) {
  return emojiFileNames(segment).reduce((attempt, name) => attempt.catch(() => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = "/emoji-apple/" + name;
  })), Promise.reject(new Error("start")));
}

async function ensureEmoji() {
  if (!project) return;
  emojiImages ||= {};
  const wanted = emojiSegments(project.slides.map(slide => slide.text).join("\n"))
    .filter(segment => !emojiImages[emojiNormal(segment)] && !emojiTried.has(emojiNormal(segment)));
  if (!wanted.length) return;
  for (const segment of wanted) emojiTried.add(emojiNormal(segment));
  const loaded = await Promise.all(wanted.map(segment => loadEmojiFile(segment).then(image => [segment, image]).catch(() => null)));
  let changed = false;
  for (const entry of loaded) {
    if (!entry) continue;
    emojiImages[emojiNormal(entry[0])] = entry[1];
    changed = true;
  }
  if (changed && project) {
    project.emoji = { ...(project.emoji || {}), ...emojiImages };
    scheduleRender(true);
  }
}

function makeSlide(text = "") {
  return { text, headline: false, media: null, media2: null, numbered: null,
    fit: "cover", x: 50, y: 50, fit2: "cover", x2: 50, y2: 50,
    position: "bottom", align: "center", background: null, highlight: null };
}

function nativoStyle() {
  return project && isNativo(project.style);
}

async function loadNativoFonts() {
  if (!document.fonts?.load) return;
  await Promise.all([
    document.fonts.load('400 54px "Nativo Classic"')
  ].map(promise => promise.catch(() => null)));
}
void loadNativoFonts();

function currentSlide() {
  return project.slides[project.index];
}

function showStatus(message) {
  $("status").textContent = message;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { $("status").textContent = ""; }, 5500);
}

function render(slide, index) {
  const height = project.style.formats[project.format].height;
  if (preview.width !== WIDTH || preview.height !== height) {
    preview.width = WIDTH;
    preview.height = height;
  }
  const overflow = paint(previewContext, project, slide, index);
  $("warning").hidden = !overflow;
  $("warning").textContent = overflow ? "O texto ultrapassa a área do slide. Encurte-o para exportar." : "";
  preview.setAttribute("aria-label", "Prévia do slide " + (index + 1) +
    (slide.media || slide.media2 ? ", com imagem" : ", só texto"));
  const thumb = thumbs.get(slide);
  if (thumb) {
    const canvas = document.createElement("canvas");
    canvas.width = 144;
    canvas.height = Math.round(144 * height / WIDTH);
    canvas.getContext("2d").drawImage(preview, 0, 0, canvas.width, canvas.height);
    thumb.src = canvas.toDataURL();
  }
}

function scheduleRender(all = false) {
  workspace.changed();
  cancelAnimationFrame(frame);
  if (all) {
    for (const thumb of thumbs.values()) thumb.removeAttribute("src");
  }
  frame = requestAnimationFrame(() => {
    if (!project) return;
    const height = project.style.formats[project.format].height;
    const canvas = document.createElement("canvas");
    canvas.width = 144;
    canvas.height = Math.round(144 * height / WIDTH);
    const context = canvas.getContext("2d");
    context.scale(canvas.width / WIDTH, canvas.height / height);
    for (const [index, slide] of project.slides.entries()) {
      const thumb = thumbs.get(slide);
      if (index === project.index || !thumb || thumb.hasAttribute("src")) continue;
      paint(context, project, slide, index);
      thumb.src = canvas.toDataURL();
    }
    render(currentSlide(), project.index);
  });
}

function isPairStyle() {
  return project?.style?.metrics?.imageLayout === "pair";
}

function cropField(property) {
  const target = isPairStyle() && $("crop-target")?.value === "media2" ? "2" : "";
  if (property === "fit") return "fit" + target;
  if (property === "x") return "x" + target;
  if (property === "y") return "y" + target;
  return property;
}

function syncMedia() {
  const slide = currentSlide();
  const pair = isPairStyle();
  const nativo = nativoStyle();
  if ($("media-pair")) $("media-pair").hidden = !pair || nativo;
  if ($("media-single-label")) {
    if (nativo) {
      $("media-single-label").hidden = false;
      $("media-single-label").textContent = "Foto comum em tela cheia, sem tratamento. Se quiser P&B, envie a foto já em P&B.";
    } else {
      $("media-single-label").hidden = pair;
      $("media-single-label").textContent = "Uma imagem por slide, em destaque abaixo do texto.";
    }
  }
  if ($("media-heading")) $("media-heading").textContent = nativo ? "Foto e fundo do slide" : "Imagem do slide";
  if ($("nativo-slide-bg")) $("nativo-slide-bg").hidden = !nativo;
  $("choose-media").textContent = pair && !nativo
    ? (slide.media ? "Trocar imagem esquerda" : "Adicionar imagem esquerda")
    : nativo
      ? (slide.media ? "Trocar foto de fundo" : "Adicionar foto de fundo")
      : (slide.media ? "Trocar imagem" : "Adicionar imagem");
  $("remove-media").hidden = !slide.media;
  $("download-media").hidden = !slide.media;
  if (slide.media) $("download-media").href = "/api/assets/" + slide.media.assetId + "?download=1";
  if ($("choose-media2")) {
    $("choose-media2").textContent = slide.media2 ? "Trocar imagem direita" : "Adicionar imagem direita";
    $("remove-media2").hidden = !slide.media2;
    $("download-media2").hidden = !slide.media2;
    if (slide.media2) $("download-media2").href = "/api/assets/" + slide.media2.assetId + "?download=1";
  }
  if ($("crop-target-wrap")) $("crop-target-wrap").hidden = !pair || !(slide.media || slide.media2);
  const hasCrop = pair ? Boolean(slide.media || slide.media2) : Boolean(slide.media);
  $("crop").hidden = !hasCrop;
  const fit = slide[cropField("fit")] || "cover";
  $("fit").value = fit;
  $("positions").hidden = fit !== "cover";
  $("position-x").value = slide[cropField("x")] ?? 50;
  $("position-y").value = slide[cropField("y")] ?? 50;
  const defaultNumber = project.style.metrics.numbers === false ? false : Boolean(slide.media || slide.media2);
  $("number").checked = slide.numbered ?? defaultNumber;
}

function syncAvatar() {
  $("choose-avatar").textContent = project.avatar ? "Trocar avatar" : "Enviar avatar";
  $("remove-avatar").hidden = !project.avatar;
}

function setColorFields(colorId, hexId, value) {
  const hex = normalizeHex(value) || value;
  if (!hex) return;
  if ($(colorId)) $(colorId).value = hex;
  if ($(hexId)) $(hexId).value = hex.toUpperCase();
}

function readColor(colorId, hexId, fallback) {
  return normalizeHex($(hexId)?.value) || normalizeHex($(colorId)?.value) || fallback;
}

function slideDefaults() {
  const slide = currentSlide();
  const boxed = project.style.metrics?.defaultBoxed !== false;
  return {
    align: slide.align || "center",
    highlight: slide.highlight || GOLD,
    fill: boxed ? ORANGE : null,
    ink: boxed ? autoInk(ORANGE) : (project.style.colors.ink || "#000000"),
    boxed
  };
}

function syncNativoBlockControls() {
  if (!project || !nativoStyle()) return;
  const slide = currentSlide();
  $("block-position").value = slide.position || "bottom";
  $("slide-align").value = slide.align || "center";
  if ($("nativo-finish")) $("nativo-finish").value = project.finish || "original";
  setColorFields("highlight-color", "highlight-hex", slide.highlight || GOLD);
  setColorFields("slide-background", "slide-background-hex", slide.background || project.style.colors.paper || BLACK);
  const current = blockAtCursor(slide.text || "", $("body-copy").selectionStart || 0, slideDefaults());
  const boxed = current.boxed !== false;
  if ($("block-boxed")) $("block-boxed").checked = boxed;
  const fill = current.fill || current.prefix.fill || ORANGE;
  const ink = current.ink || current.prefix.ink || (boxed ? autoInk(fill) : (project.style.colors.ink || "#000000"));
  setColorFields("block-fill", "block-fill-hex", fill);
  setColorFields("block-ink", "block-ink-hex", ink);
  $("block-align").value = current.prefix.align || "";
}

function syncStyleUI() {
  const nativo = nativoStyle();
  if ($("profile-section")) $("profile-section").hidden = nativo;
  if ($("x-text-tools")) $("x-text-tools").hidden = nativo;
  if ($("text-hint")) $("text-hint").hidden = nativo;
  if ($("nativo-tools")) $("nativo-tools").hidden = !nativo;
  if ($("bold")) $("bold").hidden = nativo;
  if (nativo) syncNativoBlockControls();
  syncMedia();
}

function applyBlockPatch(patch) {
  const slide = currentSlide();
  const body = $("body-copy");
  const updated = updateBlockPrefix(body.value, body.selectionStart || 0, patch, slideDefaults());
  body.value = updated.text;
  slide.text = updated.text;
  body.focus();
  body.setSelectionRange(updated.start, updated.start);
  syncNativoBlockControls();
  scheduleRender();
}

function applyHexPair(colorId, hexId, fallback, apply) {
  const value = normalizeHex($(hexId).value) || normalizeHex($(colorId).value);
  if (!value) {
    setColorFields(colorId, hexId, fallback);
    showStatus("Use um hexadecimal no formato #RRGGBB.");
    return;
  }
  setColorFields(colorId, hexId, value);
  apply(value);
}

function syncSlides(scroll = false) {
  const { index, slides } = project;
  const strip = $("slides");
  const focused = strip.contains(document.activeElement);
  $("slide-heading").textContent = "Slide " + (index + 1);
  $("slide-count").textContent = index + 1 + " de " + slides.length;
  $("body-copy").value = currentSlide().text;
  $("headline").checked = Boolean(currentSlide().headline);
  $("earlier").disabled = index === 0;
  $("later").disabled = index === slides.length - 1;
  $("delete").disabled = slides.length === 1;
  $("add").disabled = $("duplicate").disabled = slides.length >= 60;
  syncStyleUI();

  thumbs.clear();
  strip.replaceChildren();
  let active;
  slides.forEach((slide, position) => {
    const button = document.createElement("button");
    const img = document.createElement("img");
    const label = document.createElement("span");
    img.alt = "";
    thumbs.set(slide, img);
    label.textContent = "Slide " + (position + 1);
    button.className = "slide";
    button.append(img, label);
    if (position === index) {
      active = button;
      button.setAttribute("aria-current", "true");
    }
    button.addEventListener("click", () => {
      project.index = position;
      syncSlides(true);
    });
    strip.append(button);
  });
  if (focused) active.focus({ preventScroll: true });
  if (scroll) {
    const left = active.offsetLeft - strip.firstElementChild.offsetLeft;
    if (left < strip.scrollLeft) strip.scrollLeft = left - 4;
    if (left + active.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = left + active.offsetWidth - strip.clientWidth + 8;
    }
  }
  scheduleRender();
}

function openProject(state) {
  project = { ...state, index: 0, finish: state.finish || "original", emoji: emojiImages || state.emoji };
  void loadAppleEmoji().then(images => {
    if (!project) return;
    project.emoji = { ...images, ...(emojiImages || {}) };
    scheduleRender(true);
    void ensureEmoji();
  }).catch(() => {});
  void loadNativoFonts().then(() => { if (project) scheduleRender(true); }).catch(() => {});
  syncIdentity();
  const height = project.style.formats[project.format].height;
  $("dimensions").textContent = WIDTH + " × " + height + " px";
  preview.style.setProperty("--preview-width", "min(560px, calc(clamp(360px, 61vh, 670px) * " + WIDTH / height + "))");
  $("editor").hidden = false;
  $("top-actions").hidden = false;
  syncSlides();
  $("project-title").focus({ preventScroll: true });
}

function syncIdentity() {
  $("name").value = project.name;
  $("handle").value = project.handle;
  syncAvatar();
}

function closeProject() {
  project = null;
  thumbs.clear();
  $("slides").replaceChildren();
  $("editor").hidden = true;
  $("top-actions").hidden = true;
}

for (const field of ["name", "handle"]) {
  $(field).addEventListener("input", event => {
    project[field] = event.target.value;
    scheduleRender(true);
  });
}

const bodyCopy = $("body-copy");
bodyCopy.addEventListener("input", () => {
  currentSlide().text = bodyCopy.value;
  scheduleRender();
  void ensureEmoji();
});

function formatText(change) {
  const { value, selectionStart: start, selectionEnd: end } = bodyCopy;
  const result = formatSelection(value, start, end, change);
  if (!result) {
    showStatus("Selecione o trecho que deseja formatar.");
    bodyCopy.focus();
    return;
  }
  if (result.text.length > bodyCopy.maxLength) {
    showStatus("Encurte o texto antes de aplicar mais formatação.");
    return;
  }
  bodyCopy.setRangeText(result.text, 0, value.length);
  bodyCopy.focus();
  bodyCopy.setSelectionRange(result.start, result.end);
  bodyCopy.dispatchEvent(new Event("input", { bubbles: true }));
}

$("bold").addEventListener("click", () => formatText({ bold: true }));
$("apply-color").addEventListener("click", () => formatText({ color: $("text-color").value }));
$("remove-color").addEventListener("click", () => formatText({ color: null }));
bodyCopy.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
    event.preventDefault();
    formatText({ bold: true });
  }
});

$("headline").addEventListener("change", event => {
  currentSlide().headline = event.target.checked;
  scheduleRender();
});

$("number").addEventListener("change", event => {
  currentSlide().numbered = event.target.checked;
  scheduleRender();
});

for (const [field, property] of [["fit", "fit"], ["position-x", "x"], ["position-y", "y"]]) {
  $(field).addEventListener("input", event => {
    const key = cropField(property);
    currentSlide()[key] = property === "fit" ? event.target.value : Number(event.target.value);
    if (property === "fit") syncMedia();
    scheduleRender();
  });
}

$("crop-target")?.addEventListener("change", () => {
  syncMedia();
});

for (const [kind, property, success] of [
  ["avatar", "avatar", "Avatar adicionado."],
  ["media", "media", "Imagem adicionada."],
  ["media2", "media2", "Imagem direita adicionada."]
]) {
  const input = $(kind + "-file");
  const owner = () => kind === "avatar" ? project : currentSlide();
  const refresh = () => {
    if (kind === "avatar") syncAvatar();
    syncMedia();
    scheduleRender(true);
  };
  $("choose-" + kind).addEventListener("click", () => input.click());
  $("remove-" + kind).addEventListener("click", () => {
    const target = owner();
    uploads.delete(target);
    target[property] = null;
    refresh();
  });
  input.addEventListener("change", async () => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    const source = new Image();
    const state = project;
    const target = owner();
    uploads.set(target, source);
    try {
      const asset = await workspace.upload(file);
      source.assetId = asset.id;
      source.src = "/api/assets/" + asset.id;
      await source.decode();
      if (project !== state || uploads.get(target) !== source ||
        (kind !== "avatar" && !project.slides.includes(target))) return;
      target[property] = source;
      refresh();
      showStatus(success);
    } catch (error) {
      if (project === state && uploads.get(target) === source) {
        showStatus(error.message || "Não foi possível abrir a imagem.");
      }
    } finally {
      if (uploads.get(target) === source) uploads.delete(target);
    }
  });
}

function insertSlide(slide) {
  if (project.slides.length >= 60) return;
  project.slides.splice(project.index + 1, 0, slide);
  project.index += 1;
  syncSlides(true);
  bodyCopy.focus({ preventScroll: true });
}

$("add").addEventListener("click", () => insertSlide(makeSlide()));
$("duplicate").addEventListener("click", () => insertSlide({ ...currentSlide() }));
$("delete").addEventListener("click", () => {
  if (project.slides.length === 1) return;
  project.slides.splice(project.index, 1);
  project.index = Math.min(project.index, project.slides.length - 1);
  syncSlides(true);
});

for (const [button, direction] of [["earlier", -1], ["later", 1]]) {
  $(button).addEventListener("click", () => {
    const next = project.index + direction;
    if (next < 0 || next >= project.slides.length) return;
    const [slide] = project.slides.splice(project.index, 1);
    project.slides.splice(next, 0, slide);
    project.index = next;
    syncSlides(true);
  });
}

function canvasPNG(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("PNG indisponível")), "image/png");
  });
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

// PNGs are already compressed. Store them in a standard ZIP without recompression.
async function zip(files) {
  const encoder = new TextEncoder();
  const local = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const { name, blob } of files) {
    const filename = encoder.encode(name);
    const data = new Uint8Array(await blob.arrayBuffer());
    const checksum = crc32(data);
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(12, 33, true);
    header.setUint32(14, checksum, true);
    header.setUint32(18, data.length, true);
    header.setUint32(22, data.length, true);
    header.setUint16(26, filename.length, true);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(14, 33, true);
    entry.setUint32(16, checksum, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, filename.length, true);
    entry.setUint32(42, offset, true);
    local.push(header.buffer, filename, blob);
    directory.push(entry.buffer, filename);
    offset += header.byteLength + filename.length + data.length;
    directorySize += entry.byteLength + filename.length;
  }
  if (files.length > 65535 || offset + directorySize > 0xffffffff) throw new Error("ZIP grande demais");
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...local, ...directory, end.buffer], { type: "application/zip" });
}

const EXPORT_BUTTONS = ["export-slide", "export-pngs", "export-all"];

async function pickFolder() {
  if (!window.showDirectoryPicker) return null;
  try {
    return await window.showDirectoryPicker({ id: "carrossel-pngs", mode: "readwrite", startIn: "downloads" });
  } catch (error) {
    if (error?.name === "AbortError") return false;
    return null;
  }
}

async function saveToFolder(folder, files) {
  for (const file of files) {
    const handle = await folder.getFileHandle(file.name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(file.blob);
    await writable.close();
  }
}

let pngUrls = [];

function closePngs() {
  $("pngs-dialog").close();
  for (const url of pngUrls) URL.revokeObjectURL(url);
  pngUrls = [];
  $("pngs-list").replaceChildren();
}

// Sem acesso a pasta (Safari, Firefox…): um link por PNG; cada clique baixa um só arquivo.
function showPngs(files) {
  closePngs();
  for (const [position, file] of files.entries()) {
    const url = URL.createObjectURL(file.blob);
    pngUrls.push(url);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    const thumb = document.createElement("img");
    thumb.src = url;
    thumb.alt = "";
    const name = document.createElement("span");
    name.textContent = "Slide " + (position + 1) + " · " + file.name;
    const state = document.createElement("em");
    state.textContent = "Baixar";
    link.append(thumb, name, state);
    link.addEventListener("click", () => {
      link.dataset.done = "";
      state.textContent = "Baixado ✓";
      syncPngsNext();
    });
    const item = document.createElement("li");
    item.append(link);
    $("pngs-list").append(item);
  }
  syncPngsNext();
  $("pngs-dialog").showModal();
}

function syncPngsNext() {
  const pending = $("pngs-list").querySelectorAll("a:not([data-done])").length;
  $("pngs-next").disabled = !pending;
  $("pngs-next").textContent = pending ? "Baixar próximo (" + pending + ")" : "Todos baixados";
}

$("pngs-next").addEventListener("click", () => $("pngs-list").querySelector("a:not([data-done])")?.click());
$("pngs-close").addEventListener("click", closePngs);
$("pngs-dialog").addEventListener("cancel", event => { event.preventDefault(); closePngs(); });

// mode: "slide" (atual), "pngs" (todos, um PNG por slide) ou "zip"
async function exportSlides(mode) {
  if (exporting) return;
  const all = mode !== "slide";
  const state = { ...project, slides: project.slides.map(slide => ({ ...slide })) };
  const indices = all ? state.slides.map((_, index) => index) : [state.index];
  const format = state.style.formats[state.format];
  exportCanvas.width = WIDTH;
  exportCanvas.height = format.height;
  const overflowing = indices.filter(index => layout(exportContext, state.style, state.format, state.slides[index], state.emoji,
    { finish: state.finish, index, slides: state.slides, name: state.name, handle: state.handle, colors: state.colors }).overflow);
  if (overflowing.length) {
    showStatus("Encurte o texto antes de exportar. Slides com texto longo: " +
      overflowing.map(index => index + 1).join(", ") + ".");
    return;
  }

  // O seletor de pasta precisa abrir antes de renderizar, enquanto o clique ainda vale.
  let folder = mode === "pngs" ? await pickFolder() : null;
  if (folder === false) return;

  exporting = true;
  for (const id of EXPORT_BUTTONS) $(id).disabled = true;
  showStatus("Gerando " + (all ? "o carrossel…" : "o PNG…"));
  try {
    const prefix = "carrossel-x-" + WIDTH + "x" + format.height;
    const files = [];
    for (const index of indices) {
      paint(exportContext, state, state.slides[index], index);
      const name = prefix + "-slide-" + String(index + 1).padStart(
        Math.max(2, String(state.slides.length).length), "0") + ".png";
      files.push({ name, blob: await canvasPNG(exportCanvas) });
    }
    if (mode === "zip") download(await zip(files), prefix + ".zip");
    else if (folder) {
      try { await saveToFolder(folder, files); } catch { folder = null; showPngs(files); }
    } else if (mode === "pngs") showPngs(files);
    else download(files[0].blob, files[0].name);
    showStatus(mode === "zip" ? "Carrossel pronto para baixar." :
      folder ? files.length + " PNGs salvos na pasta " + folder.name + "." :
      mode === "pngs" ? "" : "PNG pronto para baixar.");
  } catch {
    showStatus("A exportação falhou. Tente baixar novamente.");
  } finally {
    exporting = false;
    for (const id of EXPORT_BUTTONS) $(id).disabled = false;
    exportCanvas.width = 1;
    exportCanvas.height = 1;
  }
}

$("export-slide").addEventListener("click", () => exportSlides("slide"));
$("export-pngs").addEventListener("click", () => exportSlides("pngs"));
$("export-all").addEventListener("click", () => exportSlides("zip"));


$("body-copy").addEventListener("click", () => { if (nativoStyle()) syncNativoBlockControls(); });
$("body-copy").addEventListener("keyup", () => { if (nativoStyle()) syncNativoBlockControls(); });
$("body-copy").addEventListener("select", () => { if (nativoStyle()) syncNativoBlockControls(); });

$("block-position")?.addEventListener("change", event => {
  currentSlide().position = event.target.value;
  scheduleRender();
});
$("slide-align")?.addEventListener("change", event => {
  currentSlide().align = event.target.value;
  scheduleRender();
});
$("block-align")?.addEventListener("change", event => {
  applyBlockPatch({ align: event.target.value || null });
});
$("nativo-finish")?.addEventListener("change", event => {
  project.finish = event.target.value;
  scheduleRender(true);
});
$("block-boxed")?.addEventListener("change", event => {
  const boxed = event.target.checked;
  applyBlockPatch(boxed ? { boxed: true, fill: readColor("block-fill", "block-fill-hex", ORANGE) } : { boxed: false });
});

function bindColor(colorId, hexId, fallback, apply) {
  $(colorId)?.addEventListener("input", event => {
    setColorFields(colorId, hexId, event.target.value);
    apply(event.target.value.toLowerCase());
  });
  $(hexId)?.addEventListener("change", () => applyHexPair(colorId, hexId, fallback, apply));
  $(hexId)?.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      applyHexPair(colorId, hexId, fallback, apply);
    }
  });
}

bindColor("slide-background", "slide-background-hex", BLACK, value => {
  currentSlide().background = value;
  scheduleRender();
});
bindColor("highlight-color", "highlight-hex", GOLD, value => {
  currentSlide().highlight = value;
  scheduleRender();
});
bindColor("block-fill", "block-fill-hex", ORANGE, value => applyBlockPatch({ fill: value, boxed: true }));
bindColor("block-ink", "block-ink-hex", "#ffffff", value => applyBlockPatch({ ink: value }));

document.addEventListener("click", event => {
  const swatch = event.target.closest?.(".swatch");
  if (!swatch || !project) return;
  const color = normalizeHex(swatch.dataset.color);
  const target = swatch.dataset.target;
  if (!color || !target) return;
  if (target === "background") {
    setColorFields("slide-background", "slide-background-hex", color);
    currentSlide().background = color;
    scheduleRender();
  } else if (target === "highlight") {
    setColorFields("highlight-color", "highlight-hex", color);
    currentSlide().highlight = color;
    scheduleRender();
  } else if (target === "fill") {
    setColorFields("block-fill", "block-fill-hex", color);
    applyBlockPatch({ fill: color, ink: autoInk(color), boxed: true });
  } else if (target === "ink") {
    setColorFields("block-ink", "block-ink-hex", color);
    applyBlockPatch({ ink: color });
  }
});

$("highlight-selection")?.addEventListener("click", () => {
  const body = $("body-copy");
  const color = currentSlide().highlight || GOLD;
  const result = wrapHighlight(body.value, body.selectionStart, body.selectionEnd, color);
  if (!result) {
    showStatus("Selecione a palavra que deseja destacar.");
    body.focus();
    return;
  }
  body.value = result.text;
  currentSlide().text = result.text;
  body.focus();
  body.setSelectionRange(result.start, result.end);
  scheduleRender();
});

const workspace = initWorkspace({
  getProject: () => project,
  openProject, closeProject, showStatus,
  changeIdentity(identity) {
    Object.assign(project, identity);
    syncIdentity();
    scheduleRender(true);
  },
  redraw: () => { syncStyleUI(); scheduleRender(true); }
});
