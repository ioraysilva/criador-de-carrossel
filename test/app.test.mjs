import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createCanvas } from "@napi-rs/canvas";
import { createApp } from "../server.mjs";
import { openStore, passwordRecord } from "../store.mjs";
import { settings } from "../security.mjs";

const password = "uma-senha-de-teste-longa";
const pngDimensions = data => [data.readUInt32BE(16), data.readUInt32BE(20)];

test("server persistence, permissions, profile, renders, MCP, and limits", async t => {
  const folder = await mkdtemp(join(tmpdir(), "carrossel-test-"));
  const filename = join(folder, "app.sqlite");
  let store = openStore(filename);
  let server;
  let base;
  t.after(async () => {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    store.close();
    await rm(folder, { recursive: true, force: true });
  });
  const record = await passwordRecord(password);
  store.addUser("ana@example.com", record);
  store.addUser("rui@example.com", record);
  async function start() {
    const config = settings({ PORT: "0" });
    server = createApp({ store, config }).listen(0, "127.0.0.1");
    await once(server, "listening");
    base = "http://127.0.0.1:" + server.address().port;
    config.hosts.add(new URL(base).host);
    config.origins.add(base);
  }
  await start();

  async function api(path, { method = "GET", cookie, origin = base, body, mime } = {}) {
    const headers = { Origin: origin };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = mime || "application/json";
    return fetch(base + path, { method, headers, body: mime ? body : JSON.stringify(body) });
  }
  async function login(email) {
    const response = await api("/api/login", { method: "POST", body: { email, password } });
    assert.equal(response.status, 200);
    const set = response.headers.get("set-cookie");
    assert.match(set, /HttpOnly/);
    assert.match(set, /SameSite=Strict/);
    return set.split(";")[0];
  }

  assert.throws(() => settings({ NODE_ENV: "production" }), /HTTPS/);
  assert.throws(() => settings({ TRUST_PROXY: "true" }), /confiáveis/);
  const root = await api("/");
  assert.equal(root.status, 200);
  assert.match(root.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal((await api("/api/projects")).status, 401);
  assert.equal((await api("/api/login", { method: "POST", origin: "https://intruso.example" })).status, 403);
  assert.equal((await api("/API/login", { method: "POST", origin: "https://intruso.example" })).status, 404);
  const ana = await login("ana@example.com");
  const rui = await login("rui@example.com");
  const catalog = await (await api("/api/styles", { cookie: ana })).json();
  assert.equal(catalog.defaultStyle, "x");
  assert.ok(catalog.styles.some(style => style.id === "x-escuro"));

  const canvas = createCanvas(90, 70);
  const context = canvas.getContext("2d");
  context.fillStyle = "#db6112";
  context.fillRect(0, 0, 45, 70);
  const fixture = canvas.toBuffer("image/png");
  const imageUpload = await api("/api/assets", { method: "POST", cookie: ana, body: fixture, mime: "image/png" });
  assert.equal(imageUpload.status, 201);
  const image = await imageUpload.json();
  const jpegUpload = await api("/api/assets", { method: "POST", cookie: ana, body: canvas.toBuffer("image/jpeg"), mime: "image/jpeg" });
  const jpeg = await jpegUpload.json();
  assert.equal(jpegUpload.status, 201);
  assert.equal((await api("/api/assets", { method: "POST", cookie: ana, body: fixture, mime: "image/jpeg" })).status, 415);
  const source = await api("/api/assets/" + image.id + "?download=1", { cookie: ana });
  assert.match(source.headers.get("content-disposition"), /attachment/);
  assert.deepEqual(pngDimensions(Buffer.from(await source.arrayBuffer())), [90, 70]);
  assert.equal((await api("/api/assets/" + image.id, { cookie: rui })).status, 404);

  const profile = { name: "Ana Criadora", handle: "@ana", avatar: image.id, colors: ["#12a0ff"], logoLight: image.id, logoDark: image.id };
  assert.equal((await api("/api/profiles", { method: "POST", cookie: ana, body: { ...profile, logoLight: jpeg.id } })).status, 400);
  assert.equal((await api("/api/profiles", { method: "POST", cookie: rui, body: profile })).status, 400);
  const createdProfile = await api("/api/profiles", { method: "POST", cookie: ana, body: profile });
  assert.equal(createdProfile.status, 201);
  const { id: profileId } = await createdProfile.json();
  assert.deepEqual(await (await api("/api/profiles", { cookie: rui })).json(), []);
  assert.equal((await api("/api/profiles/" + profileId, { method: "PUT", cookie: rui, body: { name: "Intruso" } })).status, 404);

  const created = await api("/api/projects", { method: "POST", cookie: ana, body: {
    title: "Carrossel", format: "portrait", profileId, slides: [{ text: "Texto com **negrito**.", media: image.id }]
  } });
  assert.equal(created.status, 201);
  const { id, revision, updated, ...project } = await created.json();
  assert.deepEqual(project.identity, profile);
  assert.equal(project.styleId, "x");
  assert.equal((await api("/api/projects/" + id, { cookie: rui })).status, 404);
  assert.equal((await api("/api/projects/" + id + "/slides/1/png", { cookie: rui })).status, 404);
  const png = await api("/api/projects/" + id + "/slides/1/png", { cookie: ana });
  assert.equal(png.status, 200);
  assert.deepEqual(pngDimensions(Buffer.from(await png.arrayBuffer())), [1080, 1350]);
  const url = "/api/projects/" + id;
  assert.equal((await api(url, { method: "PUT", cookie: ana, body: { revision, project: { ...project, format: "square" } } })).status, 400);
  assert.equal((await api(url, { method: "PUT", cookie: ana, body: { revision, project: { ...project, styleId: "x-escuro" } } })).status, 200);
  assert.equal((await api(url, { method: "PUT", cookie: ana, body: { revision, project } })).status, 409);
  assert.equal((await api("/api/profiles/" + profileId, { method: "PUT", cookie: ana, body: { ...profile, name: "Outro nome" } })).status, 200);
  assert.equal((await (await api(url, { cookie: ana })).json()).identity.name, "Ana Criadora");
  assert.equal((await api("/api/profiles/" + profileId, { method: "DELETE", cookie: ana })).status, 204);

  const tokenResponse = await api("/api/tokens", { method: "POST", cookie: ana, body: { label: "Teste" } });
  assert.equal(tokenResponse.status, 201);
  const token = await tokenResponse.json();
  assert.equal((await (await api("/api/tokens", { cookie: ana })).json())[0].token, undefined);
  assert.equal((await api("/mcp", { method: "POST", cookie: ana })).status, 401);
  assert.equal((await fetch(base + "/mcp", { method: "POST", headers: {
    Origin: "https://intruso.example", Authorization: "Bearer " + token.token
  } })).status, 403);
  const client = new Client({ name: "carrossel-tests", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
    requestInit: { headers: { Authorization: "Bearer " + token.token } }
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.ok(tools.some(tool => tool.name === "create_project"));
    const uploadedViaMcp = await client.callTool({ name: "upload_image", arguments: {
      mime: "image/png", base64: fixture.toString("base64")
    } });
    assert.equal(JSON.parse(uploadedViaMcp.content[0].text).id, image.id);
    const profileViaMcp = await client.callTool({ name: "save_profile", arguments: {
      profile: { ...profile, name: "Perfil MCP" }
    } });
    assert.equal(JSON.parse(profileViaMcp.content[0].text).name, "Perfil MCP");
    const read = await client.callTool({ name: "get_project", arguments: { id } });
    assert.equal(JSON.parse(read.content[0].text).styleId, "x-escuro");
    const added = await client.callTool({ name: "create_project", arguments: {
      project: { title: "Via MCP", format: "square", slides: [{ text: "Carrossel via MCP" }] }
    } });
    assert.equal(added.isError, undefined);
    const mcpProject = JSON.parse(added.content[0].text);
    assert.equal((await api("/api/projects/" + mcpProject.id, { cookie: ana })).status, 200);
    assert.equal((await api("/api/projects/" + mcpProject.id, { cookie: rui })).status, 404);
    const mcpPng = await client.callTool({ name: "export_slide_png", arguments: { id: mcpProject.id, slide: 1 } });
    assert.deepEqual(pngDimensions(Buffer.from(mcpPng.content[1].data, "base64")), [1080, 1080]);
    const updatedViaMcp = await client.callTool({ name: "update_project", arguments: {
      id: mcpProject.id, revision: mcpProject.revision, project: {
        title: "Editado via MCP", format: "square", styleId: "x-escuro", slides: [{ text: "Texto atualizado" }]
      }
    } });
    assert.equal(JSON.parse(updatedViaMcp.content[0].text).revision, 2);
    assert.equal((await api("/api/tokens/" + token.id, { method: "DELETE", cookie: rui })).status, 404);
    assert.equal((await api("/api/tokens/" + token.id, { method: "DELETE", cookie: ana })).status, 204);
    await assert.rejects(client.listTools(), /token MCP válido/);
  } finally {
    await client.close();
  }

  await new Promise(resolve => server.close(resolve));
  store.close();
  store = openStore(filename);
  await start();
  const persisted = await (await api(url, { cookie: ana })).json();
  assert.equal(persisted.revision, 2);
  assert.deepEqual(persisted.identity, profile);
  const savedProfiles = await (await api("/api/profiles", { cookie: ana })).json();
  assert.equal(savedProfiles[0].name, "Perfil MCP");
  assert.deepEqual(savedProfiles[0].colors, profile.colors);
  assert.equal(savedProfiles[0].logoDark, image.id);
  assert.equal((await api("/api/assets/" + image.id, { cookie: ana })).status, 200);
  assert.equal((await api("/api/logout", { method: "POST", cookie: ana })).status, 204);
  assert.equal((await api("/api/me", { cookie: ana })).status, 401);

  for (let i = 0; i < 7; i += 1) {
    const denied = await api("/api/login", { method: "POST", body: { email: "tentativa@example.com", password: "incorreta" } });
    assert.equal(denied.status, i < 6 ? 401 : 429);
    if (i === 6) assert.ok(Number(denied.headers.get("retry-after")) > 0);
  }
  const rateToken = await (await api("/api/tokens", { method: "POST", cookie: rui, body: { label: "Limite" } })).json();
  const mcpHeaders = {
    Authorization: "Bearer " + rateToken.token, "Content-Type": "application/json", Accept: "application/json, text/event-stream"
  };
  for (let i = 0; i <= 90; i += 1) {
    const response = await fetch(base + "/mcp", {
      method: "POST", headers: mcpHeaders,
      body: JSON.stringify({ jsonrpc: "2.0", id: i, method: "initialize", params: {
        protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "limite", version: "1" }
      } })
    });
    assert.equal(response.status, i < 90 ? 200 : 429);
    if (i === 90) assert.ok(Number(response.headers.get("retry-after")) > 0);
    await response.json();
  }
  let apiLimited = false;
  for (let i = 0; i <= 240; i += 1) {
    const response = await api("/api/me", { cookie: rui });
    if (response.status === 429) {
      assert.ok(Number(response.headers.get("retry-after")) > 0);
      apiLimited = true;
      break;
    }
    assert.equal(response.status, 200);
    await response.json();
  }
  assert.ok(apiLimited);
});
