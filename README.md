# Criador de carrossel

Editor de carrosséis para Instagram em dois estilos: **print de post do X (Twitter)** e **texto nativo dos Stories do Instagram (Classic)**. Tem login, projetos e perfis de criador por conta. Use o navegador para editar e baixar os slides. Use MCP para ler e editar os mesmos projetos a partir de um cliente conectado.

## Rodar no computador

Com Node.js 24 LTS, abra um terminal na pasta extraída e execute:

```sh
npm ci
npm run emoji
npm run user:add -- seu-email@exemplo.com
npm start
```

O comando de criação pede uma senha de pelo menos 12 caracteres. Abra [localhost:3000](http://localhost:3000) e entre com esse e-mail e senha. Para criar outras contas, repita o comando de criação com o e-mail de cada pessoa. O provisionamento de contas é feito pelo operador do servidor.

Em **Perfis de criador**, cadastre nome, @usuário, foto, até seis cores e dois logos PNG, um para fundos claros e outro para fundos escuros. Em **Novo carrossel**, escolha perfil, estilo e formato. Cada projeto guarda uma cópia do perfil selecionado. O estilo X usa nome, @usuário e avatar, com a paleta e os logos disponíveis para novos modelos.

O formato é definido na criação. O estilo pode ser trocado na edição. O editor salva automaticamente e também oferece **Salvar**. Baixe um slide em PNG, todos os slides em PNG (um arquivo por slide), o carrossel inteiro em ZIP ou a imagem anexada ao slide. Fotos PNG, JPEG, WebP, HEIC (iPhone) e AVIF são aceitas; HEIC e AVIF viram JPEG no envio. Os logos e a foto podem ser baixados pela tela do perfil.

Em cada slide, marque **Usar primeiro parágrafo como headline** para aumentar o primeiro bloco. Separe os parágrafos com uma linha em branco. Selecione qualquer trecho e use **B**, **Aplicar cor** ou **Remover cor**. Os estilos podem ser combinados no mesmo trecho.

## Rodar em servidor

Execute uma instância da aplicação com um volume persistente. O banco SQLite guarda usuários, sessões, tokens, projetos, perfis, imagens e limites de requisições. Use disco local ao servidor. Para backup consistente, pare a aplicação e faça uma cópia da pasta de dados ou use o backup online do SQLite.

Exemplo com Docker, com a porta publicada somente no loopback do host para um proxy HTTPS:

```sh
docker build -t criador-de-carrossel .
docker volume create criador-de-carrossel-dados
docker run --rm -it -v criador-de-carrossel-dados:/app/data criador-de-carrossel npm run user:add -- seu-email@exemplo.com
docker run -d --name criador-de-carrossel --restart unless-stopped \
  -p 127.0.0.1:3000:3000 -v criador-de-carrossel-dados:/app/data \
  -e NODE_ENV=production -e PUBLIC_URL=https://carrossel.exemplo.com \
  criador-de-carrossel
```

Em produção, defina `PUBLIC_URL` com a origem pública HTTPS e mantenha a porta do processo atrás do proxy. O proxy deve preservar o cabeçalho `Host`. Para distinguir os IPs dos clientes, faça o proxy substituir cabeçalhos encaminhados recebidos externamente e configure `TRUST_PROXY` com o endereço ou CIDR do proxy imediato visto pelo processo. Sem essa configuração, os limites por IP usam o endereço da conexão direta.

Fora do Docker, as configurações são `PORT` (3000), `HOST` (127.0.0.1), `DATABASE_PATH` (data/app.sqlite), `PUBLIC_URL` e `TRUST_PROXY`. Use a mesma pasta de execução ou o mesmo `DATABASE_PATH` no comando de provisionamento e no servidor. Em Linux, instale Liberation Sans para renderizar os PNGs no servidor com métricas compatíveis com Arial.

O login usa scrypt e sessões com cookies HttpOnly, SameSite e Secure em HTTPS. Cada imagem, perfil e projeto pertence a uma conta. A aplicação valida origem, Host e tipos de imagem e usa revisões de projeto para evitar sobrescritas concorrentes. Em 15 minutos, há até 6 tentativas de login por e-mail e 20 por IP. Por minuto, a API aceita até 240 requisições por conta e 360 por IP. O MCP aceita até 90 por conta e 180 por IP. Uploads e renderização no servidor têm limites próprios, compartilhados entre API e MCP. Respostas HTTP com limite excedido incluem `Retry-After`.

## Conectar por MCP

1. Entre no editor e abra **Conexão MCP**.
2. Gere um token e copie-o. Ele aparece uma única vez, vence após 90 dias e pode ser revogado nessa mesma tela.
3. Configure um cliente compatível com **Streamable HTTP** usando a URL exibida, terminada em `/mcp`, e o cabeçalho `Authorization: Bearer <token>`.

O token dá acesso aos projetos e perfis da conta que o criou. O cliente pode listar estilos e perfis, salvar um perfil, listar, ler, criar e atualizar projetos, enviar imagens e renderizar um slide PNG. As chamadas de atualização de projeto exigem a revisão atual. Use `get_project` para obtê-la. O upload MCP recebe Base64 com até 2 MB por imagem. Pelo navegador, cada arquivo pode ter até 8 MB. Clientes precisam aceitar configuração de token Bearer, pois a autenticação é feita pelo token emitido no painel.

No objeto de cada slide, use `headline: true` para ampliar o primeiro parágrafo. No campo `text`, use `**negrito**` e `[cor=#0783c8]texto colorido[/cor]`. Cada marcação fica dentro de uma linha.

## Estilos

| Estilo | ID | O que é |
|---|---|---|
| Estilo X | `x` | Print de post do X em fundo claro: avatar, nome, @, texto e uma imagem |
| Estilo X · Escuro | `x-escuro` | A mesma composição em fundo escuro |
| Tweet claro · foto grande | `tweet-claro-grande` | Avatar de 170 px, selo azul e duas fotos quadradas. Detalhes em `styles/tweet-claro-grande.md` |
| Nativo · Classic | `nativo-classic` | Texto em blocos sólidos sobre foto em tela cheia, como a ferramenta de texto dos Stories. Detalhes em `styles/nativo.md` |

Os emojis no padrão iOS vêm do pacote `emoji-datasource-apple`, baixado por `npm run emoji` (o `docker build` faz isso sozinho). As imagens dos emojis são da Apple e não vêm no repositório.

## Adicionar estilos

Inclua uma definição em `styles/catalog.mjs` com ID único, nome e descrição. Use o objeto do Estilo X como base para ajustar cores, fonte, tamanhos, margens e moldura de imagem em cada formato. Reinicie o servidor. O novo estilo aparece na criação, no editor e no MCP. Mantenha o ID dos estilos usados por projetos salvos. Para introduzir outro tipo de composição, amplie o renderizador compartilhado em `public/renderer.mjs`. A identidade do criador contém `colors`, `logoLight` e `logoDark` para esses novos modelos.

## Verificar

```sh
npm test
```

Os testes sobem um servidor e verificam login, isolamento entre contas, persistência em SQLite, perfis, alterações concorrentes, downloads, limites e chamadas MCP com o SDK oficial.

## Licença

Código sob a licença MIT (arquivo `LICENSE`): pode usar, modificar e distribuir, inclusive em projetos comerciais, mantendo o aviso de copyright. A fonte Instrument Sans segue a SIL Open Font License 1.1 (`public/fonts/instrument-sans/OFL.txt`). As imagens de emoji da Apple, baixadas por `npm run emoji`, não fazem parte do repositório e seguem os termos da Apple.
