import { AppError, projectInput, validated } from "./model.mjs";
import { styleSupportsFormat } from "./styles/catalog.mjs";

function checked(document) {
  if (!styleSupportsFormat(document.styleId, document.format)) {
    throw new AppError(400, "Este estilo não tem o formato escolhido.");
  }
  return document;
}

export function projectDocument(store, owner, input) {
  if (input?.profileId && input.identity === undefined) {
    const { id, updated, ...identity } = store.profile(owner, input.profileId);
    return checked(validated(projectInput, { ...input, identity }));
  }
  return checked(validated(projectInput, input));
}
