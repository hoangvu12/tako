import { isRecord } from "../../../packages/shared/json.ts";
import { agentBrowserArguments } from "../browser/agent-browser-args.ts";
import { stepAction } from "../browser/agent-browser-batch.ts";
import { BATCH_TOOL } from "../browser/tools.ts";
import { mask, redactSecretsInText, scrubHeldSecrets } from "../redact.ts";

const VALUE = /(?:'([^'\n]+)'|"((?:[^"`$\n]|\$(?!\())+)"|([^\s;|&()<>`"'«»]+))/.source;
const SAME_COMMAND = /(?:'[^'\n]*'|"[^"\n]*"|[^;|&\n'"]){0,2000}?/.source;
const NAMED = new RegExp(`((?:password|passwd|passphrase|(?<![A-Za-z0-9])pass)["']?\\s*[=:]\\s*)${VALUE}`, "gi");
const SPOKEN = new RegExp(`(\\b(?:password|passwd|passphrase)\\s+is(?:\\s*:\\s*|\\s+)(?!(?:a|an|at|empty|expired|in|incorrect|invalid|missing|needed|not|on|required|the|too|weak|wrong)\\b))${VALUE}`, "gi");
const FLAG = new RegExp(`(--(?:[a-z]+-)*(?:password|passwd|passphrase|pass|token|secret|api-key)(?:=|\\s+)(?!-))${VALUE}`, "gi");
const CURL_USER = new RegExp(`(\\bcurl\\b${SAME_COMMAND}\\s(?:-u\\s*|--user(?:=|\\s+)))(?:'([^':\\n]+:)([^'\\n]+)'|"([^":\\n]+:)([^"\`$\\n]+)"|([^\\s:"'\`$]+:)([^\\s;|&()<>\`"'«»]+))`, "gi");
const MYSQL_PASSWORD = new RegExp(`(\\b(?:mysql|mariadb)[a-z-]*\\s(?:${SAME_COMMAND}\\s)?-p)${VALUE}`, "g");
const SECRET_LABEL = /(?:passwor[dt]|passwd|passphrase|passcode|secret|credential|cookie|authorization|token|(?:api|private|session)[_ -]?key|[_.-]key)s?[_ -]?\d*(?:[_ -]?(?:value|hash|again|repeat|confirm|confirmation))?(?:\s+for\s.*)?(?:\s*\([^)]*\))?[\s:*]*$/i;
const BARE_KEY = /^keys?$/i;
const KEY_PRESS = /^(?:(?:control|ctrl|shift|alt|option|meta|cmd|command|super)\+)*(?:\S|f\d{1,2}|enter|return|tab|escape|esc|space|backspace|delete|insert|home|end|page ?(?:up|down)|(?:arrow ?)?(?:up|down|left|right))$/i;
const SECRET_FIELD = /passwor[dt]|passwd|passphrase|passcode|\b(?:pass|pwd|pin|otp|cvv|cvc)\b|secret|token|one.?time|security code|card number|contraseña|senha|mot de passe|mật khẩu|пароль|密码|密碼|パスワード|비밀번호/iu;
const NAMELESS_FIELD = /^(?:input|textbox|textarea|form|div|nth|child|of|type|first|last|text|e|\d|[\s()*,+~])*$/i;
const FILLS_A_FIELD = /pass|pwd|\.value\b|setAttribute|execCommand|insertText/i;
const NAMES_A_PLACE = /(?:querySelector(?:All)?|getElementById|getElementsBy\w+|closest|matches|Event|getAttribute|addEventListener)\(\s*$/;
const LITERAL = /(["'`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;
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

const labelsSecret = (field: object): boolean =>
  ["name", "label", "field", "key", "type"].some((naming) => SECRET_LABEL.test(String((field as Record<string, unknown>)[naming] ?? "")));

export function withoutSecrets(value: unknown): unknown {
  return mapParts(value, (part, key) => {
    if (SECRET_LABEL.test(key) || (BARE_KEY.test(key) && !(typeof part === "string" && KEY_PRESS.test(part)))) return blankWhole(part);
    if (typeof part === "string") return redactSecretsInText(blankInText(scrubHeldSecrets(part)));
    if (part !== null && typeof part === "object" && "value" in part && labelsSecret(part)) return { ...part, value: blankWhole(part.value) };
    return part;
  });
}

export const namesASecret = (field: string): boolean => SECRET_FIELD.test(field);

const mayHoldASecret = (field: string | undefined): boolean => field === undefined || namesASecret(field) || NAMELESS_FIELD.test(field);

const withoutTypedText = (script: string): string => FILLS_A_FIELD.test(script)
  ? script.replace(LITERAL, (whole, quote: string, text: string, at: number) => NAMES_A_PLACE.test(script.slice(0, at)) ? whole : `${quote}${mask(text)}${quote}`)
  : script;

type Args = Record<string, unknown>;

export function withoutTypedSecrets(name: string, args: Args, fieldOf: (name: string, args: Args) => string | undefined): Args {
  if (name === BATCH_TOOL) {
    return { ...args, steps: Array.isArray(args.steps) ? args.steps.map((step) => {
      const action = stepAction(step);
      if (!isRecord(action)) return step;
      const { do: does, ...rest } = action;
      return { do: does, ...withoutTypedSecrets(`agent_browser_${does}`, rest, fieldOf) };
    }) : args.steps };
  }
  const given = agentBrowserArguments(name, args);
  if ((name === "agent_browser_fill" || name === "agent_browser_type") && typeof given.text === "string") {
    return mayHoldASecret(typeof given.selector === "string" ? fieldOf(name, given) : undefined) ? { ...given, text: mask(given.text) } : args;
  }
  return name === "agent_browser_eval" && typeof given.script === "string" ? { ...given, script: withoutTypedText(given.script) } : args;
}
