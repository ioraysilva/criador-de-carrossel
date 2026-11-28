import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { normalizeImage } from "../images.mjs";

const heic = readFileSync(new URL("./fixtures/amostra.heic", import.meta.url));

test("HEIC vira JPEG, mesmo com tipo vazio do navegador", async () => {
  for (const declared of ["image/heic", "application/octet-stream"]) {
    const image = await normalizeImage(heic, declared);
    assert.equal(image.mime, "image/jpeg");
    const meta = await sharp(image.content).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ["jpeg", 64, 48]);
  }
});

test("AVIF opaco vira JPEG e AVIF com transparência vira PNG", async () => {
  const opaque = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#ff6a00" } }).avif().toBuffer();
  const clear = await sharp({ create: { width: 40, height: 30, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.2 } } }).avif().toBuffer();
  assert.equal((await normalizeImage(opaque, "image/avif")).mime, "image/jpeg");
  const png = await normalizeImage(clear, "image/avif");
  assert.equal(png.mime, "image/png");
  assert.equal((await sharp(png.content).metadata()).hasAlpha, true);
});

test("HEIC com tipo declarado errado é recusado", async () => {
  await assert.rejects(normalizeImage(heic, "image/png"), { status: 415 });
});
