import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { savedFilesDir } from "../conversation-folders.ts";
import { EmailError, openGuard } from "./client.ts";
import { createEmailHost, emailAccess, emailAllowedFor, type EmailBot, type EmailHostDeps } from "./host.ts";
import { createEmailService } from "./service.ts";
import type { CardEmail } from "./cards.ts";
import type { EmailToolResult } from "./tools.ts";
import { EMAIL_READ_TOOL_NAMES, EMAIL_TOOL_NAMES } from "../../../packages/shared/email.ts";

const PASSWORD = "fake-mailbox-password-1";
const dirs: string[] = [];
// The decision log is appended to after a call answers, so a folder may still be written as it goes.
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });

async function fixture(run: EmailHostDeps["run"] = {}, bot: EmailBot | null = { id: "b1", name: "Ada", color: "blue" }, connected = true, reviewSend: EmailHostDeps["reviewSend"] = async () => ({ ok: true, asked: true })) {
  const dataDir = mkdtempSync(join(tmpdir(), "tako-mail-host-")); dirs.push(dataDir);
  const service = createEmailService({ dataDir, guard: openGuard, discover: { fetchText: async () => null, mx: async () => [], srv: async () => [] }, test: { mailbox: (async () => ({ messages: 1 })) as never, sending: (async () => {}) as never } });
  if (connected) await service.connect({ address: "me@shop.example", password: PASSWORD });
  const marked: string[] = [];
  const rows: Array<Record<string, unknown>> = [];
  const host = createEmailHost({ service, dataDir, bot: () => bot, appendMessage: (_thread, message) => rows.push(message), markOutside: (threadId) => marked.push(threadId), reviewSend, run });
  const call = (name: string, args: Record<string, unknown> = {}) => host.handle({ method: "tools/call", params: { name, arguments: args } }, { botId: "b1", threadId: "t1" }, () => {}) as Promise<EmailToolResult>;
  return { host, service, marked, rows, call, dataDir };
}

const ALL_READS = {
  listMailboxes: async () => [{ path: "INBOX" }],
  listMessages: async () => ({ total: 1, messages: [] }),
  searchMessages: async () => ({ found: 0, messages: [] }),
  readMessage: async () => ({ uid: 9, from: "x", to: [], subject: "s", date: null, unread: true, flagged: false, cc: [], replyTo: [], text: "hello", truncated: false, attachments: [] }),
};

