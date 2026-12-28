import type { ModelCatalog } from "../contracts.ts";

const MID_SIZE = /(?:^|[^a-z])(?:sonnet|terra|flash|[a-z]*stral-medium)(?=$|[^a-z])/i;
const SPECIAL_BUILD = /(?:^|[^a-z])(?:lite|thinking|high|xhigh|max|pro|fast|image|audio|tts|live|free)(?=$|[^a-z])/i;
const FREE = /(?:^|[^a-z])free(?=$|[^a-z])/i;

const CODEX_THROUGH_OWN_PROVIDER = /::gpt-/;
const TESTED_THROUGH_OWN_PROVIDER = "gpt-6.3-astra";

const billedTo = (id: string): string => /^.*(?:::|\/)/.exec(id)?.[0] ?? "";
const withoutDate = (id: string): string => id.replace(/\d{6,}/g, "");
const family = (id: string): string => withoutDate(id).replace(/[\d.-]+/g, "-");
const version = (id: string): number[] => (withoutDate(id).slice(billedTo(id).length).match(/\d+/g) ?? []).map(Number);

function newerThan(a: string, b: string): boolean {
  const [left, right] = [version(a), version(b)];
  const differs = left.findIndex((part, at) => part !== right[at]);
  return differs !== -1 && left[differs]! > (right[differs] ?? 0);
}

export function checkingModel(catalog: ModelCatalog, own: string, refused: ReadonlySet<string>): string {
  if (FREE.test(own)) return own;
  if (CODEX_THROUGH_OWN_PROVIDER.test(own)) {
    const tested = `${billedTo(own)}${TESTED_THROUGH_OWN_PROVIDER}`;
    if (!refused.has(tested) && catalog.options.some((option) => option.id === tested)) return tested;
  }
  const current = catalog.options.find((option) => option.id === own);
  const midSize = catalog.options.filter((option) => MID_SIZE.test(option.id) && !SPECIAL_BUILD.test(option.id)
    && !option.orgBlocked && !refused.has(option.id)
    && Boolean(option.custom) === Boolean(current?.custom) && option.provider === current?.provider
    && billedTo(option.id) === billedTo(own)).map((option) => option.id);
  return midSize.filter((id) => family(id) === family(midSize[0]!))
    .reduce((newest, id) => newest && !newerThan(id, newest) ? newest : id, "") || own;
}
