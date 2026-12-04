import { canonical, type PayoffDsl } from "./dsl.js";
import { PROVIDERS, translate, type Provider, type Translation } from "./translate.js";

export type Vote = { agreed: boolean; dsl?: PayoffDsl; reason: string; translations: Translation[] };

export function tally(translations: Translation[], quorum = 2): Omit<Vote, "translations"> {
  const valid = translations.filter((t) => t.dsl);
  if (valid.length < quorum) return { agreed: false, reason: `only ${valid.length} valid translation(s), quorum ${quorum}` };
  const keys = new Set(valid.map((t) => canonical(t.dsl!)));
  if (keys.size > 1) {
    return { agreed: false, reason: `translations disagree (${valid.map((t) => t.provider).join(", ")} gave ${keys.size} different payoffs)` };
  }
  return { agreed: true, dsl: valid[0].dsl, reason: `${valid.length}/${translations.length} translations agree` };
}

export async function vote(termSheet: string, providers: Provider[] = PROVIDERS, quorum = 2): Promise<Vote> {
  const translations = await Promise.all(providers.map((p) => translate(p, termSheet)));
  return { ...tally(translations, quorum), translations };
}
