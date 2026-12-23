import { createHash } from "node:crypto";

import type { AppField } from "../../../packages/shared/connected-apps.ts";
import type { AppSignInSpec } from "../app-actions/contract.ts";
import { REDIRECT_URL } from "./activepieces.ts";
import { AppConnectError } from "./connect-error.ts";

const PLACEHOLDER = /\{(\w+)\}/gu;

type Fill = (template: string) => string;

function filler(values: Record<string, unknown>, fields: readonly AppField[]): Fill {
  return (template) => template.replace(PLACEHOLDER, (_, name: string) => {
    const value = String(values[name] ?? "").trim();
    const field = fields.find((one) => one.name === name);
    if (!value && field?.required !== false) throw new AppConnectError(`Fill in "${field?.label ?? name}" first.`);
    return value;
  });
}

function staysOnTemplateHost(url: URL, template: string, fill: Fill): boolean {
  const host = /^https:\/\/([^/?#]*)/u.exec(template)?.[1];
  return host === undefined || url.host === fill(host).toLowerCase();
}

function filledAddress(template: string, fill: Fill): URL {
  const url = URL.parse(fill(template));
  if (url?.protocol !== "https:" || url.username || url.password || !staysOnTemplateHost(url, template, fill)) {
    throw new AppConnectError("That doesn't make a valid address for this app. Check what you filled in.");
  }
  return url;
}

export function signInAddress(input: {
  spec: AppSignInSpec; clientId: string; values: Record<string, unknown>; fields: readonly AppField[]; state: string; verifier: string;
}): { url: string; tokenUrl: string } {
  const { spec } = input;
  const fill = filler(input.values, input.fields);
  const url = filledAddress(spec.authorizeUrl, fill);
  const parameters = {
    response_type: "code",
    scope: fill(spec.scopes.join(" ")).trim(),
    ...spec.parameters,
    client_id: input.clientId,
    redirect_uri: REDIRECT_URL,
    state: input.state,
    ...(spec.pkce ? { code_challenge: createHash("sha256").update(input.verifier).digest("base64url"), code_challenge_method: "S256" } : {}),
  };
  for (const [name, value] of Object.entries(parameters)) if (value) url.searchParams.set(name, value);
  filledAddress(spec.tokenUrl, fill);
  return { url: url.href, tokenUrl: fill(spec.tokenUrl) };
}

/** The code as it came back: `code` as the redirect page posted it, still URL-encoded, or the whole `address` of that page. */
export function returnedCode(body: unknown): { code: string; state?: string } {
  const { code, address } = (body ?? {}) as { code?: unknown; address?: unknown };
  if (typeof code === "string" && code) {
    try {
      return { code: decodeURIComponent(code) };
    } catch {
      throw new AppConnectError("That sign-in code can't be read. Start again.");
    }
  }
  const url = typeof address === "string" ? URL.parse(address.trim()) : null;
  if (!url || `${url.origin}${url.pathname}` !== REDIRECT_URL) {
    throw new AppConnectError(`That isn't the address of the finished sign-in window. It starts with ${REDIRECT_URL}.`);
  }
  const found = url.searchParams.get("code");
  if (!found) throw new AppConnectError("That address has no sign-in in it. Copy the whole address.");
  const state = url.searchParams.get("state");
  return { code: found, ...(state ? { state } : {}) };
}
