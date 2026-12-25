// The Google sign-in URLs Antigravity CLI 1.5+ prints, and the code or redirect a person pastes back.

export const ANTIGRAVITY_CODE_REDIRECT_URI = "https://antigravity.google/oauth-callback";

export interface AntigravityAuthorizationUrl {
  authorizationUrl: string;
  redirectUri: string;
  state: string;
}

export function parseAntigravityAuthorizationUrl(
  authorizationUrl: string,
  kind: "loopback" | "code" = "loopback",
): AntigravityAuthorizationUrl {
  if (authorizationUrl.length > 16_384 || /\s/u.test(authorizationUrl)) {
    throw new Error("Antigravity returned an invalid Google sign-in URL.");
  }
  const url = new URL(authorizationUrl);
  const state = url.searchParams.get("state");
  const redirectUri = url.searchParams.get("redirect_uri");
  const validPath = kind === "loopback"
    ? url.pathname === "/o/oauth2/v2/auth"
    : url.pathname === "/o/oauth2/auth" || url.pathname === "/o/oauth2/v2/auth";
  const validRedirect = kind === "loopback"
    ? Boolean(redirectUri && /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/$/u.test(redirectUri))
    : redirectUri === ANTIGRAVITY_CODE_REDIRECT_URI;
  if (
    url.origin !== "https://accounts.google.com" ||
    !validPath ||
    url.username || url.password || url.hash ||
    url.searchParams.getAll("state").length !== 1 ||
    url.searchParams.getAll("redirect_uri").length !== 1 ||
    url.searchParams.getAll("response_type").length !== 1 ||
    url.searchParams.get("response_type") !== "code" ||
    !state || state.length > 512 || /\s/u.test(state) ||
    !redirectUri || !validRedirect
  ) {
    throw new Error("Antigravity returned an invalid Google sign-in URL.");
  }
  if (kind === "loopback") {
    const redirect = new URL(redirectUri);
    if (Number(redirect.port) < 1024 || Number(redirect.port) > 65535) {
      throw new Error("Antigravity returned an invalid Google sign-in URL.");
    }
  }
  return { authorizationUrl, redirectUri, state };
}

const LOGIN_CODE = /^[\w./~-]{1,2048}$/u;

export type AntigravityLoginPaste = { line: string } | { refused: "invalid" | "stale" };

export function readAntigravityLoginResponse(
  pending: Pick<AntigravityAuthorizationUrl, "redirectUri" | "state">,
  response: string,
  earlierStates: readonly string[] = [],
): AntigravityLoginPaste {
  if (response.length > 16_384) return { refused: "invalid" };
  const unwrap = (text: string) => text.replace(/[\s​-‍⁠﻿]+/gu, "").replace(/^[`'"<([“‘]+|[`'">)\]”’]+$/gu, "");
  const joined = readOne(pending, unwrap(response), earlierStates);
  if ("line" in joined || joined.refused === "stale") return joined;
  const labelled = /^[\p{L}\p{N} ]{1,40}:\s+(\S+)\s*$/u.exec(response.trim());
  return labelled ? readOne(pending, unwrap(labelled[1]!), earlierStates) : joined;
}

function readOne(
  pending: Pick<AntigravityAuthorizationUrl, "redirectUri" | "state">,
  value: string,
  earlierStates: readonly string[],
): AntigravityLoginPaste {
  if (!value) return { refused: "invalid" };
  if (LOGIN_CODE.test(value)) return { line: value };
  const redirect = new URL(pending.redirectUri);
  const address = /^[a-z][a-z\d+.-]*:\/\//iu.test(value) ? value
    : value.startsWith(`${redirect.host}${redirect.pathname}`) ? `${redirect.protocol}//${value}`
      : /^[?&]?code=/u.test(value) ? `${pending.redirectUri}?${value.replace(/^[?&]/u, "")}`
        : null;
  if (!address) {
    // the bare code copied out of the page's address, still %-encoded (4%2F0A...)
    if (!value.includes("%")) return { refused: "invalid" };
    try {
      const decoded = decodeURIComponent(value);
      return LOGIN_CODE.test(decoded) ? { line: decoded } : { refused: "invalid" };
    } catch {
      return { refused: "invalid" };
    }
  }
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return { refused: "invalid" };
  }
  const codes = url.searchParams.getAll("code");
  const states = url.searchParams.getAll("state");
  if (
    `${url.origin}${url.pathname}` !== pending.redirectUri ||
    url.username !== "" ||
    url.password !== "" ||
    codes.length !== 1 || !codes[0] || !LOGIN_CODE.test(codes[0]) ||
    states.length > 1
  ) {
    return { refused: "invalid" };
  }
  if (states.length === 0) return { line: codes[0] };
  if (states[0] === pending.state) return { line: url.href === address ? address : url.href };
  return { refused: earlierStates.includes(states[0]!) ? "stale" : "invalid" };
}
