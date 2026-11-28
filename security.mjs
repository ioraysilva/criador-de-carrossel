import { AppError } from "./model.mjs";

export function settings(env = process.env) {
  const port = Number(env.PORT || 3000);
  const host = env.HOST || "127.0.0.1";
  const origin = new URL(env.PUBLIC_URL || "http://localhost:" + port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("PORT inválida.");
  if (!["http:", "https:"].includes(origin.protocol) || origin.pathname !== "/" ||
    origin.username || origin.password || origin.search || origin.hash) throw new Error("PUBLIC_URL deve conter apenas a origem.");
  const secure = origin.protocol === "https:";
  if (env.NODE_ENV === "production" && !secure) throw new Error("Defina PUBLIC_URL com HTTPS em produção.");
  const hosts = new Set([origin.host]);
  const origins = new Set([origin.origin]);
  if (!env.PUBLIC_URL) {
    hosts.add("127.0.0.1:" + port);
    origins.add("http://127.0.0.1:" + port);
  }
  const trustProxy = env.TRUST_PROXY || false;
  if (trustProxy && trustProxy.split(",").some(value => /^(true|\*|0\.0\.0\.0\/0|::\/0)$/i.test(value.trim()))) {
    throw new Error("TRUST_PROXY deve identificar apenas os proxies confiáveis.");
  }
  return { port, host, hosts, origins, secure, trustProxy, cookie: secure ? "__Host-carrossel" : "carrossel_local" };
}

export function sessionCookie(req, name) {
  const cookie = req.get("cookie")?.split(";").map(part => part.trim())
    .find(part => part.startsWith(name + "="));
  const value = cookie?.slice(name.length + 1);
  return /^[\w-]{43}$/.test(value || "") ? value : undefined;
}

export function bearer(req) {
  return /^Bearer (cx_[\w-]{43})$/i.exec(req.get("authorization") || "")?.[1];
}

export function rate(store, res, key, max, ms) {
  const retry = store.rate(key, max, ms);
  if (retry) {
    res.set("Retry-After", String(retry));
    throw new AppError(429, "Muitas solicitações. Aguarde " + retry + " s e tente novamente.");
  }
}
