const $ = id => document.getElementById(id);
const assetUrl = id => "/api/assets/" + encodeURIComponent(id);
const projectUrl = id => "/api/projects/" + encodeURIComponent(id);
const emptyIdentity = { name: "", handle: "", avatar: null, colors: [], logoLight: null, logoDark: null };
const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/heic,image/heif,image/avif,.heic,.heif,.avif";
const typeByExtension = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  heic: "image/heic", heif: "image/heif", avif: "image/avif" };
function imageType(file) {
  if (Object.values(typeByExtension).includes(file.type)) return file.type;
  return typeByExtension[file.name.split(".").pop().toLowerCase()] || null;
}
const imageFields = [
  ["avatar", "Foto de perfil", IMAGE_ACCEPT],
  ["logoLight", "Logo para fundo claro", "image/png"],
  ["logoDark", "Logo para fundo escuro", "image/png"]
];

async function request(url, method = "GET", data) {
  const raw = data instanceof Blob;
  const headers = data === undefined ? {} : { "Content-Type": raw ? data.type : "application/json" };
  const body = data === undefined ? undefined : raw ? data : JSON.stringify(data);
  const response = await fetch(url, { method, headers, body, credentials: "same-origin", cache: "no-store" });
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "Não foi possível completar a solicitação.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function node(tag, value, className) {
  const element = document.createElement(tag);
  if (value) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function button(label, action, primary = false) {
  const control = node("button", label, primary ? "button primary" : "button");
  control.type = "button";
  control.addEventListener("click", action);
  return control;
}

function options(select, list, selected, emptyLabel) {
  select.replaceChildren();
  if (emptyLabel) select.add(new Option(emptyLabel, ""));
  for (const { id, name } of list) select.add(new Option(name, id));
  select.value = selected || "";
}

async function loadImage(id) {
  if (!id) return null;
  const image = new Image();
  image.assetId = id;
  image.src = assetUrl(id);
  await image.decode();
  return image;
}

function identityOf(profile) {
  const { name, handle, avatar, colors, logoLight, logoDark } = profile;
  return { name, handle, avatar, colors, logoLight, logoDark };
}

export function initWorkspace(editor) {
  const account = $("account-view");
  let user;
  let styles = [];
  let defaultStyle;
  let profiles = [];
  let record = null;
  let timer;
  let saving;
  let conflict = false;
  let busy = false;
  const getStyle = id => styles.find(style => style.id === id);

  async function run(action) {
    if (busy) return;
    busy = true;
    try {
      await action();
    } catch (error) {
      editor.showStatus(error.message);
    } finally {
      busy = false;
    }
  }

  function accountPage(title, heading) {
    $("welcome").hidden = true;
    account.hidden = false;
    account.replaceChildren();
    if (heading) account.append(node("div", heading, "account-meta"));
    account.append(node("h1", title));
  }

  function loginPage() {
    accountPage("Entre no Criador de carrossel");
    const panel = node("div", "", "login-panel");
    panel.innerHTML = `
      <form id="login-form" class="account-form">
        <label>E-mail <input type="email" name="email" autocomplete="username" required maxlength="254"></label>
        <label>Senha <input type="password" name="password" autocomplete="current-password" required maxlength="256"></label>
        <button class="button primary" type="submit">Entrar</button>
        <p class="error" id="login-error" role="alert"></p>
      </form>`;
    account.append(panel);
    const form = $("login-form");
    form.addEventListener("submit", event => {
      event.preventDefault();
      void run(async () => {
        const submit = form.querySelector("button");
        submit.disabled = true;
        $("login-error").textContent = "";
        try {
          user = await request("/api/login", "POST", Object.fromEntries(new FormData(form)));
          await enter();
        } catch (error) {
          $("login-error").textContent = error.message;
        } finally {
          submit.disabled = false;
        }
      });
    });
  }

  async function enter() {
    const catalog = await request("/api/styles");
    styles = catalog.styles;
    defaultStyle = catalog.defaultStyle;
    const id = new URL(location.href).searchParams.get("projeto");
    if (id) {
      try {
        await open(id);
        return;
      } catch (error) {
        editor.showStatus(error.message);
      }
    }
    await dashboard();
  }

  function setLocation(id) {
    const url = new URL(location.href);
    if (id) url.searchParams.set("projeto", id);
    else url.searchParams.delete("projeto");
    history.replaceState(null, "", url);
  }

  async function dashboard() {
    const [projects, savedProfiles] = await Promise.all([request("/api/projects"), request("/api/profiles")]);
    profiles = savedProfiles;
    editor.closeProject();
    record = null;
    clearTimeout(timer);
    setLocation();
    accountPage("Meus carrosséis", user.email);
    const actions = node("div", "", "actions account-actions");
    actions.append(
      button("+ Novo carrossel", newPage, true),
      button("Perfis de criador", () => run(profileList)),
      button("Conexão MCP", () => run(tokensPage)),
      button("Sair", () => run(async () => {
        await request("/api/logout", "POST");
        user = undefined;
        profiles = [];
        loginPage();
      }))
    );
    account.append(actions);
    const list = node("div", "", "record-list");
    for (const item of projects) {
      const row = node("article", "", "record");
      const info = node("div");
      const description = (getStyle(item.styleId)?.name || item.styleId) + " · " +
        (item.format === "square" ? "Quadrado" : item.format === "story" ? "Story" : "Retrato") + " · " +
        item.slideCount + (item.slideCount === 1 ? " slide" : " slides");
      info.append(node("h2", item.title), node("p", description));
      const controls = node("div", "", "actions");
      controls.append(button("Abrir", () => run(() => open(item.id)), true),
        button("Excluir", () => run(async () => {
          if (!confirm("Excluir o carrossel “" + item.title + "”?")) return;
          await request(projectUrl(item.id) + "?revision=" + item.revision, "DELETE");
          await dashboard();
        })));
      row.append(info, controls);
      list.append(row);
    }
    if (!projects.length) list.append(node("p", "Você ainda não tem carrosséis.", "empty"));
    account.append(list);
  }

  function newPage() {
    $("new-title").value = "Novo carrossel";
    options($("new-style"), styles, defaultStyle);
    syncFormats();
    options($("new-profile"), profiles, "", "Sem perfil");
    account.hidden = true;
    $("welcome").hidden = false;
    $("new-title").focus();
  }

  function syncFormats() {
    const chosen = getStyle($("new-style").value);
    for (const button of document.querySelectorAll("[data-format]")) {
      button.hidden = !chosen?.formats?.[button.dataset.format];
    }
  }
  $("new-style").addEventListener("change", syncFormats);

  const back = node("button", "Voltar aos projetos", "button quiet");
  back.type = "button";
  back.addEventListener("click", () => run(dashboard));
  $("welcome").prepend(back);
  $("new-settings").addEventListener("submit", event => event.preventDefault());
  for (const format of document.querySelectorAll("[data-format]")) {
    format.addEventListener("click", () => run(async () => {
      if (!$("new-settings").reportValidity()) return;
      const profileId = $("new-profile").value || null;
      const styleId = $("new-style").value;
      const chosen = getStyle(styleId);
      const nativo = chosen?.family === "nativo" || chosen?.metrics?.layout === "nativo";
      const created = await request("/api/projects", "POST", {
        title: $("new-title").value, styleId, profileId,
        format: format.dataset.format,
        identity: profileId ? undefined : { name: "Seu nome", handle: "@seuusuario" },
        finish: nativo ? "original" : undefined,
        slides: [nativo ? {
          text: "{laranja}\nEscreva o texto do bloco.\nDestaque uma palavra com ==assim==.",
          position: "bottom", align: "center", background: "#000000", highlight: "#e0b04a"
        } : { text: "Escreva a primeira ideia do seu carrossel.\n\n**Destaque o que merece ser lembrado.**" }]
      });
      await open(created.id, created);
    }));
  }

  async function open(id, loaded) {
    const [saved, savedProfiles] = await Promise.all([loaded || request(projectUrl(id)), request("/api/profiles")]);
    profiles = savedProfiles;
    const style = getStyle(saved.styleId);
    if (!style) throw new Error("Este estilo não está disponível.");
    const { id: _, revision, updated, ...document } = saved;
    const images = new Map();
    function image(assetId) {
      if (!images.has(assetId)) images.set(assetId, loadImage(assetId));
      return images.get(assetId);
    }
    const [avatar, slides] = await Promise.all([
      image(document.identity.avatar),
      Promise.all(document.slides.map(async slide => ({
        ...slide,
        media: await image(slide.media),
        media2: await image(slide.media2)
      })))
    ]);
    record = { id, revision, snapshot: JSON.stringify(document) };
    conflict = false;
    $("project-title").value = document.title;
    options($("project-style"), styles, document.styleId);
    const oldProfile = document.profileId && !profiles.some(profile => profile.id === document.profileId)
      ? [{ id: document.profileId, name: "Perfil excluído" }] : [];
    options($("project-profile"), [...profiles, ...oldProfile], document.profileId, "Sem perfil");
    setLocation(id);
    account.hidden = $("welcome").hidden = true;
    editor.openProject({ ...document, ...document.identity, avatar, slides, style });
    $("save-state").textContent = "Salvo";
  }

  function snapshot() {
    const project = editor.getProject();
    if (!project) return "";
    return JSON.stringify({
      title: project.title.trim(), format: project.format, styleId: project.style.id, profileId: project.profileId,
      finish: project.finish || "original",
      identity: {
        name: project.name.trim(), handle: project.handle.trim(), avatar: project.avatar?.assetId || null,
        colors: project.colors, logoLight: project.logoLight, logoDark: project.logoDark
      },
      slides: project.slides.map(slide => ({
        ...slide,
        media: slide.media?.assetId || null,
        media2: slide.media2?.assetId || null
      }))
    });
  }

  function changed() {
    if (!record || conflict) return;
    clearTimeout(timer);
    if (record.snapshot === snapshot() && !saving) {
      $("save-state").textContent = "Salvo";
      return;
    }
    $("save-state").textContent = "Alterações pendentes";
    timer = setTimeout(() => { void save().catch(() => {}); }, 850);
  }

  async function save() {
    clearTimeout(timer);
    while (saving) await saving;
    if (!record) return;
    const current = snapshot();
    if (current === record.snapshot) return;
    if (conflict) throw new Error("O projeto mudou em outra aba ou via MCP.");
    const target = record;
    const document = JSON.parse(current);
    if (!document.title) {
      $("save-state").textContent = "Preencha o título para salvar.";
      throw new Error("Preencha o título para salvar.");
    }
    $("save-state").textContent = "Salvando…";
    saving = request(projectUrl(target.id), "PUT", { revision: target.revision, project: document })
      .then(saved => {
        target.revision = saved.revision;
        target.snapshot = current;
        $("save-state").textContent = "Salvo";
      }).catch(error => {
        conflict = error.status === 409;
        $("save-state").textContent = error.message;
        throw error;
      }).finally(() => { saving = null; });
    await saving;
    if (record === target) changed();
  }

  $("project-title").addEventListener("input", event => {
    editor.getProject().title = event.target.value;
    changed();
  });
  $("project-style").addEventListener("change", event => {
    const project = editor.getProject();
    const next = getStyle(event.target.value);
    if (!next?.formats?.[project.format]) {
      event.target.value = project.style.id;
      $("save-state").textContent = "Esse estilo não tem o formato deste projeto.";
      return;
    }
    project.style = next;
    editor.redraw();
  });
  $("project-profile").addEventListener("change", event => run(async () => {
    const project = editor.getProject();
    const selected = event.target.value;
    if (!selected) {
      project.profileId = null;
      changed();
      return;
    }
    const profile = profiles.find(item => item.id === selected);
    if (!profile) return;
    try {
      const avatar = await loadImage(profile.avatar);
      project.profileId = selected;
      editor.changeIdentity({ ...identityOf(profile), avatar });
    } catch (error) {
      event.target.value = project.profileId || "";
      throw error;
    }
  }));
  $("save-project").addEventListener("click", () => run(save));
  $("new").addEventListener("click", () => run(async () => {
    try {
      await save();
      if (record.snapshot !== snapshot()) await save();
    } catch {
      if (!confirm("Há alterações sem salvar. Voltar aos projetos e descartá-las?")) return;
    }
    await dashboard();
  }));
  window.addEventListener("beforeunload", event => {
    if (record && snapshot() !== record.snapshot) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  async function upload(file) {
    const type = imageType(file);
    if (!type) throw new Error("Use PNG, JPEG, WebP, HEIC ou AVIF.");
    if (file.size > 8 * 1024 * 1024) throw new Error("Cada imagem pode ter até 8 MB.");
    // Alguns navegadores entregam HEIC com tipo vazio; o servidor confere o conteúdo de qualquer forma.
    return request("/api/assets", "POST", file.type === type ? file : new Blob([file], { type }));
  }

  async function profileList() {
    profiles = await request("/api/profiles");
    accountPage("Perfis de criador", user.email);
    const actions = node("div", "", "actions account-actions");
    actions.append(button("+ Novo perfil", () => profileForm(), true), button("Voltar aos projetos", () => run(dashboard)));
    account.append(actions);
    const list = node("div", "", "record-list");
    for (const profile of profiles) {
      const row = node("article", "", "record");
      const info = node("div");
      info.append(node("h2", profile.name), node("p", profile.handle));
      const controls = node("div", "", "actions");
      controls.append(button("Editar", () => profileForm(profile), true),
        button("Excluir", () => run(async () => {
          if (!confirm("Excluir o perfil “" + profile.name + "”?")) return;
          await request("/api/profiles/" + profile.id, "DELETE");
          await profileList();
        })));
      row.append(info, controls);
      list.append(row);
    }
    if (!profiles.length) list.append(node("p", "Crie um perfil para reutilizar a identidade nos carrosséis.", "empty"));
    account.append(list);
  }

  function profileForm(profile) {
    accountPage(profile ? "Editar perfil" : "Novo perfil", user.email);
    const form = node("form", "", "account-form profile-form");
    form.innerHTML = `
      <div class="fields">
        <label>Nome <input type="text" name="name" required maxlength="100"></label>
        <label>@usuário <input type="text" name="handle" maxlength="80"></label>
      </div>
      <div class="profile-images"></div>
      <div class="palette-section">
        <h2>Cores padrão</h2>
        <div class="palette"></div>
      </div>
      <div class="actions">
        <button class="button primary" type="submit">Salvar perfil</button>
      </div>
      <p class="error" role="alert"></p>`;
    account.append(form);
    const data = profile ? identityOf(profile) : { ...emptyIdentity, colors: [] };
    data.colors = [...data.colors];
    form.elements.name.value = data.name;
    form.elements.handle.value = data.handle;
    const errorBox = form.querySelector(".error");
    const saveButton = form.querySelector("button[type=submit]");
    const cancel = button("Cancelar", () => run(profileList));
    form.querySelector(".actions").append(cancel);
    let pending = 0;

    for (const [field, label, accepted] of imageFields) {
      const box = node("div", "", "image-field " + field);
      const title = node("h2", label);
      const picture = node("div", "", "profile-picture");
      const input = document.createElement("input");
      input.type = "file";
      input.accept = accepted;
      input.hidden = true;
      const remove = button("Remover", () => { data[field] = null; refresh(); });
      const choose = button("Enviar", () => input.click());
      function refresh() {
        const id = data[field];
        picture.replaceChildren();
        remove.hidden = !id;
        choose.textContent = id ? "Trocar" : "Enviar";
        if (!id) {
          picture.append(node("span", "Sem arquivo"));
          return;
        }
        const img = node("img");
        img.src = assetUrl(id);
        img.alt = label;
        const download = node("a", "Baixar");
        download.href = assetUrl(id) + "?download=1";
        download.className = "image-download";
        picture.append(img, download);
      }
      input.addEventListener("change", async () => {
        const file = input.files[0];
        input.value = "";
        if (!file) return;
        pending += 1;
        saveButton.disabled = true;
        choose.disabled = remove.disabled = true;
        errorBox.textContent = "";
        try {
          if (field !== "avatar" && file.type !== "image/png") throw new Error("Os logos devem estar em PNG.");
          data[field] = (await upload(file)).id;
          refresh();
        } catch (error) {
          errorBox.textContent = error.message;
        } finally {
          pending -= 1;
          saveButton.disabled = pending > 0;
          choose.disabled = remove.disabled = false;
        }
      });
      refresh();
      const controls = node("div", "", "actions");
      controls.append(choose, remove);
      box.append(title, picture, controls, input);
      form.querySelector(".profile-images").append(box);
    }

    const palette = form.querySelector(".palette");
    function showPalette() {
      palette.replaceChildren();
      data.colors.forEach((color, index) => {
        const swatch = node("div", "", "swatch");
        const input = document.createElement("input");
        input.type = "color";
        input.value = color;
        input.setAttribute("aria-label", "Cor " + (index + 1));
        const hex = node("span", color.toUpperCase());
        input.addEventListener("input", () => {
          data.colors[index] = input.value;
          hex.textContent = input.value.toUpperCase();
        });
        const remove = button("×", () => { data.colors.splice(index, 1); showPalette(); });
        remove.setAttribute("aria-label", "Remover cor " + (index + 1));
        swatch.append(input, hex, remove);
        palette.append(swatch);
      });
      if (data.colors.length < 6) {
        palette.append(button("+ Cor", () => { data.colors.push("#4137b3"); showPalette(); }));
      }
    }
    showPalette();
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (pending) return;
      void run(async () => {
        saveButton.disabled = cancel.disabled = true;
        errorBox.textContent = "";
        try {
          await request(profile ? "/api/profiles/" + profile.id : "/api/profiles", profile ? "PUT" : "POST",
            { ...data, name: form.elements.name.value, handle: form.elements.handle.value });
          await profileList();
          editor.showStatus("Perfil salvo.");
        } catch (error) {
          errorBox.textContent = error.message;
        } finally {
          saveButton.disabled = cancel.disabled = false;
        }
      });
    });
  }

  async function tokensPage(newToken) {
    const tokens = await request("/api/tokens");
    accountPage("Conexão MCP", user.email);
    const form = node("form", "", "account-form token-form");
    form.innerHTML = `
      <label>Endereço MCP <input type="text" readonly name="endpoint"></label>
      <label>Nome do token <input type="text" name="label" required maxlength="60" placeholder="Ex. Codex"></label>
      <div class="actions"><button class="button primary" type="submit">Gerar token</button></div>`;
    form.elements.endpoint.value = location.origin + "/mcp";
    form.querySelector(".actions").append(button("Voltar aos projetos", () => run(dashboard)));
    account.append(node("p", "Use Streamable HTTP com Authorization: Bearer no cliente MCP."), form);
    form.addEventListener("submit", event => {
      event.preventDefault();
      void run(async () => {
        const token = await request("/api/tokens", "POST", { label: form.elements.label.value });
        await tokensPage(token.token);
      });
    });
    if (newToken) {
      const result = node("div", "", "record token-result");
      const label = node("label", "Copie agora. O token aparece uma única vez.", "stack");
      const input = document.createElement("input");
      input.type = "text";
      input.readOnly = true;
      input.value = newToken;
      label.append(input);
      result.append(label, button("Copiar", () => run(async () => {
        input.select();
        if (navigator.clipboard) await navigator.clipboard.writeText(input.value);
        else if (!document.execCommand("copy")) throw new Error("Copie o texto selecionado.");
        editor.showStatus("Token copiado.");
      })));
      account.append(result);
    }
    const list = node("div", "", "record-list");
    for (const token of tokens) {
      const row = node("article", "", "record");
      const info = node("div");
      info.append(node("h2", token.label), node("p", "Expira em " + new Date(token.expires).toLocaleDateString("pt-BR")));
      row.append(info, button("Revogar", () => run(async () => {
        if (!confirm("Revogar o token “" + token.label + "”?")) return;
        await request("/api/tokens/" + token.id, "DELETE");
        await tokensPage();
      })));
      list.append(row);
    }
    account.append(list);
  }

  account.append(node("p", "Carregando…"));
  void run(async () => {
    try {
      user = await request("/api/me");
      await enter();
    } catch (error) {
      loginPage();
      if (error.status !== 401) $("login-error").textContent = error.message;
    }
  });
  return { changed, upload };
}
