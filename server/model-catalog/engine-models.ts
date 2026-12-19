import type { ModelCatalog as EngineModels } from "../contracts.ts";
import type { CatalogModel, CatalogProvider } from "./trim.ts";

const isVersion = (token: string) => /^\d+(\.\d+)*$/.test(token);
const WORDS: Record<string, string> = { gpt: "GPT", ai: "AI", oss: "OSS" };
const DATED_SNAPSHOT = /-\d{8}$/;

export function prettyModelLabel(label: string, id: string): string {
  const source = label.trim() || id;
  if (/\s/.test(source)) return source;
  const tokens: string[] = [];
  for (const token of source.split(/[-_]/).filter(Boolean)) {
    const previous = tokens[tokens.length - 1];
    if (previous !== undefined && /^\d{1,2}$/.test(token) && /^\d{1,2}(\.\d{1,2})*$/.test(previous)) {
      tokens[tokens.length - 1] = `${previous}.${token}`;
      continue;
    }
    tokens.push(token);
  }
  const words = tokens.map((token) => WORDS[token.toLowerCase()] ?? (/[A-Z]/.test(token) ? token : token.charAt(0).toUpperCase() + token.slice(1)));
  let out = "";
  words.forEach((word, index) => {
    if (index === 0) out = word;
    else out += words[index - 1] === "GPT" && index === 1 && isVersion(word) ? `-${word}` : ` ${word}`;
  });
  return out || id;
}

const catalogLabel = (model: CatalogModel) => model.name.replace(/\s*\(latest\)$/iu, "") || model.id;

function newestListed(listed: ReadonlySet<string>, provider: CatalogProvider): CatalogModel | undefined {
  let newest: CatalogModel | undefined;
  for (const id of listed) {
    const model = provider.models[id];
    if (model?.release_date && (!newest?.release_date || model.release_date > newest.release_date)) newest = model;
  }
  return newest;
}

const familyOf = (id: string) => `${id.split("-")[0]}-`;

function releasedSince(listed: ReadonlySet<string>, provider: CatalogProvider): CatalogModel[] {
  const newest = newestListed(listed, provider);
  const since = newest?.release_date;
  if (!newest || !since) return [];
  const family = familyOf(newest.id);
  return Object.values(provider.models)
    .filter((model) => model.release_date !== undefined && model.release_date > since && model.id.startsWith(family)
      && !DATED_SNAPSHOT.test(model.id))
    .sort((a, b) => b.release_date!.localeCompare(a.release_date!) || a.id.localeCompare(b.id));
}

export function nameEngineModels(list: EngineModels, provider: CatalogProvider | undefined, additions: boolean): EngineModels {
  const options: EngineModels["options"] = list.options.map((option) => {
    if (option.custom) return option;
    const known = provider?.models[option.id];
    if (!known) return { ...option, label: prettyModelLabel(option.label, option.id) };
    const context = known.limit?.context;
    return { ...option, label: catalogLabel(known), ...(option.contextWindow === undefined && context ? { contextWindow: context } : {}) };
  });
  if (!additions || !provider) return { ...list, options };
  const added = releasedSince(new Set(options.map((option) => option.id)), provider).map((model) => ({
    id: model.id, label: catalogLabel(model), ...(model.limit?.context ? { contextWindow: model.limit.context } : {}),
  }));
  return { ...list, options: [...added, ...options] };
}
