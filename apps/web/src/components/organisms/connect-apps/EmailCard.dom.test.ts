// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { CardSealKey, SealedCardSecret, SealPurpose } from "../../../../../../packages/shared/saved-secrets";
import { emailSealTarget, type EmailStatus } from "../../../../../../packages/shared/email";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Message, type useStore } from "@/state/store";
import { EmailCard } from "./EmailCard";
import { SecretRequestCard } from "@/components/organisms/message-cards/SecretRequestCard";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { useMailboxes } from "@/state/server-data/mailboxes";

const PASSWORD = "fake mailbox password ";
interface Sealer { publicKey(): CardSealKey; open(sealed: SealedCardSecret, card: { botId: string; threadId: string; messageId: string; requestKey: string; remember: boolean }): Promise<string>; openValues(sealed: SealedCardSecret, purpose: SealPurpose, target: readonly string[], fields: readonly string[]): Promise<Record<string, string>> }
const SERVER_SEALER: string = "../../../../../server/card-seal.ts";
const { createCardSealer } = await import(/* @vite-ignore */ SERVER_SEALER) as { createCardSealer(): Sealer };
const sealer = createCardSealer();
let sent: Array<Record<string, unknown>>, status: EmailStatus, host: HTMLElement, root: Root;

function Page() {
  return createElement(EmailCard, { mailboxes: useMailboxes(), say: () => {} });
}

beforeEach(async () => {
  forgetAnswers();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.mobileApp = "ios";
  setLocale("en");
  sent = [];
  status = { state: "signed-out", accounts: [] };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path.endsWith("/api/seal-key")) return Response.json({ sealKey: sealer.publicKey() });
    const inChat = path.endsWith("/secret-cards/card-1/save");
    if (!inChat && !path.endsWith("/api/email/accounts")) return Response.json(status);
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    if (body.prepare) return Response.json({ sealKey: sealer.publicKey() });
    sent.push(body);
    if (inChat) return body.imapHost ? Response.json({ provided: true }) : Response.json({ needsServer: true, error: "We couldn't find your mail server." }, { status: 400 });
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
const fill = (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const type = (label: string, value: string) => fill(field(label)!, value);
const press = (name: string) => act(async () => { [...host.querySelectorAll("button")].find((button) => button.textContent === name)!.click(); });

it("connects a mailbox in the phone app: asks for the server only when it can't be found, and sends the password sealed", async () => {
  await type("Email address", "me@shop.example");
  await type("Mailbox password", PASSWORD);
  expect(field("Incoming mail server (IMAP)")).toBeUndefined();
  await press("Connect");
  await expect.poll(() => host.querySelector("[role=alert]")?.textContent).toBe("We couldn't find your mail server.");
  await type("Incoming mail server (IMAP)", "imap.shop.example");
  await press("Connect");
  await expect.poll(() => host.textContent).toContain("Reads and sends");
  expect(host.textContent).toContain("me@shop.example");
  expect(JSON.stringify(sent)).not.toContain(PASSWORD);
  const { sealed, ...mailbox } = sent.at(-1)!;
  expect(mailbox).toEqual({ address: "me@shop.example", imapHost: "imap.shop.example" });
  expect(await sealer.openValues(sealed as SealedCardSecret, "email.connect", emailSealTarget(mailbox as never), ["password"])).toEqual({ password: PASSWORD });
});

it("the chat card asks for the server when it can't be found, and sends it with the password sealed for that card", async () => {
  const message: Message = { id: "card-1", role: "bot", kind: "secret", at: 1, text: "", secret: { target: "customSecret", delivery: "email", label: "Your mailbox", description: "", placeholder: "Mailbox password", helpUrl: "", requestKey: "request-1", address: "me@shop.example" } };
  const store = { state: initialState, dispatch: () => {} } as unknown as ReturnType<typeof useStore>;
  await act(async () => { root.render(createElement(BotEditorStore, { value: store, children: createElement(SecretRequestCard, { botId: "bot-1", threadId: "thread-1", message }) })); });
  await fill(host.querySelector<HTMLInputElement>("input[type=password]")!, PASSWORD);
  expect(field("Incoming mail server (IMAP)")).toBeUndefined();
  await press("Submit");
  await expect.poll(() => host.querySelector("[role=alert]")?.textContent).toBe("We couldn't find your mail server.");
  await type("Incoming mail server (IMAP)", "imap.shop.example");
  await press("Submit");
  await expect.poll(() => sent.length).toBe(2);
  const { sealed, ...rest } = sent[1]!;
  expect(rest).toEqual({ threadId: "thread-1", address: "me@shop.example", imapHost: "imap.shop.example" });
  expect(await sealer.open(sealed as SealedCardSecret, { botId: "bot-1", threadId: "thread-1", messageId: "card-1", requestKey: "request-1", remember: false })).toBe(PASSWORD);
});
