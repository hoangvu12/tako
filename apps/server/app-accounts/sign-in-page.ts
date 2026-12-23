import { randomBytes } from "node:crypto";
import type { ServerResponse } from "node:http";

import { REDIRECT_URL } from "./activepieces.ts";

const escaped = (text: string) => text.replace(/[&<>"']/gu, (sign) => `&#${sign.charCodeAt(0)};`);
const inScript = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c");

const HEADERS = { "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };

const STYLE = `
  :root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif }
  body { max-width: 26rem; margin: 18vh auto; padding: 0 1.25rem }
  h1 { font-size: 1.375rem; line-height: 1.3; margin: 0 0 .5rem; text-wrap: balance }
  p { margin: 0 0 1.25rem }
  button, input { font: inherit; border-radius: .5rem; box-sizing: border-box; min-height: 2.75rem }
  button { padding: 0 1.125rem; border: 0; background: CanvasText; color: Canvas; font-weight: 600; cursor: pointer }
  input { width: 100%; padding: 0 .75rem; border: 1px solid GrayText; background: Canvas; color: CanvasText; margin: .375rem 0 .75rem }
  :focus-visible { outline: 2px solid Highlight; outline-offset: 2px }
  form { border-top: 1px solid color-mix(in srgb, CanvasText 15%, transparent); padding-top: 1.25rem }
  [hidden] { display: none }`;

const script = (app: string, signInUrl: string) => `
  const app = ${inScript(app)};
  const status = document.getElementById("status"), connect = document.getElementById("connect"), paste = document.getElementById("paste");
  let popup = null, sending = false, over = false;
  const say = (text) => { status.textContent = text; };
  async function send(body) {
    if (sending || over) return;
    sending = true;
    popup?.close();
    say("Connecting " + app + "…");
    try {
      const response = await fetch(location.pathname, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const answer = await response.json();
      over = Boolean(answer.status);
      if (over) connect.hidden = paste.hidden = true;
      say(answer.status === "connected" ? app + " is connected. You can close this tab and go back to Tako."
        : over ? app + " isn't connected. " + answer.message + " You can start again in Tako." : answer.error);
    } catch {
      say("Tako didn't answer. Check that it's running and try again.");
    }
    sending = false;
  }
  connect.addEventListener("click", () => {
    popup = window.open(${inScript(signInUrl)}, "tako-sign-in", "width=520,height=720");
    say(popup ? "Waiting for the " + app + " window…" : "Your browser blocked the window. Allow it for this page and try again.");
  });
  addEventListener("message", (event) => {
    if (popup && event.source === popup && event.origin === ${inScript(new URL(REDIRECT_URL).origin)} && typeof event.data?.code === "string") void send({ code: event.data.code });
  });
  addEventListener("focus", () => { if (popup && !sending && !over) setTimeout(() => { paste.hidden = sending || over; }, 1500); });
  paste.addEventListener("submit", (event) => { event.preventDefault(); void send({ address: document.getElementById("address").value }); });`;

export function sendSignInPage(res: ServerResponse, app: string, signInUrl: string): void {
  const nonce = randomBytes(16).toString("base64");
  res.writeHead(200, {
    ...HEADERS, "content-type": "text/html; charset=utf-8",
    "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Connect ${escaped(app)}</title><style nonce="${nonce}">${STYLE}</style>
<main><h1>Connect ${escaped(app)} to Tako</h1>
<p>Sign in to ${escaped(app)} in the window that opens.</p>
<p><button id="connect" type="button">Continue to ${escaped(app)}</button></p>
<p id="status" role="status"></p>
<form id="paste" hidden><label for="address">Did the window finish and nothing happened here? Copy its address and paste it.</label>
<input id="address" name="address" type="url" autocomplete="off" required><button>Finish</button></form></main>
<script nonce="${nonce}">${script(app, signInUrl)}</script></html>`);
}

export function sendPageAnswer(res: ServerResponse, status: number, answer: { status: string; message?: string } | { error: string }): void {
  res.writeHead(status, { ...HEADERS, "content-type": "application/json" });
  res.end(JSON.stringify(answer));
}
