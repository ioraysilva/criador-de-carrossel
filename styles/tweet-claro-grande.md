# Estilo `tweet-claro-grande`

Print de tweet em modo claro, pensado para post estático 4:5 (1080×1350) no Instagram, com a foto de perfil grande o bastante para não “sumir” na grade.

O avatar do Estilo X tem 94 px; aqui ele tem 170 px. Os estilos `x` e `x-escuro` continuam iguais.

## Onde está

- Definição: `styles/catalog.mjs` (id `tweet-claro-grande`)
- Renderização: `public/renderer.mjs` (selo, menu `···`, duas fotos quadradas, emoji Apple, entrelinha 1,3)
- Emoji Apple: o 🚨 vem do pacote `emoji-datasource-apple` (baixe com `npm run emoji`) ou de `public/emoji-apple/1f6a8.png`, se você colocar o arquivo lá; o mapa fica em `public/apple-emoji.mjs`
- No editor: ao escolher este estilo, cada slide aceita **imagem esquerda** (`media`) e **imagem direita** (`media2`), com enquadramento separado (`fit2`, `x2`, `y2`)
- Exportação: `exports.mjs` carrega a segunda imagem e os PNGs de emoji

## Métricas (1080 de largura)

| Peça | Valor |
|---|---|
| Formato alvo | portrait 1080×1350 (4:5) |
| Fundo | `#ffffff` |
| Fonte | Roboto / Helvetica / Arial (sem Noto Color Emoji) |
| Avatar | 170 px (~16% da largura), circular |
| Nome | 62 px, negrito, selo azul `#1d9bf0` à direita |
| Handle | 44 px, `#536471` |
| Menu | três pontinhos cinza no canto direito, na altura do nome |
| Texto | 56 px (mínimo 48), preto `#0f1419`, entrelinha 1,3, margem 55 px |
| Fotos | duas quadradas lado a lado, ~480 px, vão 10 px, cantos 20 px |
| Número do slide | oculto por padrão |

## Como usar

No editor, crie um carrossel no formato retrato e escolha **Tweet claro · foto grande**. Cadastre a persona (nome, @, foto). Se o nome completo não couber numa linha no tamanho 62 px, use só o nome curto (ex.: `Ana Souza`) e mantenha o handle. No texto, `**negrito**` e o emoji 🚨 (renderizado com PNG Apple, não Noto). Envie as duas fotos e exporte o PNG.

Se precisar de outro emoji Apple neste estilo, coloque o PNG em `public/emoji-apple/` e registre em `public/apple-emoji.mjs`.