describe("a turn's Email tools", () => {
  it("saved attachments go with their conversation, and with their bot", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "tako-mail-host-")); dirs.push(dataDir);
    const service = createEmailService({ dataDir, guard: openGuard });
    let change: (event: { type: string; threadId?: string; botId?: string }) => void = () => {};
    createEmailHost({ service, dataDir, bot: () => null, appendMessage: () => {}, markOutside: () => {}, reviewSend: async () => ({ ok: true, asked: true }), onChange: (listener) => { change = listener; } });
    const file = (bot: string, thread: string) => { const folder = savedFilesDir(dataDir, bot, thread); mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, "a.pdf"), "x"); return join(folder, "a.pdf"); };
    const [one, two, three] = [file("b1", "t1"), file("b1", "t2"), file("b2", "t3")];
    change({ type: "thread.deleted", threadId: "t1" });
    expect([existsSync(one), existsSync(two), existsSync(three)]).toEqual([false, true, true]);
    change({ type: "bot.deleted", botId: "b2" });
    expect([existsSync(one), existsSync(two), existsSync(three)]).toEqual([false, true, false]);
    change({ type: "thread.deleted", threadId: "../../secrets" });
    expect(existsSync(two)).toBe(true);
  });

  it("a thread with limits of its own gets no mailbox the bot may use elsewhere", async () => {
    const { service, dataDir } = await fixture();
    const host = createEmailHost({ service, dataDir, run: ALL_READS, appendMessage: () => {}, markOutside: () => {}, reviewSend: async () => ({ ok: true, asked: true }),
      bot: (_id, threadId) => ({ id: "b1", name: "Ada", color: "blue", ...(threadId === "limited" ? { connectorScopes: { apps: { slack: "read" as const } } } : {}) }) });
    const ask = (threadId: string, request: Record<string, unknown>) => host.handle(request, { botId: "b1", threadId }, () => {});
    const read = { method: "tools/call", params: { name: "EMAIL_LIST_MESSAGES", arguments: {} } };
    expect(await ask("limited", { method: "tools/list" })).toMatchObject({ tools: [] });
    expect(await ask("limited", read)).toMatchObject({ isError: true });
    expect((await ask("t1", read) as EmailToolResult).isError).toBeUndefined();
  });

  it("every read marks the conversation as outside work, before the mail comes back", async () => {
    for (const name of EMAIL_READ_TOOL_NAMES) {
      let markedFirst = false;
      const { marked, call } = await fixture({ ...ALL_READS, ...(name === "EMAIL_READ_MESSAGE" ? { readMessage: (async () => { markedFirst = marked.length === 1; return ALL_READS.readMessage(); }) as never } : {}) });
      const answer = await call(name, name === "EMAIL_READ_MESSAGE" ? { uid: 9 } : {});
      expect(answer.isError, name).toBeUndefined();
      expect(marked, name).toEqual(["t1"]);
      if (name === "EMAIL_READ_MESSAGE") expect(markedFirst).toBe(true);
    }
  });

  it("a read that fails halfway still leaves the conversation marked", async () => {
    const { marked, call } = await fixture({ listMessages: (async () => { throw new EmailError("network", "gone"); }) as never });
    expect((await call("EMAIL_LIST_MESSAGES")).isError).toBe(true);
    expect(marked).toEqual(["t1"]);
  });

  it("sending marks nothing, reports only how many it went to, and shows one row", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const { marked, rows, call } = await fixture({ sendMessage: (async (_a: unknown, _g: unknown, input: Record<string, unknown>) => { sent.push(input); return { messageId: "<1@x>", accepted: ["a@b.example"], rejected: [], filed: true }; }) as never });
    const answer = await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi", text: "Body" });
    expect(answer.isError).toBeUndefined();
    expect(sent).toEqual([{ to: ["a@b.example"], subject: "Hi", text: "Body" }]);
    expect(marked).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain("a@b.example");
    expect(JSON.stringify(rows)).not.toContain("Body");
  });

  it("an email that went out without asking leaves an answered record of itself in the chat", async () => {
    const { rows, call } = await fixture({ sendMessage: (async () => ({ messageId: "<1@x>", accepted: ["a@b.example"], rejected: [], filed: true })) as never }, undefined, true, async () => ({ ok: true, asked: false }));
    expect((await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi", text: "Body" })).isError).toBeUndefined();
    expect(rows.map((row) => row.card).filter(Boolean)).toEqual([expect.objectContaining({ actionKind: "message", appAction: expect.objectContaining({ action: "Send email", target: "a@b.example" }),
      subtitle: expect.stringContaining("Body"), options: [], answered: "allow", autoApplied: true, sendResult: { state: "sent" } })]);
  });

  it("moving, archiving and marking run without a card, say what changed, and mark nothing as outside work", async () => {
    const asked: unknown[] = [];
    const seen: unknown[] = [];
    const note = <T>(result: T) => (async (_account: unknown, _guard: unknown, input: unknown) => { seen.push(input); return result; }) as never;
    const { marked, call } = await fixture({ moveMessages: note({ uids: [3], notFound: [4] }), archiveMessages: note({ uids: [3], archive: "Archiv" }), markMessages: note({ uids: [3] }) }, undefined, true, async (input) => { asked.push(input); return { ok: true, asked: true }; });
    const answer = async (name: string, args: Record<string, unknown>) => JSON.parse((await call(name, args)).content[0]!.text);
    expect(await answer("EMAIL_MOVE_MESSAGES", { uids: [3, 4], to_mailbox: "Rechnungen" })).toEqual({ account: "me@shop.example", from: "INBOX", to: "Rechnungen", uids: [3], notFound: [4] });
    expect(await answer("EMAIL_ARCHIVE_MESSAGES", { mailbox: "Rechnungen", uids: [3] })).toEqual({ account: "me@shop.example", from: "Rechnungen", archive: "Archiv", uids: [3] });
    expect(await answer("EMAIL_MARK_MESSAGES", { uids: [3], read: false, flagged: true })).toEqual({ account: "me@shop.example", mailbox: "INBOX", read: false, flagged: true, uids: [3] });
    expect(seen).toEqual([{ mailbox: "INBOX", uids: [3, 4], to: "Rechnungen" }, { mailbox: "Rechnungen", uids: [3] }, { mailbox: "INBOX", uids: [3], read: false, flagged: true }]);
    expect(asked).toEqual([]);
    expect(marked).toEqual([]);
  });

  it("a call whose arguments are no object hears nothing of an earlier call's mistakes", async () => {
    const { call } = await fixture();
    const wrong = (await call("EMAIL_SEND_MESSAGE", { made_up_field: 1 })).content[0]!.text;
    expect(wrong).toContain("do not match the advertised input schema");
    const noObject = (await call("EMAIL_SEND_MESSAGE", [] as never)).content[0]!.text;
    expect(noObject).toBe("Tool arguments must be a JSON object with the fields of the advertised input schema.");
  });

  it("marking without saying how changes nothing and says what to give", async () => {
    let changed = 0;
    const { call } = await fixture({ markMessages: (async () => { changed++; }) as never });
    expect(await call("EMAIL_MARK_MESSAGES", { uids: [3] })).toEqual({ isError: true, content: [{ type: "text", text: "Say how to mark them, in read or flagged." }] });
    expect(changed).toBe(0);
  });

  it("a send that waits for the person has not gone out, and that is no error for the bot", async () => {
    let sent = 0;
    const asked: unknown[] = [];
    const { call, rows } = await fixture({ ...ALL_READS, readMessage: (async () => ({ ...await ALL_READS.readMessage(), messageId: "<9@x>", from: "ana@example.com", subject: "Lunch" })) as never, sendMessage: (async () => { sent++; }) as never }, undefined, true, async ({ mail }) => {
      asked.push(mail);
      return { ok: false, waits: true, text: "It waits for the person." };
    });
    expect(await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Re: Lunch", text: "Yes", reply_to_uid: 9 })).toEqual({ content: [{ type: "text", text: "It waits for the person." }] });
    expect(asked).toEqual([{ files: [], ownMailbox: "me@shop.example", inReplyToId: "<9@x>", reviewOverrides: { app: "me@shop.example", from: "me@shop.example", inReplyTo: "Lunch · ana@example.com" } }]);
    expect(sent).toBe(0);
    expect(rows).toEqual([]);
  });

  it("a reply that goes only to the answered message's sender names just the subject it answers", async () => {
    const asked: Array<{ reviewOverrides?: { inReplyTo?: string } }> = [];
    const { call } = await fixture({ ...ALL_READS, readMessage: (async () => ({ ...await ALL_READS.readMessage(), messageId: "<9@x>", from: "ana@example.com", subject: "Lunch" })) as never, sendMessage: (async () => {}) as never }, undefined, true, async ({ mail }) => {
      asked.push(mail);
      return { ok: false, waits: true, text: "It waits for the person." };
    });
    await call("EMAIL_SEND_MESSAGE", { to: ["Ana <ANA@example.com>"], subject: "Re: Lunch", text: "Yes", reply_to_uid: 9 });
    await call("EMAIL_SEND_MESSAGE", { to: ["ana@example.com"], cc: ["bo@example.com"], subject: "Re: Lunch", text: "Yes", reply_to_uid: 9 });
    expect(asked.map(({ reviewOverrides }) => reviewOverrides?.inReplyTo)).toEqual(["Lunch", "Lunch · ana@example.com"]);
  });

  it("a send with only a Bcc goes out, one to nobody does not", async () => {
    const sent: unknown[] = [];
    const { call } = await fixture({ sendMessage: (async (_a: unknown, _g: unknown, input: unknown) => { sent.push(input); return { messageId: "<1@x>", accepted: [], rejected: [], filed: true }; }) as never });
    expect((await call("EMAIL_SEND_MESSAGE", { bcc: ["a@b.example"], subject: "Hi", text: "Body" })).isError).toBeUndefined();
    expect(sent).toEqual([{ to: [], bcc: ["a@b.example"], subject: "Hi", text: "Body" }]);
    expect((await call("EMAIL_SEND_MESSAGE", { subject: "Hi", text: "Body" })).content[0]!.text).toContain("Say who it goes to");
    expect(sent).toHaveLength(1);
  });

  it("a send the person did not approve never reaches the mail server", async () => {
    let sent = 0;
    const { call, rows } = await fixture({ sendMessage: (async () => { sent++; return { messageId: "<1@x>", accepted: [], rejected: [], filed: false }; }) as never }, undefined, true, async () => ({ ok: false, text: "Tako did not send this: the user declined." }));
    const answer = await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi", text: "Body" });
    expect(answer).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/user declined/) }] });
    expect(sent).toBe(0);
    expect(rows).toEqual([]);
  });

  const approved = (more: Partial<CardEmail> = {}): CardEmail => ({
    requestId: "r1", botId: "b1", threadId: "t1", messageId: "m1", files: [], revision: 1, edited: false, state: "sending", ownMailbox: "me@shop.example", inReplyToId: "<9@x>",
    call: { slug: "EMAIL_SEND_MESSAGE", arguments: { to: ["a@b.example"], subject: "Hi", text: "Body" } }, review: { app: "me@shop.example", from: "me@shop.example", to: ["a@b.example"], subject: "Hi", body: "Body" }, ...more,
  });
  const FILES = [{ name: "plan.pdf", bytes: new Uint8Array([1, 2]) }];

  it("an approved email goes out as its card held it, and its card learns what the mail server said", async () => {
    const outcome = async (sendMessage: () => Promise<unknown>) => (await fixture({ sendMessage: sendMessage as never })).host.sendApproved(approved(), FILES);
    const sent: unknown[] = [];
    const { host } = await fixture({ sendMessage: (async (account: { address: string }, _g: unknown, input: unknown) => { sent.push(account.address, input); return { messageId: "<1@x>", accepted: ["a@b.example"], rejected: ["c@d.example"], filed: true }; }) as never });
    expect(await host.sendApproved(approved(), FILES)).toEqual({ outcome: "sent", messageId: "<1@x>", refused: ["c@d.example"] });
    expect(sent).toEqual(["me@shop.example", { to: ["a@b.example"], subject: "Hi", text: "Body", inReplyTo: "<9@x>", attachments: FILES }]);
    expect(await host.sendApproved(approved({ review: null }), []), "one the card couldn't show field by field").toMatchObject({ outcome: "sent" });
    expect(await outcome(async () => { throw new EmailError("refused", "Mailbox full."); })).toEqual({ outcome: "failed", reason: "Mailbox full." });
    expect(await outcome(async () => { throw new EmailError("maybe-sent", "It may have gone out."); })).toMatchObject({ outcome: "unknown" });
  });

  it("an approved email sends nothing once its bot, its access or its mailbox is gone", async () => {
    let sent = 0;
    const run = { sendMessage: (async () => { sent++; }) as never };
    const gone = await fixture(run, null);
    const reader = await fixture(run, { id: "b1", name: "Ada", connectorScopes: { apps: { email: "read" } } });
    const other = await fixture(run);
    expect(await gone.host.sendApproved(approved(), [])).toMatchObject({ outcome: "failed" });
    expect(await reader.host.sendApproved(approved(), [])).toMatchObject({ outcome: "failed" });
    expect(await other.host.sendApproved(approved({ ownMailbox: "old@shop.example" }), [])).toEqual({ outcome: "failed", reason: "The mailbox old@shop.example is not connected any more." });
    expect(sent).toBe(0);
  });

  it("a file that can't be attached is refused before the person is asked", async () => {
    let asked = 0;
    const { call } = await fixture({}, undefined, true, async () => { asked++; return { ok: true, asked: true }; });
    expect((await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi", text: "Body", attachments: ["/etc/hostname"] })).isError).toBe(true);
    expect(asked).toBe(0);
  });

  it("a header can't be smuggled into a send", async () => {
    let sent = 0;
    const { call } = await fixture({ sendMessage: (async () => { sent++; return { messageId: "<1@x>", accepted: [], rejected: [], filed: false }; }) as never });
    expect((await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example"], subject: "Hi\r\nBcc: evil@x.example", text: "Body" })).isError).toBe(true);
    expect((await call("EMAIL_SEND_MESSAGE", { to: ["a@b.example\r\nBcc: evil@x.example"], subject: "Hi", text: "Body" })).isError).toBe(true);
    expect(sent, "nothing went").toBe(0);
  });

  it("no answer ever holds the password, even when a call fails", async () => {
    const { call, service } = await fixture({ listMessages: (async () => { throw new EmailError("password", `refused ${PASSWORD}`); }) as never });
    const answer = await call("EMAIL_LIST_MESSAGES");
    expect(JSON.stringify(answer)).not.toContain(PASSWORD);
    expect(answer.content[0]!.text).toContain("request_credential");
    expect(service.status().accounts[0]?.problem, "the Apps card says it needs them").toContain("stopped accepting");
  });

  it("a mailbox that only receives stops asking for its password once a read works again", async () => {
    let refused = true;
    const { call, service } = await fixture({ listMessages: (async () => { if (refused) throw new EmailError("password", "no"); return { total: 0, messages: [] }; }) as never });
    const { smtp: _smtp, ...receiving } = service.store.get("me@shop.example")!;
    service.store.put({ ...receiving, problem: "Reading works. Sending doesn't yet: No outgoing mail server was found." });
    await call("EMAIL_LIST_MESSAGES");
    expect(service.status().accounts[0]?.problem).toContain("stopped accepting");
    refused = false;
    await call("EMAIL_LIST_MESSAGES");
    expect(service.status().accounts[0]?.problem).toBe("Reading works. Sending doesn't yet.");
  });

  it("an unconnected turn is told how to ask, and asks for a mailbox by name when there are several", async () => {
    const empty = await fixture({}, undefined, false);
    expect((await empty.call("EMAIL_LIST_MESSAGES")).content[0]!.text).toContain("request_credential");
    expect(empty.marked, "nothing read, nothing marked").toEqual([]);
    const two = await fixture(ALL_READS);
    await two.service.connect({ address: "two@shop.example", password: PASSWORD });
    expect((await two.call("EMAIL_LIST_MESSAGES")).content[0]!.text).toContain("Say which mailbox");
    expect((await two.call("EMAIL_LIST_MESSAGES", { account: "two@shop.example" })).isError).toBeUndefined();
    expect((await two.call("EMAIL_LIST_MESSAGES", { account: "other@shop.example" })).content[0]!.text).toContain("No mailbox other@shop.example");
  });

  it("a bot allowed to use Email reads a mailbox the person connected on another device", async () => {
    const { service, call } = await fixture(ALL_READS);
    const saved = service.store.exportAll();
    service.store.importAll({ ...saved, accounts: [...saved.accounts, { ...saved.accounts[0]!, address: "studio@shop.example", connectedOn: { id: "laptop", name: "Laptop" } }] });
    expect(JSON.parse((await call("EMAIL_LIST_MESSAGES", { account: "studio@shop.example" })).content[0]!.text)).toMatchObject({ account: "studio@shop.example", total: 1 });
  });

  it("re-reads the bot on every call: a bot gone or narrowed is refused, before any mail is read", async () => {
    const gone = await fixture(ALL_READS, null);
    expect((await gone.call("EMAIL_LIST_MESSAGES")).content[0]!.text).toBe("This bot no longer exists.");
    expect(gone.marked).toEqual([]);
  });

  it("a read-only bot reads and can't change or send mail; a bot with connected apps off gets neither", async () => {
    const reader = { id: "b", name: "Ada", connectorScopes: { apps: { email: "read" as const } } };
    expect(EMAIL_TOOL_NAMES.filter((name) => emailAccess(reader, name).ok)).toEqual(EMAIL_READ_TOOL_NAMES);
    expect(emailAllowedFor({ composio: false })).toBe(false);
    expect(emailAllowedFor({ connectorScopes: { apps: { gmail: "write" as const } } })).toBe(false);
    expect(emailAllowedFor({ connectorTools: { gmail: { tools: "*" } } })).toBe(false);
    expect(emailAllowedFor({})).toBe(true);
    const list = await (await fixture({}, reader)).host.handle({ method: "tools/list" }, { botId: "b", threadId: "t" }, () => {}) as { tools: Array<{ name: string }> };
    expect(list.tools.map((tool) => tool.name)).toEqual(EMAIL_READ_TOOL_NAMES);
  });

  it("each tool says whether it only reads, which is what an engine's normal approval goes by", async () => {
    const { host } = await fixture();
    const { tools } = await host.handle({ method: "tools/list" }, { botId: "b1", threadId: "t1" }, () => {}) as unknown as { tools: Array<{ name: string; annotations: { readOnlyHint: boolean } }> };
    expect(tools.filter((tool) => tool.annotations.readOnlyHint).map((tool) => tool.name)).toEqual(EMAIL_READ_TOOL_NAMES);
    expect(tools.filter((tool) => !tool.annotations.readOnlyHint).map((tool) => tool.name)).toEqual(["EMAIL_MOVE_MESSAGES", "EMAIL_ARCHIVE_MESSAGES", "EMAIL_MARK_MESSAGES", "EMAIL_SEND_MESSAGE"]);
  });

  it("a turn no longer active is refused before anything runs", async () => {
    const { host, marked } = await fixture(ALL_READS);
    await expect(host.handle({ method: "tools/call", params: { name: "EMAIL_LIST_MESSAGES", arguments: {} } }, { botId: "b1", threadId: "t1" }, () => { throw new Error("ended"); })).rejects.toThrow("ended");
    expect(marked).toEqual([]);
  });

  it("mounts only while a mailbox is connected, with no prompt otherwise", async () => {
    const empty = await fixture({}, undefined, false);
    expect(empty.host.integration({ id: "b", name: "A" }, () => "t", "http://127.0.0.1:1")).toBeNull();
    expect(empty.host.prompt({ id: "b", name: "A" })).toBe("");
    const { host } = await fixture();
    const mount = host.integration({ id: "b", name: "A" }, () => "cap", "http://127.0.0.1:1")!;
    expect(mount.args.at(-1)).toBe("email");
    expect(mount.env.TAKO_MCP_TOKEN_EMAIL).toBe("cap");
    expect(JSON.stringify(mount)).not.toContain(PASSWORD);
    expect(host.prompt({ id: "b", name: "A" })).toContain("me@shop.example");
    expect(host.prompt({ id: "b", name: "A" })).not.toContain(PASSWORD);
    expect(host.prompt({ id: "b", name: "A", composio: false })).toBe("");
  });
});
