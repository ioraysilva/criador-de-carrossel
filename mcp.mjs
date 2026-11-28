import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { AppError, identity, profileInput, projectInput } from "./model.mjs";
import { projectDocument } from "./projects.mjs";
import { normalizeImage } from "./images.mjs";
import { exportPNG } from "./exports.mjs";
import { styles } from "./styles/catalog.mjs";

function tool(server, name, description, inputSchema, operation, annotations = {}) {
  server.registerTool(name, { description, inputSchema, annotations }, async args => {
    try {
      const result = await operation(args);
      if (result?.content) return result;
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    } catch (error) {
      if (!(error instanceof AppError)) console.error("MCP", error);
      return { isError: true, content: [{ type: "text", text: error instanceof AppError ? error.message : "Falha interna." }] };
    }
  });
}

export function createMcp(store, owner, limit) {
  const server = new McpServer({ name: "carrossel-estilo-x", version: "1.0.0" }, { maxToolInputElements: 2000 });
  const read = { readOnlyHint: true, openWorldHint: false };
  const write = { destructiveHint: false, openWorldHint: false };
  const id = z.uuid();
  const projectSchema = projectInput.extend({ identity: identity.optional() });
  tool(server, "list_styles", "Lista estilos e formatos disponíveis.", {}, () => styles, read);
  tool(server, "list_profiles", "Lista os perfis de criador desta conta.", {}, () => store.profiles(owner), read);
  tool(server, "save_profile", "Cria ou atualiza um perfil de criador. Use IDs de imagens desta conta.", {
    id: id.optional(), profile: profileInput
  }, args => store.saveProfile(owner, args.profile, args.id), write);
  tool(server, "list_projects", "Lista os carrosséis desta conta.", {}, () => store.projects(owner), read);
  tool(server, "get_project", "Lê os dados e a revisão atual de um carrossel.", { id }, args => store.project(owner, args.id), read);
  tool(server, "create_project", "Cria um carrossel. O formato fica fixo. Se informar profileId sem identity, copia o perfil.", {
    project: projectSchema
  }, args => store.createProject(owner, projectDocument(store, owner, args.project)), write);
  tool(server, "update_project", "Substitui os dados de um carrossel usando a revisão retornada em get_project.", {
    id, revision: z.number().int().positive(), project: projectSchema
  }, args => store.updateProject(owner, args.id, args.revision, projectDocument(store, owner, args.project)),
  { openWorldHint: false });
  tool(server, "upload_image", "Importa bytes PNG, JPEG, WebP, HEIC ou AVIF em Base64, até 2 MB via MCP. HEIC e AVIF viram JPEG (ou PNG com transparência). Retorna o ID privado da imagem.", {
    mime: z.enum(["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif", "image/avif"]),
    base64: z.string().max(2796204).regex(/^[A-Za-z0-9+/]+={0,2}$/)
  }, async args => {
    limit("upload", 15);
    const bytes = Buffer.from(args.base64, "base64");
    if (bytes.length > 2 * 1024 * 1024 || bytes.toString("base64") !== args.base64) {
      throw new AppError(400, "Base64 inválido ou maior que 2 MB.");
    }
    const image = await normalizeImage(bytes, args.mime);
    return store.putAsset(owner, image.mime, image.content);
  }, write);
  tool(server, "export_slide_png", "Renderiza um slide numerado a partir de 1 e retorna o PNG.", {
    id, slide: z.number().int().min(1).max(60)
  }, async args => {
    limit("export", 30);
    const image = await exportPNG(store, owner, store.project(owner, args.id), args.slide);
    return { content: [
      { type: "text", text: image.name },
      { type: "image", mimeType: "image/png", data: image.content.toString("base64") }
    ] };
  }, read);
  return server;
}

export async function handleMcp(req, res, store, owner, limit) {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });
  const server = createMcp(store, owner, limit);
  res.once("close", () => { void server.close().catch(console.error); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
