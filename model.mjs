import { z } from "zod";
import { defaultStyle, findStyle } from "./styles/catalog.mjs";

const asset = z.uuid().nullable().default(null);
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
export const identity = z.strictObject({
  name: z.string().trim().max(100).default(""),
  handle: z.string().trim().max(80).default(""),
  avatar: asset,
  colors: z.array(color).max(6).default([]),
  logoLight: asset,
  logoDark: asset
});
export const profileInput = identity.extend({
  name: z.string().trim().min(1).max(100)
});
export const slideInput = z.strictObject({
  text: z.string().max(6000).default(""),
  headline: z.boolean().default(false),
  media: asset,
  media2: asset,
  numbered: z.boolean().nullable().default(null),
  fit: z.enum(["cover", "contain"]).default("cover"),
  x: z.number().int().min(0).max(100).default(50),
  y: z.number().int().min(0).max(100).default(50),
  fit2: z.enum(["cover", "contain"]).default("cover"),
  x2: z.number().int().min(0).max(100).default(50),
  y2: z.number().int().min(0).max(100).default(50),
  position: z.enum(["middle", "bottom"]).default("bottom"),
  align: z.enum(["center", "left", "right"]).default("center"),
  background: z.union([color, z.null()]).default(null),
  highlight: z.union([color, z.null()]).default(null)
});
export const projectInput = z.strictObject({
  title: z.string().trim().min(1).max(100),
  format: z.enum(["square", "portrait", "story"]),
  styleId: z.string().max(60).default(defaultStyle).refine(id => Boolean(findStyle(id)), "Estilo desconhecido"),
  profileId: z.uuid().nullable().default(null),
  identity: identity.prefault({}),
  finish: z.enum(["original", "refinada"]).default("original"),
  slides: z.array(slideInput).min(1).max(60).default([slideInput.parse({})])
});
export const updateProject = z.strictObject({ revision: z.number().int().positive(), project: projectInput });
export const loginInput = z.strictObject({
  email: z.string().trim().email().max(254).transform(value => value.toLowerCase()),
  password: z.string().min(1).max(256)
});
export const tokenInput = z.strictObject({ label: z.string().trim().min(1).max(60) });

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function validated(schema, value) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new AppError(400, "Dados inválidos (" + (issue.path.join(".") || "entrada") + ").");
}
