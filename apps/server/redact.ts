// Native protocol logs keep the shape of credentials, never their values: they get pasted into issues.

const SECRET_KEY_PARTS = [
  "token", "secret", "password", "passwd", "apikey", "api_key", "authorization", "auth_token",
  "credential", "cookie", "passphrase", "privatekey", "private_key", "sessionkey", "session_key",
];

export function isSecretName(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower === "tako_gate_upstream" || lower === "tako_remote_mcp_server" || lower.startsWith("tako_remote_mcp_config_")) return true;
  if (SECRET_KEY_PARTS.some((part) => lower.includes(part))) return true;
  return /(^|[_.-])keys?$/.test(lower);
}

import { isRecord } from "../../packages/shared/json.ts";
import { mask, redactSecretsInText } from "../../packages/shared/redact.ts";

export { addHeldSecretScrubber, HELD_SECRET_MASK, mask, redactSecretsInText, scrubHeldSecrets } from "../../packages/shared/redact.ts";

const MAX_DEPTH = 12;

export const SECRET_FIELD = /passwor[dt]|passwd|passphrase|passcode|\b(?:pass|pwd|pin|otp|cvv|cvc|clave)\b|secret(?!ar)|token|one.?time|security code|card number|kennwort|wachtwoord|contraseña|senha|palavra-passe|mot de passe|parola(?! chiave)|şifre|hasło|mật khẩu|пароль|पासवर्ड|密码|密碼|パスワード|暗証番号|비밀번호/iu;
export const namesASecret = (field: string): boolean => SECRET_FIELD.test(field);

const COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?\*\//, PATTERN = /(?<=[(,=:[!&|?{};\n]\s*|\breturn\s+)\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\//, QUOTED = /(["'`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/;
const LITERAL = new RegExp([COMMENT, PATTERN, QUOTED].map(({ source }) => source).join("|"), "g");
export const withoutLiterals = (script: string, isKept: (at: number) => boolean): string =>
  script.replace(LITERAL, (whole, quote: string | undefined, text: string, at: number) => quote === undefined || isKept(at) ? whole : `${quote}${mask(text)}${quote}`);

type Fields = Record<string, unknown>;
const isText = (value: unknown): value is string => typeof value === "string";
const GIVES_TEXT = /\b(?:type|fill|changes|promptText)\b/u, WORKS_A_SCREEN = /\bcontrol\b/u, SAYS_WHERE_CHARS = 60;
const SAYS_WHERE = /(?:\b(?:tako|open|press|type|choose|key|waitFor|read)\(\s*|\b(?:do|name|near|kind|window|title|url)["']?\s*:\s*)$/u;
const withoutTypedInScript = (script: string): string =>
  GIVES_TEXT.test(script) ? withoutLiterals(script, (at) => SAYS_WHERE.test(script.slice(Math.max(0, at - SAYS_WHERE_CHARS), at))) : script;

function withoutValues(given: unknown, blanksIn: "fill" | "changes"): unknown {
  const blanks = isRecord(given) ? given[blanksIn] : undefined;
  return isRecord(given) && isRecord(blanks) ? { ...given, [blanksIn]: Object.fromEntries(Object.entries(blanks).map(([blank, value]) => [blank, isText(value) ? mask(value) : value])) } : given;
}
function withoutTyped(fields: Fields): Fields {
  const { do: act, text, promptText, selector, job, learn } = fields, out = { ...fields };
  if (isText(text) && (act === "type" || isText(selector) && namesASecret(selector))) out.text = mask(text);
  if (isText(text) && act === "script") out.text = withoutTypedInScript(text);
  if (isText(promptText) && isText(act)) out.promptText = mask(promptText);
  for (const key of ["script", "code"]) {
    const script = fields[key];
    if (isText(script) && WORKS_A_SCREEN.test(script)) out[key] = withoutTypedInScript(script);
  }
  if (job !== undefined) out.job = withoutValues(job, "fill");
  if (learn !== undefined) out.learn = withoutValues(learn, "changes");
  return out;
}

const HOLDS_A_CALL = /^\s*\{[\s\S]*"(?:steps|job|learn|selector|script|code)"\s*:/u;
function withoutTypedInJson(text: string, depth: number): string {
  if (!HOLDS_A_CALL.test(text)) return redactSecretsInText(text);
  try { return JSON.stringify(redactSecrets(JSON.parse(text), depth + 1)); }
  catch { return redactSecretsInText(text); }
}

export function redactSecrets(input: unknown, depth = 0): unknown {
  if (typeof input === "string") return withoutTypedInJson(input, depth);
  if (input === null || typeof input !== "object") return input;
  if (depth > MAX_DEPTH) return "«redacted: nested too deeply»";

  if (Array.isArray(input)) {
    return input.map((item) => {
      if (
        item !== null &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        typeof (item as { name?: unknown }).name === "string" &&
        typeof (item as { value?: unknown }).value === "string"
      ) {
        const entry = item as { name: string; value: string };
        // A non-secret name does not clear the value: it still gets the content pass.
        return isSecretName(entry.name)
          ? { ...entry, value: mask(entry.value) }
          : { ...entry, value: redactSecretsInText(entry.value) };
      }
      return redactSecrets(item, depth + 1);
    });
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(withoutTyped(input as Fields))) {
    if (typeof value === "string" && isSecretName(key)) {
      out[key] = mask(value);
      continue;
    }
    out[key] = redactSecrets(value, depth + 1);
  }
  return out;
}
