import { mask, scrubHeldSecrets } from "../redact.ts";

const VALUE = /(?:'([^'\n]+)'|"((?:[^"`$\n]|\$(?!\())+)"|([^\s;|&()<>`"'«»]+))/.source;
const NAMED = new RegExp(`((?:password|passwd|passphrase|(?<![A-Za-z0-9])pass)["']?\\s*[=:]\\s*)${VALUE}`, "gi");
const SPOKEN = new RegExp(`(\\b(?:password|passwd|passphrase)\\s+is\\s+(?!(?:a|an|at|empty|expired|in|incorrect|invalid|missing|needed|not|on|required|the|too|weak|wrong)\\b))${VALUE}`, "gi");
const FLAG = new RegExp(`(--(?:[a-z]+-)*(?:password|passwd|passphrase|pass|token|secret|api-key)(?:=|\\s+)(?!-))${VALUE}`, "gi");
const CURL_USER = /(\bcurl\b[^\n]{0,2000}?\s(?:-u\s*|--user(?:=|\s+)))(?:'([^':\n]+:)([^'\n]+)'|"([^":\n]+:)([^"`$\n]+)"|([^\s:"'`$]+:)([^\s;|&()<>`"'«»]+))/gi;
const MYSQL_PASSWORD = new RegExp(`(\\b(?:mysql|mariadb)[a-z-]*\\s(?:[^\\n]{0,2000}?\\s)?-p)${VALUE}`, "g");
const SECRET_FIELD = /passw|passphrase|passcode|secret|credential|api[_ -]?keys?|private[_ -]?key|tokens?$/i;
const VARIABLE_REFERENCE = /^(?:\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|%[A-Za-z_][A-Za-z0-9_]*%|\$)$/;

const hidden = (value: string): string => VARIABLE_REFERENCE.test(value) ? value : mask(value);

function blankInText(text: string): string {
  let out = text;
  for (const shape of [NAMED, SPOKEN, FLAG, MYSQL_PASSWORD]) {
    out = out.replace(shape, (_whole, lead: string, single?: string, double?: string, bare?: string) =>
      single !== undefined ? `${lead}'${hidden(single)}'` : double !== undefined ? `${lead}"${hidden(double)}"` : `${lead}${hidden(bare!)}`);
  }
  return out.replace(CURL_USER, (_whole, lead: string, singleName?: string, single?: string, doubleName?: string, double?: string, bareName?: string, bare?: string) =>
    singleName ? `${lead}'${singleName}${hidden(single!)}'` : doubleName ? `${lead}"${doubleName}${hidden(double!)}"` : `${lead}${bareName}${hidden(bare!)}`);
}

function mapParts(value: unknown, change: (part: unknown, key: string) => unknown): unknown {
  return JSON.parse(JSON.stringify(value), (key, part: unknown) => change(part, key));
}

const blankWhole = (value: unknown): unknown =>
  mapParts(value, (part) => typeof part === "string" || typeof part === "number" ? mask(String(part)) : part);

const namesSecret = (field: object): boolean =>
  ["name", "label", "field", "key", "type"].some((naming) => SECRET_FIELD.test(String((field as Record<string, unknown>)[naming] ?? "")));

export function blankTypedPasswords(value: unknown): unknown {
  return mapParts(value, (part, key) => {
    if (SECRET_FIELD.test(key)) return blankWhole(part);
    if (typeof part === "string") return blankInText(scrubHeldSecrets(part));
    if (part !== null && typeof part === "object" && "value" in part && namesSecret(part)) return { ...part, value: blankWhole(part.value) };
    return part;
  });
}
