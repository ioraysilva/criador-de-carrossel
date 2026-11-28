# Estilo `nativo-classic`

Carrossel no formato retrato 4:5 (1080×1350) que imita um texto feito na ferramenta dos Stories do Instagram: foto comum em tela cheia (ou slide liso) e texto em blocos sólidos ou direto no fundo, sem cabeçalho de perfil, avatar ou setas.

- **Nativo · Classic** (`nativo-classic`): sans, no lugar da fonte Classic do Instagram.

O acabamento padrão é o **Nativo original**: bordas retas (raio 0) e padding justo, como nos Stories. A variação **refinada** (raio 10 e padding um pouco maior) fica no seletor Acabamento do projeto.

## Onde está

- Definição: `styles/catalog.mjs` (id `nativo-classic`, `family: "nativo"`)
- Acabamento: `NATIVO_FINISHES` / `applyNativoFinish` em `public/nativo-text.mjs` (campo de projeto `finish`: `original` ou `refinada`)
- Renderização: `public/renderer.mjs` (`layoutNativo` / `paintNativo`)
- Marcação dos blocos: `public/nativo-text.mjs`
- Fonte embutida: `public/fonts/instrument-sans/` (registrada no PNG pelo `styles/fonts.mjs`)
- No editor: ao escolher o estilo, o painel troca para foto de fundo, slide liso, acabamento, posição, alinhamento, bloco/texto direto e cores

## Fonte

O Instagram não libera as fontes originais dos Stories. A Classic usa uma substituta livre: **Instrument Sans Regular** (SIL Open Font License 1.1), em `public/fonts/instrument-sans/InstrumentSans-Regular.ttf`, com a licença ao lado. Não use as fontes proprietárias do Instagram nem da Apple.

## Métricas (1080 de largura)

| Peça | Valor |
|---|---|
| Formato alvo | portrait 1080×1350 (4:5); o quadrado 1080×1080 também renderiza |
| Fundo | Foto do slide em *cover*, sem tratamento. Sem foto, a cor do slide liso (padrão `#000000`) |
| Fonte | regular, 54 px (mínimo 42 se o texto não couber), entrelinha 1,18 |
| Acabamento original (padrão) | raio 0, padding 32 × 32 × 22 px (esquerda/direita, topo, base) |
| Acabamento refinada | raio 10 px, padding 40 × 28 × 30 px |
| Vão entre blocos | 30 px |
| Margens laterais mínimas | 60 px |
| Posição | embaixo (margem inferior 140 px) ou no meio |
| Destaque padrão | `#E0B04A` |
| Laranja dos blocos | `#CC2D15` |
| Bloco padrão | laranja, com texto branco |

## Cores, alinhamento e bloco

Tudo é personalizável no editor, por slide e por bloco. Há seletor livre (color picker + hexadecimal `#RRGGBB`) e presets: preto, branco, laranja `#CC2D15` e dourado de destaque.

Por projeto:

- `finish`: `original` (padrão) ou `refinada`

Por slide:

- `background`: cor do slide liso (quando não há foto)
- `align`: alinhamento padrão (`center`, `left`, `right`)
- `position`: `bottom` ou `middle`
- `highlight`: cor padrão do destaque (`==palavra==`)

Por bloco, no começo do parágrafo (o editor escreve isso pelos seletores):

```
{laranja}
{preto}
{branco}
{livre}
{livre texto=#000000 alinhar=esquerda}
{fundo=#112233 texto=#f4e8c0 alinhar=esquerda destaque=#00cc88}
```

`{livre}` (ou `{sem-bloco}`) solta o texto direto no fundo, sem retângulo atrás. O seletor **Usar bloco atrás do texto** liga e desliga isso. Sem prefixo, o bloco é laranja com texto branco (ou preto sobre fundo claro). Uma palavra destacada com `==palavra==` ou `[palavra]` entra na cor de destaque do bloco ou do slide. `[cor=#rrggbb]…[/cor]` vale para uma cor pontual.

Alinhamento à esquerda encosta o bloco (ou o texto livre) na margem esquerda e alinha o texto à esquerda; à direita, o espelho disso; no centro, bloco e texto ficam no meio.

## Como usar

No editor, crie um carrossel no formato retrato e escolha **Nativo · Classic**. O acabamento já vem como **Original · bordas retas**; troque para **Refinado** se quiser cantos e padding maiores. Envie a foto de fundo (uma foto comum; se quiser P&B, envie a foto já em P&B) ou deixe o slide liso. Escreva um bloco por parágrafo, separado por linha em branco. Ajuste posição, alinhamento, bloco/texto direto e cores nos seletores, ou edite o prefixo `{…}` direto no texto. Exporte o PNG.
