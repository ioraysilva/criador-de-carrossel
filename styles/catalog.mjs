export { NATIVO_FINISHES, applyNativoFinish } from "../public/nativo-text.mjs";
const x = {
  id: "x", name: "Estilo X", description: "Composição clara dos slides de referência.",
  colors: { paper: "#fdfdfd", ink: "#151515", handle: "#767676", number: "#777777",
    avatar: "#e9e8ed", initial: "#525064", image: "#ededed" },
  font: "Arial, Liberation Sans, Noto Color Emoji, sans-serif",
  metrics: { avatar: 94, nameSize: 36, handleSize: 28, imageGap: 34, imageRadius: 30,
    textInset: 70, textSize: 52, headlineScale: 1.33 },
  formats: {
    square: { height: 1080, mediaInset: 65, mediaMax: 474, mediaMin: 290, mediaTextSize: 41 },
    portrait: { height: 1350, mediaInset: 64, mediaMax: 623, mediaMin: 390, mediaTextSize: 44 }
  }
};

const tweetClaroGrande = {
  id: "tweet-claro-grande",
  name: "Tweet claro · foto grande",
  description: "Print de tweet em modo claro, com avatar grande, selo azul, menu e duas fotos quadradas.",
  colors: { paper: "#ffffff", ink: "#0f1419", handle: "#536471", number: "#536471",
    avatar: "#e9e8ed", initial: "#525064", image: "#eff3f4", menu: "#536471", badge: "#1d9bf0" },
  font: "Roboto, Helvetica, Arial, Liberation Sans, sans-serif",
  metrics: {
    avatar: 170, nameSize: 62, handleSize: 44, imageGap: 40, imageRadius: 20,
    imagePairGap: 10, imageLayout: "pair", textInset: 55, textSize: 56,
    textMinSize: 48, headlineScale: 1, lineHeight: 1.3, paragraphGap: 0.7,
    headerGap: 40, profileGap: 24, nameHandleGap: 8, verified: true,
    overflowMenu: true, numbers: false, appleEmoji: true
  },
  formats: {
    square: { height: 1080, mediaInset: 55, mediaMax: 470, mediaMin: 360, mediaTextSize: 52 },
    portrait: { height: 1350, mediaInset: 55, mediaMax: 480, mediaMin: 480, mediaTextSize: 56 }
  }
};


const nativo = {
  family: "nativo",
  description: "Carrossel no estilo da ferramenta de texto dos Stories do Instagram: foto em tela cheia e blocos de texto sólidos.",
  colors: {
    paper: "#000000", ink: "#ffffff", orange: "#CC2D15", gold: "#E0B04A",
    black: "#000000", white: "#ffffff"
  },
  metrics: {
    layout: "nativo", textSize: 54, textMinSize: 42, lineHeight: 1.18,
    padX: 32, padTop: 32, padBottom: 22, blockGap: 30, blockRadius: 0,
    sideMargin: 60, bottomMargin: 140, topMargin: 100, maxLines: 3,
    numbers: false, imageLayout: "cover", defaultBoxed: true
  },
  formats: {
    square: { height: 1080 },
    portrait: { height: 1350 }
  }
};

const nativoClassic = {
  ...nativo,
  id: "nativo-classic",
  name: "Nativo · Classic",
  variant: "classic",
  font: '"Nativo Classic", "Instrument Sans", Helvetica, Arial, sans-serif',
  description: "A mesma composição nativa, com a fonte Classic (sans do Instagram)."
};


export const defaultStyle = x.id;
export const styles = [x, {
  ...x, id: "x-escuro", name: "Estilo X · Escuro", description: "A composição do X sobre fundo escuro.",
  colors: { paper: "#15181c", ink: "#f2f3f4", handle: "#afb5bd", number: "#afb5bd",
    avatar: "#2a3039", initial: "#e4e7ed", image: "#22262d" }
}, tweetClaroGrande, nativoClassic];


export function findStyle(id) {
  return styles.find(style => style.id === id);
}

export function styleSupportsFormat(id, format) {
  return Boolean(findStyle(id)?.formats?.[format]);
}
