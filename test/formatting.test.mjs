import { test } from "node:test";
import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import { formatSelection, inlineRuns } from "../public/inline-text.mjs";
import { layout, paint } from "../public/renderer.mjs";
import { findStyle } from "../styles/catalog.mjs";
import { slideInput } from "../model.mjs";

test("seleções sobrepostas alteram cor e negrito de forma independente", () => {
  const original = "**ABC DEF**\n\nOutra linha";
  const selection = formatSelection(original, 4, original.length, { color: "#0783c8" });
  assert.deepEqual(selection.text.split("\n").map(inlineRuns), [
    [{ text: "AB", bold: true, color: null }, { text: "C DEF", bold: true, color: "#0783c8" }],
    [],
    [{ text: "Outra linha", bold: false, color: "#0783c8" }]
  ]);
  const bold = formatSelection(selection.text, selection.start, selection.end, { bold: true });
  assert.equal(inlineRuns(bold.text.split("\n").at(-1))[0].bold, true);
  const clear = formatSelection(bold.text, bold.start, bold.end, { color: null });
  assert.deepEqual(clear.text.split("\n").map(inlineRuns), [
    [{ text: "ABC DEF", bold: true, color: null }], [],
    [{ text: "Outra linha", bold: true, color: null }]
  ]);
});

test("headline dimensiona só o primeiro parágrafo e o PNG usa a cor escolhida", () => {
  for (const format of ["portrait", "square"]) {
    const style = findStyle("x");
    const canvas = createCanvas(1080, style.formats[format].height);
    const ctx = canvas.getContext("2d");
    const slide = slideInput.parse({ text: "Uma **headline**\n\nUm [cor=#ff0000]**destaque**[/cor]", headline: true });
    const state = { style, format, name: "Criador", handle: "criador" };
    const regular = layout(ctx, style, format, { ...slide, headline: false });
    const headline = layout(ctx, style, format, slide);
    assert.ok(headline.groups[0].size > regular.groups[0].size);
    assert.equal(headline.groups[1].size, regular.groups[1].size);
    assert.equal(paint(ctx, state, slide, 0), false);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    assert.ok(pixels.some((red, i) => i % 4 === 0 && red === 255 && pixels[i + 1] === 0 && pixels[i + 2] === 0));
  }
  assert.equal(slideInput.parse({ text: "**Texto legado**" }).headline, false);
});

test("tweet-claro-grande usa avatar grande, duas fotos e não numera o slide", async () => {
  const { loadImage } = await import("@napi-rs/canvas");
  const { loadAppleEmoji } = await import("../exports.mjs");
  const style = findStyle("tweet-claro-grande");
  assert.equal(style.metrics.avatar, 170);
  assert.equal(style.metrics.verified, true);
  assert.equal(style.metrics.imageLayout, "pair");
  const canvas = createCanvas(1080, 1350);
  const ctx = canvas.getContext("2d");
  const square = await (async () => {
    const image = createCanvas(64, 64);
    const g = image.getContext("2d");
    g.fillStyle = "#3366cc";
    g.fillRect(0, 0, 64, 64);
    return loadImage(await image.encode("png"));
  })();
  const slide = slideInput.parse({
    text: "🚨 **AGORA:** Texto de teste do tweet.\n\nFrase curta final.",
    media: "00000000-0000-4000-8000-000000000001",
    media2: "00000000-0000-4000-8000-000000000002"
  });
  const painted = { ...slide, media: square, media2: square };
  const state = {
    style, format: "portrait", name: "Seu nome", handle: "seuusuario",
    emoji: await loadAppleEmoji()
  };
  const geometry = layout(ctx, style, "portrait", painted, state.emoji);
  assert.equal(geometry.pair, true);
  assert.equal(geometry.avatar, 170);
  assert.ok(geometry.groups[0].size >= 48);
  assert.equal(paint(ctx, state, painted, 0), false);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  // selo azul #1d9bf0
  assert.ok(pixels.some((red, i) => i % 4 === 0 && red === 0x1d && pixels[i + 1] === 0x9b && pixels[i + 2] === 0xf0));
});


