// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { CardSealKey, SealedCardSecret, SealPurpose } from "../../../../packages/shared/saved-secrets";
import { emailSealTarget, type EmailStatus } from "../../../../packages/shared/email";
import { setLocale } from "@/lib/i18n";
import { EmailCard } from "./EmailCard";
import { useMailboxes } from "./connect-apps/use-mailboxes";

const PASSWORD = "fake mailbox password ";
interface Sealer { publicKey(): CardSealKey; openValues(sealed: SealedCardSecret, purpose: SealPurpose, target: readonly string[], fields: readonly string[]): Promise<Record<string, string>> }
const SERVER_SEALER: string = "../../../server/card-seal.ts";
const { createCardSealer } = await import(/* @vite-ignore */ SERVER_SEALER) as { createCardSealer(): Sealer };
const sealer = createCardSealer();
let sent: Array<Record<string, unknown>>, status: EmailStatus, host: HTMLElement, root: Root;

function Page() {
  return createElement(EmailCard, { mailboxes: useMailboxes(), say: () => {} });
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.mobileApp = "ios";
  setLocale("en");
  sent = [];
  status = { state: "signed-out", accounts: [] };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path.endsWith("/api/seal-key")) return Response.json({ sealKey: sealer.publicKey() });
    if (!path.endsWith("/api/email/accounts")) return Response.json(status);
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    sent.push(body);
    if (!body.imapHost) return Response.json({ ok: false, needsServer: true, error: "We couldn't find your mail server." });
    const account = { address: String(body.address), imapHost: String(body.imapHost), smtpHost: "smtp.shop.example", connectedAt: "2026-11-02T10:00:00Z" };
    status = { state: "connected", accounts: [account] };
    return Response.json({ ok: true, account, inbox: { messages: 3 }, sending: { ok: true } });
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => { root.render(createElement(Page)); });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete document.documentElement.dataset.mobileApp;
  vi.unstubAllGlobals();
});

const field = (label: string) => [...host.querySelectorAll("label")].find((one) => one.textContent === label)?.control as HTMLInputElement | undefined;
const type = (label: string, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(label), value);
  field(label)!.dispatchEvent(new Event("input", { bubbles: true }));
});
const connect = () => act(async () => { [...host.querySelectorAll("button")].find((button) => button.textContent === "Connect")!.click(); });

it("connects a mailbox in the phone app: asks for the server only when it can't be found, and sends the password sealed", async () => {
  await type("Email address", "me@shop.example");
  await type("Mailbox password", PASSWORD);
  expect(field("Incoming mail server (IMAP)")).toBeUndefined();
  await connect();
  await expect.poll(() => host.querySelector("[role=alert]")?.textContent).toBe("We couldn't find your mail server.");
  await type("Incoming mail server (IMAP)", "imap.shop.example");
  await connect();
  await expect.poll(() => host.textContent).toContain("Reads and sends");
  expect(host.textContent).toContain("me@shop.example");
  expect(JSON.stringify(sent)).not.toContain(PASSWORD);
  const { sealed, ...mailbox } = sent.at(-1)!;
  expect(mailbox).toEqual({ address: "me@shop.example", imapHost: "imap.shop.example" });
  expect(await sealer.openValues(sealed as SealedCardSecret, "email.connect", emailSealTarget(mailbox as never), ["password"])).toEqual({ password: PASSWORD });
});
