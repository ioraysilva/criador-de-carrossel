import express from "express";
import helmet from "helmet";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import { AppError, loginInput, profileInput, tokenInput, validated } from "./model.mjs";
import { openStore, checkPassword } from "./store.mjs";
import { settings, bearer, rate, sessionCookie } from "./security.mjs";
import { normalizeImage, imageLimit, acceptedMimes } from "./images.mjs";
import { projectDocument } from "./projects.mjs";
import { exportPNG } from "./exports.mjs";
import { datasourceEmojiDirs } from "./emoji-files.mjs";
import { handleMcp } from "./mcp.mjs";
import { defaultStyle, styles } from "./styles/catalog.mjs";

const minute = 60_000;
const maxJson = express.json({ limit: "2400kb", inflate: false });
const assetBody = express.raw({ type: [...acceptedMimes, "application/octet-stream"], limit: imageLimit, inflate: false });
const uuid = z.uuid();
const revision = z.number().int().positive();
const publicDir = fileURLToPath(new URL("./public/", import.meta.url));

export function createApp({ store, config = settings() }) {
  const app = express();
  app.disable("x-powered-by");
  app.set("case sensitive routing", true);
  app.set("trust proxy", config.trustProxy);
  app.use(helmet({
    strictTransportSecurity: config.secure,
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'none'"], scriptSrc: ["'self'"], styleSrc: ["'self'"],
      fontSrc: ["'self'"], imgSrc: ["'self'", "data:", "blob:"], connectSrc: ["'self'"],
      formAction: ["'self'"], baseUri: ["'none'"], frameAncestors: ["'none'"],
      upgradeInsecureRequests: config.secure ? [] : null
    } }
  }));
  app.use((req, res, next) => {
    if (!config.hosts.has(req.get("host")?.toLowerCase())) throw new AppError(421, "Host não autorizado.");
    if (req.method !== "GET" && req.method !== "HEAD" && req.path.startsWith("/api/") &&
      !config.origins.has(req.get("origin"))) throw new AppError(403, "Origem não autorizada.");
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/health", (_, res) => res.json({ ok: true }));
  const api = express.Router({ caseSensitive: true });
  app.use("/api", api);
  api.use((req, res, next) => {
    rate(store, res, "api-ip:" + req.ip, 360, minute);
    req.sessionValue = sessionCookie(req, config.cookie);
    next();
  });
  const cookieOptions = { httpOnly: true, sameSite: "strict", secure: config.secure, path: "/" };
  let loginInFlight = 0;
  api.post("/login", express.json({ limit: "4kb", inflate: false }), async (req, res) => {
    rate(store, res, "login-ip:" + req.ip, 20, 15 * minute);
    const { email, password } = validated(loginInput, req.body);
    rate(store, res, "login-account:" + email, 6, 15 * minute);
    if (loginInFlight >= 4) {
      res.set("Retry-After", "2");
      throw new AppError(429, "Aguarde alguns segundos e tente novamente.");
    }
    const user = store.userForLogin(email);
    loginInFlight += 1;
    try {
      if (!await checkPassword(user?.password, password)) throw new AppError(401, "E-mail ou senha incorretos.");
    } finally {
      loginInFlight -= 1;
    }
    store.endSession(req.sessionValue);
    const session = store.newSession(user.id);
    res.cookie(config.cookie, session.raw, { ...cookieOptions, expires: new Date(session.expires) });
    res.json({ email: user.email });
  });
  api.use((req, res, next) => {
    req.user = store.session(req.sessionValue);
    if (!req.user) throw new AppError(401, "Entre para continuar.");
    rate(store, res, "api-owner:" + req.user.id, 240, minute);
    next();
  });
  api.post("/logout", (req, res) => {
    store.endSession(req.sessionValue);
    res.clearCookie(config.cookie, cookieOptions).status(204).end();
  });
  api.get("/me", (req, res) => res.json({ email: req.user.email }));
  api.get("/styles", (_, res) => res.json({ defaultStyle, styles }));
  api.get("/profiles", (req, res) => res.json(store.profiles(req.user.id)));
  api.post("/profiles", maxJson, (req, res) => {
    res.status(201).json(store.saveProfile(req.user.id, validated(profileInput, req.body)));
  });
  api.put("/profiles/:id", maxJson, (req, res) => {
    res.json(store.saveProfile(req.user.id, validated(profileInput, req.body), validated(uuid, req.params.id)));
  });
  api.delete("/profiles/:id", (req, res) => {
    store.deleteProfile(req.user.id, validated(uuid, req.params.id));
    res.status(204).end();
  });
  api.get("/projects", (req, res) => res.json(store.projects(req.user.id)));
  api.get("/projects/:id", (req, res) => res.json(store.project(req.user.id, validated(uuid, req.params.id))));
  api.post("/projects", maxJson, (req, res) => {
    const owner = req.user.id;
    res.status(201).json(store.createProject(owner, projectDocument(store, owner, req.body)));
  });
  api.put("/projects/:id", maxJson, (req, res) => {
    const owner = req.user.id;
    const version = validated(revision, req.body?.revision);
    res.json(store.updateProject(owner, validated(uuid, req.params.id), version, projectDocument(store, owner, req.body?.project)));
  });
  api.delete("/projects/:id", (req, res) => {
    store.deleteProject(req.user.id, validated(uuid, req.params.id), validated(revision, Number(req.query.revision)));
    res.status(204).end();
  });
  api.post("/assets", (req, res, next) => {
    rate(store, res, "upload:" + req.user.id, 15, minute);
    next();
  }, assetBody, async (req, res) => {
    const { mime, content } = await normalizeImage(req.body, req.get("content-type"));
    res.status(201).json(store.putAsset(req.user.id, mime, content));
  });
  api.get("/assets/:id", (req, res) => {
    const asset = store.getAsset(req.user.id, validated(uuid, req.params.id));
    if (req.query.download === "1") res.attachment("imagem-" + req.params.id + "." + asset.mime.split("/")[1]);
    res.type(asset.mime).send(Buffer.from(asset.content));
  });
  api.get("/projects/:id/slides/:slide/png", async (req, res) => {
    rate(store, res, "export:" + req.user.id, 30, minute);
    const project = store.project(req.user.id, validated(uuid, req.params.id));
    const png = await exportPNG(store, req.user.id, project, validated(revision, Number(req.params.slide)));
    res.attachment(png.name).type("png").send(png.content);
  });
  api.get("/tokens", (req, res) => res.json(store.tokens(req.user.id)));
  api.post("/tokens", maxJson, (req, res) => {
    rate(store, res, "token-create:" + req.user.id, 10, minute);
    const { label } = validated(tokenInput, req.body);
    res.status(201).json(store.newToken(req.user.id, label));
  });
  api.delete("/tokens/:id", (req, res) => {
    store.revokeToken(req.user.id, validated(uuid, req.params.id));
    res.status(204).end();
  });
  app.all("/mcp", (req, res, next) => {
    const origin = req.get("origin");
    if (origin && !config.origins.has(origin)) throw new AppError(403, "Origem não autorizada.");
    rate(store, res, "mcp-ip:" + req.ip, 180, minute);
    req.user = store.tokenOwner(bearer(req));
    if (!req.user) {
      res.set("WWW-Authenticate", 'Bearer realm="carrossel-mcp"');
      throw new AppError(401, "Envie um token MCP válido.");
    }
    rate(store, res, "mcp-owner:" + req.user.id, 90, minute);
    if (req.method !== "POST") {
      res.set("Allow", "POST").status(405).end();
      return;
    }
    next();
  }, express.json({ limit: "3mb", inflate: false }), (req, res) =>
    handleMcp(req, res, store, req.user.id, (type, max) => rate(store, res, type + ":" + req.user.id, max, minute))
  );
  app.use(express.static(publicDir, { dotfiles: "deny", cacheControl: false, redirect: false }));
  for (const dir of datasourceEmojiDirs()) {
    app.use("/emoji-apple", express.static(dir, { dotfiles: "deny", maxAge: "30d", redirect: false, index: false }));
  }
  app.use((_, res) => res.status(404).json({ error: "Endereço não encontrado." }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error instanceof AppError ? error.status : Number(error.status) || 500;
    if (status >= 500) console.error(error);
    const message = error instanceof AppError ? error.message :
      status === 413 ? "Conteúdo maior que o limite permitido." :
      status < 500 ? "Não foi possível ler a solicitação." : "Erro interno.";
    res.status(status).json({ error: message });
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const config = settings();
  const store = openStore();
  const timer = setInterval(() => {
    try { store.sweep(); } catch (error) { console.error(error); }
  }, minute).unref();
  const server = createApp({ store, config }).listen(config.port, config.host, () => {
    console.log("Editor ouvindo em " + config.host + ":" + server.address().port);
  });
  server.requestTimeout = 30_000;
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
    clearInterval(timer);
    server.close(() => store.close());
  });
}
