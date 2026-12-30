import { describe, expect, it } from "vite-plus/test";
import type { Bot, Message } from "@/state/store";
import { botPreview, lastPreviewable, sidebarPreviewMessages, waitingLine } from "./sidebar-preview";

let at = 0;
const message = (fields: Partial<Message>): Message => ({ id: `m${++at}`, at, role: "bot", kind: "text", ...fields }) as Message;
const screen = () => message({ kind: "screen", png: "frame", mime: "image/jpeg" });
const bot = { id: "ada", name: "Ada", messages: [], busy: false } as unknown as Bot;

describe("sidebar previews", () => {
  it("never previews a line the chat hides", () => {
    const said = message({ text: "Watching your inbox." });
    expect(botPreview(bot, [message({ role: "user", text: "Watch my inbox" }), said, message({ text: "Earlier: they asked for an inbox watch.", forModel: true })], [])).toBe("Watching your inbox.");
    expect(lastPreviewable([said, message({ text: "Earlier: an inbox watch.", forModel: true })])?.id).toBe(said.id);
  });

  it("keeps partial previews meaningful and overlays streamed updates", () => {
    const person = message({ role: "user", text: "Tidy my inbox" });
    const question = message({ kind: "options", card: { title: "question", subtitle: "Which folder?", options: [], requestId: "q" } } as Partial<Message>);
    const reply = message({ text: "Archived the newsletters." });
    const step = message({ kind: "activity", tool: { name: "Read", ok: true } });
    const partial = { ...bot, transcriptLoaded: false, previewMessages: [person, question, reply, step], messages: [step, screen()] };
    expect(botPreview(partial, sidebarPreviewMessages(partial), [])).toBe("Archived the newsletters.");
    expect(waitingLine(partial, sidebarPreviewMessages(partial), [])).toBe("Which folder?");
    const patched = { ...partial, messages: [{ ...step, tool: { name: "error: Connection lost", ok: false } }] };
    expect(botPreview(patched, sidebarPreviewMessages(patched), [])).toContain("Your bot couldn't finish this reply. Try again.");
    expect(sidebarPreviewMessages({ ...partial, transcriptLoaded: true })).toBe(partial.messages);
  });

  it("shows a bot's reply, not the screen frame its computer turn ended with", () => {
    const visible = [message({ role: "user", text: "Paint a sunset" }), message({ text: "I painted a sunset in JS Paint." }), screen()];
    expect(botPreview(bot, visible, [])).toBe("I painted a sunset in JS Paint.");
    expect(botPreview(bot, [...visible, message({ kind: "digest", text: "[digest]" }), screen()], [])).toBe("I painted a sunset in JS Paint.");
  });

  it("quotes the open question when waiting, not the bot's later closing line, and falls back to the newest line", () => {
    const question = message({ kind: "options", card: { title: "Your bot has a question", subtitle: "Which folder for trip files?", options: [], requestId: "q1", requestType: "question" } } as unknown as Partial<Message>);
    const closing = message({ text: "Setup's done. Want me to plan another trip?" });
    expect(waitingLine(bot, [question, closing], [])).toBe("Which folder for trip files?");
    expect(waitingLine(bot, [closing], [])).toBe("Setup's done. Want me to plan another trip?");
  });

  it("keeps quoting a purchase that waits after the person writes something else", () => {
    const purchase = message({ kind: "options", card: { title: "Confirm purchase", subtitle: "", options: [], requestId: "p1", tool: "confirm_purchase" } } as unknown as Partial<Message>);
    expect(waitingLine({ ...bot, busy: true }, [purchase, message({ role: "user", text: "yes" })], [])).toBe("Confirm purchase");
  });

  it("says what an app request would do, as its card does, not the raw input", () => {
    const request = message({ kind: "options", card: { title: "Approval needed", subtitle: '{"title":"Gym"}', options: [], requestId: "r1", tool: "mcp__apps__run", appAction: { action: "Create event", app: "Google Calendar", target: "Gym" } } } as unknown as Partial<Message>);
    expect(waitingLine({ ...bot, busy: true }, [request], [])).toBe("Create event in Google Calendar: Gym");
  });

  it("names the computer a bot asks to use", () => {
    const request = message({ kind: "options", card: { title: "", subtitle: "It sees the screen.", options: [], requestId: "r1", tool: "use_your_computer", computer: { deviceId: "d1", name: "Workshop" } } } as unknown as Partial<Message>);
    expect(waitingLine({ ...bot, busy: true }, [request], [])).toBe("Use Workshop");
  });

  it("quotes what a job from another bot asks the person, after the bot's own open question", () => {
    const job = (side: "asked" | "received", label?: string) => message({ text: "Banner", botJob: { id: "j1", side, state: "needs-answer", title: "Banner", peer: { botId: "otto", name: "Otto" }, at: { botId: "ada", threadId: "with-otto", messageId: "q9", ...(label ? { label } : {}) } } } as unknown as Partial<Message>);
    const closing = message({ text: "I'll carry on once I know." });
    const question = message({ kind: "options", card: { title: "Your bot has a question", subtitle: "Which folder for trip files?", options: [], requestId: "q1", requestType: "question" } } as unknown as Partial<Message>);
    expect(waitingLine(bot, [job("received", "How long should the banner be?"), closing], [])).toBe("How long should the banner be?");
    expect(waitingLine(bot, [job("received", "How long should the banner be?"), question, closing], [])).toBe("Which folder for trip files?");
    expect(waitingLine(bot, [job("asked"), closing], [])).toBe("I'll carry on once I know.");
  });

  it("quotes nothing the bot said while the ask is in another of its conversations", () => {
    const thread = (threadId: string, activity: string) => ({ threadId, title: threadId, createdAt: 1, activity, busy: false });
    const started = message({ text: "Started." });
    const helperAsks = { ...bot, threadId: "main", tasks: [thread("main", "idle"), thread("helper", "waiting-on-you")] } as unknown as Bot;
    const asksHere = { ...bot, threadId: "main", tasks: [thread("main", "waiting-on-you"), thread("helper", "idle")] } as unknown as Bot;
    const helperCard = message({ kind: "options", card: { title: "Your bot has a question", subtitle: "Which train class?", options: [], requestId: "q2", requestType: "question" } } as unknown as Partial<Message>);
    expect(waitingLine(helperAsks, [started], [])).toBe("");
    expect(waitingLine(helperAsks, [started, helperCard], [])).toBe("");
    expect(waitingLine(asksHere, [started], [])).toBe("Started.");
  });

  it("names a pending sign-in, password or app card over every newer bot reply until it is answered or written past", () => {
    const signIn = message({ kind: "signin", signIn: { site: "X", url: "https://x.com/login" } } as unknown as Partial<Message>);
    const later = [message({ text: "Checked the feed." }), message({ text: "Nothing left for today." })];
    const writtenPast = [message({ role: "user", text: "Anything new?" }), message({ text: "Nothing left for today." })];
    expect(waitingLine(bot, [signIn, ...writtenPast], [])).toBe("Nothing left for today.");
    expect(waitingLine({ ...bot, busy: true } as Bot, [signIn, ...writtenPast], [])).toBe("Nothing left for today.");
    expect(waitingLine(bot, [signIn, ...later], [])).toBe("Sign in to X");
    expect(waitingLine({ ...bot, busy: true } as Bot, [signIn, ...later], [])).toBe("Sign in to X");
    const done = { ...signIn, signIn: { site: "X", url: "https://x.com/login", done: true } } as Message;
    expect(waitingLine(bot, [done, ...later], [])).toBe("Nothing left for today.");
    const secret = message({ kind: "secret", secret: { label: "the Stripe key" } } as unknown as Partial<Message>);
    expect(waitingLine(bot, [secret, ...later], [])).toBe("Needs the Stripe key");
    const connect = message({ kind: "connector", connector: { label: "Gmail", status: "needed", resumeKey: "gmail" } } as unknown as Partial<Message>);
    expect(waitingLine(bot, [connect, ...later], [])).toBe("Connect Gmail");
  });

  it("shows nothing for a conversation that holds only screen frames", () => {
    expect(botPreview(bot, [screen(), screen()], [])).toBe("");
    expect(lastPreviewable([screen(), message({ kind: "compaction" })])).toBeUndefined();
  });

  const step = (name: string) => message({ kind: "activity", tool: { name, ok: true } } as Partial<Message>);

  it.each([
    ["Run schedule", "Waiting for a background task"],
    ["Run manage_task", "Checking a background task"],
  ])("shows a friendly sidebar preview for %s", (name, label) => {
    expect(botPreview(bot, [step(name)], [])).toBe(label);
  });

  it("quotes the bot when its newest line is a step that went fine", () => {
    const visible = [message({ role: "user", text: "Tidy my inbox" }), message({ text: "Archived 31 newsletters." }), step("Bash")];
    expect(botPreview(bot, visible, [])).toBe("Archived 31 newsletters.");
    expect(botPreview(bot, [message({ role: "user", text: "Tidy my inbox" }), step("Bash")], [])).not.toBe("Tidy my inbox");
    expect(botPreview(bot, [message({ text: "Earlier reply" }), message({ role: "user", text: "Tidy my inbox" }), step("Bash")], [])).not.toBe("Earlier reply");
  });

  it("keeps a failed step's error line and a recovery or notice line as they are", () => {
    const failed = [message({ role: "user", text: "Tidy my inbox" }), message({ text: "On it." }), message({ kind: "activity", tool: { name: "error: Gmail is not connected", ok: false } } as Partial<Message>)];
    expect(botPreview(bot, failed, [])).toContain("Your bot couldn't finish this reply. Try again.");
    const notice = [message({ role: "user", text: "Tidy my inbox" }), message({ text: "On it." }), step("notice: Switched to a backup model")];
    expect(botPreview(bot, notice, [])).toBe("Switched to a backup model");
  });

  it("says a helper's intro card by its first line in the reader's language instead of its stored English title", () => {
    const intro = message({ kind: "options", helperIntro: true, card: { title: "Hi! I'm Ada, your Chief of Staff.", options: [] } } as unknown as Partial<Message>);
    expect(botPreview({ ...bot, chiefOfStaff: true } as Bot, [intro], [])).toBe("Hi! I'm Ada. Hand me one real job and I'll get it done.");
    expect(botPreview(bot, [intro], [])).toBe("Hi! I'm Ada, your helper for everything here.");
  });

  it("says a message of files only as grok does: sent 1 PDF, Sent 1 spreadsheet, Sent 1 video, and a mix as files", () => {
    const file = (mime: string, name: string) => ({ kind: "file" as const, path: name, mime, name });
    const sent = (attachments: Message["attachments"], text = "") => botPreview(bot, [message({ text, attachments })], []);
    expect(sent([file("application/pdf", "trip.pdf")])).toBe("Sent 1 PDF");
    expect(sent([file("text/plain", "orders.csv")])).toBe("Sent 1 spreadsheet");
    expect(sent([file("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "q3.xlsx")])).toBe("Sent 1 spreadsheet");
    expect(sent([file("video/mp4", "demo.mp4")])).toBe("Sent 1 video");
    expect(sent([{ kind: "image", path: "a.png", mime: "image/png" }, { kind: "image", path: "b.png", mime: "image/png" }])).toBe("Sent 2 images");
    expect(sent([file("application/pdf", "a.pdf"), file("video/mp4", "b.mp4")])).toBe("Sent 2 files");
    expect(sent([file("application/pdf", "trip.pdf")], "Here is your checklist.")).toBe("Here is your checklist.");
  });

  it("says what the person wrote beside a photo or file, and what they sent when they wrote nothing", () => {
    const tag = (kind: "image" | "file", name: string) => `<attached-${kind} path="/home/me/files/0d54a996-${name}" name="${name}" />`;
    const sent = (...lines: string[]) => botPreview(bot, [message({ role: "user", text: lines.join("\n\n") })], []);
    expect(sent("Where do these go?", tag("image", "tulips.png"))).toBe("Where do these go?");
    expect(sent(tag("image", "tulips.png"))).toBe("Sent 1 image");
    expect(sent(tag("image", "tulips.png"), tag("image", "beds.jpg"))).toBe("Sent 2 images");
    expect(sent(tag("file", "seeds.pdf"))).toBe("Sent 1 PDF");
  });

  it("quotes the reply, not Partly done, when the reply already says what failed", () => {
    const visible = [message({ role: "user", text: "Email Maya" }), message({ text: "I couldn't send it: Gmail isn't connected." })];
    const owned = message({ kind: "activity", tool: { name: "error: Gmail send failed", ok: false, partial: true, owned: true } });
    expect(botPreview(bot, [...visible, owned], [])).toBe("I couldn't send it: Gmail isn't connected.");
    const unowned = message({ kind: "activity", tool: { name: "error: Gmail send failed", ok: false, partial: true } });
    expect(botPreview(bot, [...visible, unowned], [])).toBe("Partly done: a step didn't work");
  });
  it.each([
    [{ show: "work", work: "w" }, "Make a voice"],
    [{ show: "work", work: "w", making: "Ada" }, "Making “Ada”"],
    [{ show: "work", work: "w", ended: { as: "failed", name: "Ada", why: "model" } }, "Couldn’t copy this recording"],
    [{ show: "result", voice: "v", name: "Ada", forBot: { botId: "ada", name: "Ada" } }, "Here’s your voice"],
  ] as const)("says what a card for a voice is about: %o", (ownVoice, line) => {
    expect(botPreview(bot, [message({ role: "user", text: "Clone my voice" }), message({ kind: "own-voice", ownVoice })], [])).toBe(line);
  });

  it("skips auto-approval audit chips in bot and group previews", () => {
    const approved = step("approved other (full access): Run mcp_agents_search");
    const visible = [message({ role: "user", text: "Check my inbox" }), approved];
    expect(botPreview(bot, visible, [])).toBe("Check my inbox");
    expect(lastPreviewable([approved])).toBeUndefined();
    const withRealStep = [message({ role: "user", text: "Check my inbox" }), step("Read"), approved];
    expect(botPreview(bot, withRealStep, [])).toBe("Read a file");
  });
});