test("nativo interpreta blocos, cores livres, destaque e alinhamento", async () => {
  const { parseNativoBlocks, writePrefix, updateBlockPrefix, wrapHighlight, ORANGE, GOLD, autoInk } = await import("../public/nativo-text.mjs");
  const { registerNativoFonts, nativoFontLoaded } = await import("../styles/fonts.mjs");
  registerNativoFonts();
  assert.equal(nativoFontLoaded("Nativo Classic"), true);

  const parsed = parseNativoBlocks(
    "{laranja}\nPrimeiro com ==stories==.\n\n{fundo=#ffffff texto=#000000 alinhar=esquerda}\nSegundo bloco.",
    { fill: ORANGE, align: "center", highlight: GOLD }
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].fill, "#cc2d15");
  assert.equal(parsed[0].ink, "#ffffff");
  assert.equal(parsed[0].align, "center");
  assert.equal(parsed[0].highlight, GOLD);
  assert.match(parsed[0].marked, /\[cor=#e0b04a\]stories\[\/cor\]/);
  assert.equal(parsed[1].fill, "#ffffff");
  assert.equal(parsed[1].ink, "#000000");
  assert.equal(parsed[1].align, "left");
  assert.equal(writePrefix({ fill: ORANGE }), "{laranja}");
  assert.equal(autoInk("#cc2d15"), "#ffffff");

  const edited = updateBlockPrefix("{laranja}\nTexto", 0, { fill: "#000000", ink: "#ffffff", align: "right" });
  assert.match(edited.text, /fundo=preto/);
  assert.match(edited.text, /alinhar=direita/);
  const wrapped = wrapHighlight("palavra", 0, 7, GOLD);
  assert.equal(wrapped.text, "==palavra==");
});

test("nativo-classic pinta foto, bloco laranja e destaque dourado", async () => {
  const { loadImage } = await import("@napi-rs/canvas");
  const { registerNativoFonts } = await import("../styles/fonts.mjs");
  registerNativoFonts();
  for (const id of ["nativo-classic"]) {
    const style = findStyle(id);
    assert.equal(style.family, "nativo");
    assert.equal(style.metrics.layout, "nativo");
    const canvas = createCanvas(1080, 1350);
    const ctx = canvas.getContext("2d");
    const photo = await (async () => {
      const image = createCanvas(200, 300);
      const g = image.getContext("2d");
      g.fillStyle = "#3a6ea5";
      g.fillRect(0, 0, 200, 300);
      return loadImage(await image.encode("png"));
    })();
    const slide = slideInput.parse({
      text: "{laranja}\nPara montar um carrossel nativo, é só imaginar um carrossel feito na própria ferramenta dos ==stories==.",
      media: "00000000-0000-4000-8000-000000000001",
      position: "bottom",
      align: "center"
    });
    const painted = { ...slide, media: photo };
    const state = { style, format: "portrait", name: "Seu nome", handle: "seuusuario" };
    const geometry = layout(ctx, style, "portrait", painted);
    assert.equal(geometry.blocks.length, 1);
    assert.equal(geometry.blocks[0].fill, "#cc2d15");
    assert.equal(geometry.blocks[0].align, "center");
    assert.ok(geometry.blocks[0].boxY + geometry.blocks[0].boxH <= 1350 - 100);
    assert.equal(paint(ctx, state, painted, 0), false);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    // laranja #CC2D15
    assert.ok(pixels.some((red, i) => i % 4 === 0 && red === 0xcc && pixels[i + 1] === 0x2d && pixels[i + 2] === 0x15),
      "bloco laranja ausente em " + id);
    // dourado #E0B04A
    assert.ok(pixels.some((red, i) => i % 4 === 0 && red === 0xe0 && pixels[i + 1] === 0xb0 && pixels[i + 2] === 0x4a),
      "destaque dourado ausente em " + id);
    // foto azul no topo (não deve ter avatar/header)
    const top = ctx.getImageData(540, 40, 1, 1).data;
    assert.equal(top[0], 0x3a);
    assert.equal(top[1], 0x6e);
    assert.equal(top[2], 0xa5);
  }
});

test("nativo aceita slide liso, alinhamento à esquerda e cores livres", async () => {
  const { registerNativoFonts } = await import("../styles/fonts.mjs");
  registerNativoFonts();
  const style = findStyle("nativo-classic");
  const canvas = createCanvas(1080, 1350);
  const ctx = canvas.getContext("2d");
  const slide = slideInput.parse({
    text: "{fundo=#112233 texto=#f4e8c0 alinhar=esquerda destaque=#00cc88}\nTexto alinhado à esquerda com destaque ==livre==.",
    background: "#0a0a0a",
    position: "middle",
    align: "center"
  });
  const state = { style, format: "portrait", name: "", handle: "" };
  const geometry = layout(ctx, style, "portrait", slide);
  assert.equal(geometry.blocks[0].align, "left");
  assert.equal(geometry.blocks[0].fill, "#112233");
  assert.equal(geometry.blocks[0].ink, "#f4e8c0");
  assert.equal(geometry.blocks[0].highlight, "#00cc88");
  assert.equal(geometry.background, "#0a0a0a");
  assert.ok(geometry.blocks[0].boxX < 200);
  assert.equal(paint(ctx, state, slide, 0), false);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  assert.ok(pixels.some((red, i) => i % 4 === 0 && red === 0x0a && pixels[i + 1] === 0x0a && pixels[i + 2] === 0x0a));
  assert.ok(pixels.some((red, i) => i % 4 === 0 && red === 0x11 && pixels[i + 1] === 0x22 && pixels[i + 2] === 0x33));
  assert.ok(pixels.some((red, i) => i % 4 === 0 && red === 0x00 && pixels[i + 1] === 0xcc && pixels[i + 2] === 0x88));
});


test("nativo-classic, texto livre e acabamento original vs refinada", async () => {
  const { parseNativoBlocks, writePrefix, ORANGE, GOLD, BLACK, WHITE, NATIVO_FINISHES } = await import("../public/nativo-text.mjs");
  const { registerNativoFonts, nativoFontLoaded } = await import("../styles/fonts.mjs");
  registerNativoFonts();
  assert.equal(nativoFontLoaded("Nativo Classic"), true);

  const loose = parseNativoBlocks("{livre}\nTexto direto no fundo.", { boxed: false, ink: BLACK, align: "center", highlight: GOLD });
  assert.equal(loose[0].boxed, false);
  assert.equal(loose[0].fill, null);
  assert.equal(loose[0].ink, BLACK);
  assert.equal(writePrefix({ boxed: false }), "{livre}");

  const classic = findStyle("nativo-classic");
  assert.equal(classic.name, "Nativo · Classic");
  assert.equal(classic.variant, "classic");
  assert.equal(classic.metrics.defaultBoxed, true);
  assert.equal(classic.metrics.blockRadius, 0);
  assert.equal(classic.metrics.padX, 32);
  assert.equal(classic.metrics.padTop, 32);
  assert.equal(classic.metrics.padBottom, 22);
  assert.equal(NATIVO_FINISHES.refinada.blockRadius, 10);

  const bare = parseNativoBlocks("Pensando nisso, eu criei um passo a passo.", {
    boxed: false, ink: BLACK, align: "center", highlight: GOLD
  });
  assert.equal(bare[0].boxed, false);
  assert.equal(bare[0].fill, null);

  const canvas = createCanvas(1080, 1350);
  const ctx = canvas.getContext("2d");
  const slide = slideInput.parse({
    text: "{livre}\nPensando nisso, eu criei\num passo a passo para\nvocê bater 100mil\nseguidores em menos\nde 12 meses.",
    background: "#000000",
    position: "middle",
    align: "center"
  });
  const state = { style: classic, format: "portrait", name: "", handle: "", finish: "original" };
  const geometry = layout(ctx, classic, "portrait", slide, null, { finish: "original" });
  assert.equal(geometry.blocks[0].boxed, false);
  assert.equal(geometry.blocks[0].padX, 0);
  assert.equal(geometry.background, "#000000");
  assert.equal(paint(ctx, state, slide, 0), false);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  // texto livre: sem bloco laranja, letras brancas direto no fundo preto
  assert.equal(pixels.some((red, i) => i % 4 === 0 && red === 0xcc && pixels[i + 1] === 0x2d && pixels[i + 2] === 0x15), false);
  assert.ok(pixels.some((red, i) => i % 4 === 0 && red === 255 && pixels[i + 1] === 255 && pixels[i + 2] === 255));

  const boxedSlide = slideInput.parse({
    text: "{laranja}\nTexto com bloco no acabamento.",
    position: "bottom",
    align: "center"
  });
    const originalGeo = layout(ctx, classic, "portrait", boxedSlide, null, { finish: "original" });
  const refinedGeo = layout(ctx, classic, "portrait", boxedSlide, null, { finish: "refinada" });
  assert.equal(originalGeo.metrics.blockRadius, 0);
  assert.equal(originalGeo.metrics.padX, 32);
  assert.equal(originalGeo.metrics.padTop, 32);
  assert.equal(originalGeo.metrics.padBottom, 22);
  assert.equal(refinedGeo.metrics.blockRadius, 10);
  assert.equal(refinedGeo.metrics.padX, 40);
  assert.equal(refinedGeo.metrics.padTop, 28);
  assert.equal(refinedGeo.metrics.padBottom, 30);
  assert.ok(refinedGeo.blocks[0].boxW > originalGeo.blocks[0].boxW);
  assert.equal(originalGeo.blocks[0].boxed, true);
  assert.equal(paint(ctx, { style: classic, format: "portrait", finish: "original" }, boxedSlide, 0), false);
  const boxPixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  assert.ok(boxPixels.some((red, i) => i % 4 === 0 && red === 0xcc && boxPixels[i + 1] === 0x2d && boxPixels[i + 2] === 0x15));

  const stress = slideInput.parse({
    text: "{livre}\nVocê não precisa de mágica: ação, atenção e informação é o que traz resultado. ÁGUA, CORAÇÃO, ÊXITO.",
    background: "#ffffff",
    position: "middle",
    align: "center"
  });
  assert.equal(paint(ctx, { style: classic, format: "portrait", finish: "original" }, stress, 0), false);
});
