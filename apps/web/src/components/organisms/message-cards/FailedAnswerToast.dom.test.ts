// @vitest-environment happy-dom
import { act, createElement, type Dispatch } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { cancelAppSignIn } from "@/lib/app-sign-in";
import { setLocale } from "@/lib/i18n";
import { closeInbox, currentInbox, openInbox, readInboxLine, refreshInbox, setInboxView } from "@/state/inbox";
import { StoreProvider, useStore, type Action, type AppState, type BotAnnouncement, type Message } from "@/state/store";
import type { InboxRow } from "../../../../../../packages/shared/inbox";
import { ConnectorCard } from "./ConnectorCard";
import { FailedAnswerToast, type FailedAnswerPlace } from "./FailedAnswerToast";
import { Toasts } from "@/components/molecules/Toasts";
import { InboxPanel } from "@/components/organisms/inbox/InboxPanel";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { OptionCard } from "./OptionCard";
import { pendingApprovals, PendingApprovalActions } from "./PendingApproval";
import { QuestionCard } from "./QuestionCard";
import { SecretRequestCard } from "./SecretRequestCard";
import { SignInRequestCard } from "./SignInRequestCard";
import { UiCardMessage } from "@/components/organisms/widgets/UiCardMessage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

class SilentEventSource {
  static last: SilentEventSource;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { SilentEventSource.last = this; }
  close() {}
}

const TYPED = "typed-by-the-person";
const choice = { title: "A question", subtitle: "Which plan?", options: ["Free", "Pro"], requestId: "ask", requestType: "question" };
const form = { ...choice, questionRequest: { version: 1, questions: [{ question: "Which city?", header: "City", options: [] }, { question: "Which day?", header: "Day", options: [] }] } };
const approval = { title: "Run a command", subtitle: "ls", options: ["allow", "deny"], tool: "Bash", requestId: "ask", requestType: "permission" };
const secret = { target: "customSecret", label: "Shop key", description: "", placeholder: "", helpUrl: "", requestKey: "k" };
const signIn = { site: "shop.test", url: "https://shop.test", place: "browser" };
const connector = { slug: "gmail", label: "Gmail", description: "read mail", status: "required", resumeKey: "k" };
const gmail = { id: "gmail", label: "Gmail", about: "Mail", categories: [], ways: [{ kind: "sign-in", fields: [] }], actions: 1 };

const field = (at = 0) => document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-screen] input:not([type=checkbox]):not([type=search]):not([aria-hidden=true]), [data-screen] textarea")[at]!;
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button, [role=radio]")].find((each) => [each.textContent?.trim(), each.getAttribute("aria-label")].includes(name))!;
const press = (name: string) => act(async () => { button(name).click(); });
const type = (value: string, at = 0) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field(at)), "value")!.set!.call(field(at), value);
  field(at).dispatchEvent(new Event("input", { bubbles: true }));
});
const submit = () => act(async () => { field().form!.requestSubmit(); });

type Ask = Partial<InboxRow> & Pick<Message, "ui">;
type Kind = { ask: Ask; path: RegExp; answer(): Promise<void> };
const KINDS: Record<string, Kind> = {
  "a key": { ask: { secret } as never, path: /secret-cards\/.*\/save$/, answer: async () => { await type(TYPED); await submit(); } },
  "a sign-in": { ask: { signIn } as never, path: /sign-in-cards\/.*\/done$/, answer: () => press("I'm done") },
  "a saved login": { ask: { signIn } as never, path: /seal-key$/, answer: async () => { await press("Save a login"); await type("sam"); await type(TYPED, 1); await submit(); } },
  "an app to connect": { ask: { connector } as never, path: /apps\/gmail\/sign-in$/, answer: async () => { await press("Connect"); await press("Continue"); } },
  "a server to sign in to": { ask: { connector: { ...connector, source: "mcp", slug: "linear", label: "Linear" } } as never, path: /authorize$/, answer: () => press("Sign in") },
  "a form": { ask: { card: form } as never, path: /respond$/, answer: async () => {
    await type(TYPED); await press("Day"); await type("Monday"); await submit();
  } },
  "an approval": { ask: { card: approval } as never, path: /respond$/, answer: () => press("Allow") },
};
const CHAT_KINDS: Record<string, Kind> = {
  ...KINDS,
  "a first question": { ask: { card: { title: "What for?", subtitle: "", options: ["Work", "Home"] } } as never, path: /messages$/, answer: () => press("Work") },
  "a bot's own form": { ask: { ui: { version: 1, dataModel: {}, components: [
    { id: "root", component: "Button", child: "label", action: { event: { name: "book" } } }, { id: "label", component: "Text", text: "Book it" },
  ] } } as never, path: /messages$/, answer: () => press("Book it") },
};

const bot = (id: string, name: string): BotAnnouncement => ({ id, name, threadId: `${id}-thread`, title: "", description: "", notifications: true, unread: false, color: "green",
  modelSelection: { instanceId: "fake", model: "m" }, tasks: [{ threadId: `${id}-thread`, title: "Chat", createdAt: 1 }], messages: [] }) as unknown as BotAnnouncement;
const row = (id: string, name: string, at: number, rest: Partial<InboxRow>): InboxRow => ({ id: `${id}-ask`, kind: "ask", tab: "needs-you", unread: false, at, text: "Update", from: { botId: id, name },
  origin: { botId: id, threadId: `${id}-thread`, title: "", messageId: `${id}-ask` }, ...rest });

let root: Root;
let state!: AppState;
let dispatch!: Dispatch<Action>;
let rows: InboxRow[];
let held: { path: string; fail(): void }[];
let inboxDown: boolean;

const inboxOpen = () => state.rightSide?.appFront === "inbox";
function Chat({ of, ask }: { of: string; ask: Ask }) {
  const shown = state.bots.find((one) => one.id === of)!;
  const { id: botId, name: botName, threadId } = shown;
  const kind = ask.secret ? "secret" : ask.signIn ? "signin" : ask.connector ? "connector" : "options";
  const message = { id: `${of}-ask`, role: "bot", kind, at: 1, ...ask } as unknown as Message;
  const at = { key: message.id, botId, botName, threadId, message };
  const pending = pendingApprovals([message])[0];
  const card = ask.secret ? createElement(SecretRequestCard, at)
    : ask.signIn ? createElement(SignInRequestCard, at)
      : ask.connector ? createElement(ConnectorCard, at)
        : pending ? createElement(PendingApprovalActions, { key: message.id, pending, threadId, bot: shown, part: "primary" })
          : ask.card?.requestId ? createElement(QuestionCard, { key: message.id, threadId, asker: shown, message })
            : ask.ui ? createElement(UiCardMessage, at) : createElement(OptionCard, at);
  return createElement(OnBotDevice, { of: shown, children: card });
}
function Screen({ chat, onOpen }: { chat?: { of: string; ask: Ask }; onOpen?(place: FailedAnswerPlace): void }) {
  ({ state, dispatch } = useStore());
  if (!state.bots.length) return null;
  return createElement("div", {}, createElement("div", { "data-screen": "" }, chat ? createElement(Chat, chat) : inboxOpen() && createElement(InboxPanel)), createElement(FailedAnswerToast, { onOpen }), createElement(Toasts));
}
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const show = async (props: Parameters<typeof Screen>[0] = {}) => {
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Screen, props))));
  await settle();
};
const inbox = async (first: Partial<InboxRow>, second = first) => {
  rows = [row("atlas", "Atlas", 2, first), row("juniper", "Juniper", 1, second)];
  setInboxView({ rows });
  await act(async () => openInbox(dispatch, { reading: "atlas-ask" }));
  await show();
};
const sent = async (path: RegExp) => { await settle(); expect(held.map((one) => one.path)).toEqual([expect.stringMatching(path)]); };
const fails = async () => { for (const one of held.splice(0)) one.fail(); await settle(); };
const notice = () => document.querySelector("[data-toast]:not([data-ending-style])");
const told = () => document.getElementById(notice()?.getAttribute("aria-labelledby") ?? "")?.textContent;
const dismiss = () => act(async () => { notice()!.querySelector<HTMLElement>("[aria-label=Dismiss]")!.click(); });
const saidOnce = () => expect([...document.querySelectorAll("[data-screen] [role=alert]")].length + Number(state.error !== null && state.error !== undefined)).toBe(1);

beforeEach(async () => {
  setLocale("en");
  held = [];
  inboxDown = false;
  rows = [];
  vi.stubGlobal("EventSource", SilentEventSource);
  vi.stubGlobal("open", () => null);
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const path = String(input);
    if (path === "/api/seal-key" || (init?.method === "POST" && /(respond|save|sign-in-cards\/.*\/done|apps\/gmail\/sign-in|authorize|offers\/answer|\/messages)$/.test(path))) {
      return new Promise<Response>((resolve) => held.push({ path, fail: () => resolve(Response.json({ error: "Not delivered" }, { status: 503 })) }));
    }
    if (path.startsWith("/api/bots?")) return Response.json({ bots: [bot("atlas", "Atlas"), bot("juniper", "Juniper")] });
    if (inboxDown && path.startsWith("/api/inbox")) return Response.json({ error: "Server error" }, { status: 503 });
    if (path === "/api/connectors/apps") return Response.json([gmail]);
    if (path === "/api/inbox") return Response.json({ rows });
    return Response.json({ devices: [], instances: [], routines: [], runs: [], webhooks: [], attempts: [], messages: [], site: "shop.test" });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await show();
  await act(async () => { SilentEventSource.last.onmessage?.({ data: JSON.stringify({ kind: "hello", resumed: false, cursor: "run:0" }) }); });
  await settle();
});
afterEach(async () => {
  while (notice()) await dismiss();
  act(() => { cancelAppSignIn(); root.unmount(); });
  readInboxLine(null);
  localStorage.clear();
  setInboxView(null);
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe.each(Object.entries(KINDS))("%s that fails", (_, { ask, path, answer }) => {
  it("names the bot after Next, and leads back to its request", async () => {
    await inbox(ask);
    await answer();
    await sent(path);
    await press("Next");
    expect(notice()).toBeNull();
    await fails();
    expect(told()).toBe("Atlas didn't get your answer.");
    expect(document.body.innerHTML).not.toContain(TYPED);
    expect(state.error ?? null).toBeNull();
    await press("Answer again");
    expect(document.querySelector("[data-inbox-reading]")?.getAttribute("data-inbox-reading")).toBe("atlas-ask");
    expect(notice()).toBeNull();
  });

  it("names the bot after the inbox is closed, and opens it again", async () => {
    await inbox(ask);
    await answer();
    await sent(path);
    await act(async () => closeInbox(dispatch));
    await show();
    await fails();
    expect(told()).toBe("Atlas didn't get your answer.");
    await press("Answer again");
    expect(document.querySelector("[data-inbox-reading]")?.getAttribute("data-inbox-reading")).toBe("atlas-ask");
  });

  it("is said once, with no notice, while its card is open", async () => {
    await inbox(ask);
    await answer();
    await sent(path);
    await fails();
    expect(notice()).toBeNull();
    saidOnce();
  });
});

describe.each(Object.entries(CHAT_KINDS))("%s that fails in chat", (_, { ask, path, answer }) => {
  it("names the bot after another bot's chat is opened, and leads back to its chat", async () => {
    await show({ chat: { of: "atlas", ask } });
    await answer();
    await sent(path);
    await act(async () => dispatch({ type: "select", id: "juniper" }));
    await show({ chat: { of: "juniper", ask } });
    await fails();
    expect(told()).toBe("Atlas didn't get your answer.");
    expect(state.error ?? null).toBeNull();
    await press("Answer again");
    expect(state.selectedId).toBe("atlas");
    expect(state.focusMessage).toMatchObject({ threadId: "atlas-thread", messageId: "atlas-ask" });
  });

  it("is said once, with no notice, while its card is open", async () => {
    await show({ chat: { of: "atlas", ask } });
    await answer();
    await sent(path);
    await fails();
    expect(notice()).toBeNull();
    saidOnce();
  });
});

it("answers a card once when its button is pressed twice, and takes a new answer after that one failed", async () => {
  await show({ chat: { of: "atlas", ask: { card: approval } as never } });
  await press("Allow");
  await press("Allow");
  await sent(/respond$/);
  await fails();
  await press("Allow");
  await sent(/respond$/);
  await fails();
});

describe("words the person wrote", () => {
  it("a reply to news comes back to its box after Next", async () => {
    await inbox({ kind: "message", tab: "info", replies: true });
    await type(TYPED);
    await submit();
    await sent(/atlas\/messages$/);
    await press("Next");
    await fails();
    expect(told()).toBe("Atlas didn't get your answer.");
    expect(notice()!.textContent).not.toContain(TYPED);
    expect(field().value).toBe("");
    await press("Answer again");
    expect(field().value).toBe(TYPED);
  });

  it("a reply to news keeps its words and says so while it is open", async () => {
    await inbox({ kind: "message", tab: "info", replies: true });
    await type(TYPED);
    await submit();
    await sent(/atlas\/messages$/);
    await fails();
    expect(field().value).toBe(TYPED);
    expect(notice()).toBeNull();
    saidOnce();
  });

  it("a note on a question comes back to its box, though the question left the list as it was sent", async () => {
    await inbox({ card: choice } as never);
    await act(async () => { document.querySelector<HTMLElement>("[data-inbox-option=Pro]")!.click(); });
    await type(TYPED);
    await submit();
    await sent(/respond$/);
    expect(document.querySelector("[data-inbox-reading]")?.getAttribute("data-inbox-reading")).toBe("juniper-ask");
    await fails();
    expect(told()).toBe("Atlas didn't get your answer.");
    await press("Answer again");
    expect(field().value).toBe(TYPED);
  });
});

describe("a line that left the list before its answer arrived", () => {
  const listed = () => [...document.querySelectorAll<HTMLElement>("[data-inbox-row]")].map((each) => each.dataset.inboxRow);
  const tabs = () => currentInbox()!.rows.map((each) => [each.id, each.tab]);
  const answerWithNote = async () => {
    await inbox({ card: choice } as never);
    await type(TYPED);
    await submit();
    await sent(/respond$/);
    expect(tabs()).toEqual([["atlas-ask", "done"], ["juniper-ask", "needs-you"]]);
  };

  it("is open again when the send fails, though the inbox can't be read", async () => {
    await answerWithNote();
    inboxDown = true;
    await fails();
    await press("Answer again");
    expect(field().value).toBe(TYPED);
    await press("Back to the list");
    expect(listed()).toEqual(["atlas-ask", "juniper-ask"]);
  });

  it("stays closed when the server closed it meanwhile", async () => {
    await answerWithNote();
    rows = rows.map((each) => (each.id === "atlas-ask" ? { ...each, tab: "done" } : each));
    await act(() => refreshInbox());
    inboxDown = true;
    await fails();
    expect(tabs()).toEqual([["atlas-ask", "done"], ["juniper-ask", "needs-you"]]);
  });

  it.each([["an approval allowed", { card: approval }, "allow"], ["a question closed", { card: choice }, "close"]])("%s from the list comes back too", async (_, ask, action) => {
    await inbox(ask as never);
    await press("Back to the list");
    await act(async () => { document.querySelector<HTMLElement>(`[data-inbox-row="atlas-ask"] [data-inbox-action=${action}]`)!.click(); });
    await sent(/respond$/);
    expect(listed()).toEqual(["juniper-ask"]);
    inboxDown = true;
    await fails();
    expect(listed()).toEqual(["atlas-ask", "juniper-ask"]);
  });

  it("news marked done comes back when the server didn't take it", async () => {
    await inbox({ kind: "message", tab: "info" });
    inboxDown = true;
    await press("Done");
    await settle();
    await press("Back to the list");
    expect(listed()).toEqual(["atlas-ask", "juniper-ask"]);
  });
});

describe("words that fail to go out while the person is back on their line", () => {
  const replyThenReturn = async () => {
    await inbox({ kind: "message", tab: "info", replies: true });
    await type(TYPED);
    await submit();
    await sent(/atlas\/messages$/);
    await press("Next");
    await press("Previous");
    expect(field().value).toBe("");
  };

  it("return to the empty box as the failure arrives", async () => {
    await replyThenReturn();
    await fails();
    expect(field().value).toBe(TYPED);
  });

  it("never replace what was typed since", async () => {
    await replyThenReturn();
    await type("newer words");
    await fails();
    expect(field().value).toBe("newer words");
  });
});

it("tells of every answer that failed, one after another", async () => {
  await inbox({ signIn } as never);
  await press("I'm done");
  await press("Next");
  await press("I'm done");
  await press("Previous");
  await act(async () => closeInbox(dispatch));
  await show();
  await fails();
  expect(told()).toBe("Atlas didn't get your answer.");
  await dismiss();
  expect(told()).toBe("Juniper didn't get your answer.");
});

it("leaves opening the chat to an app with its own way between chats", async () => {
  const onOpen = vi.fn();
  await show({ chat: { of: "atlas", ask: KINDS["a sign-in"]!.ask }, onOpen });
  await press("I'm done");
  await show({ chat: { of: "juniper", ask: KINDS["a sign-in"]!.ask }, onOpen });
  await fails();
  await press("Answer again");
  expect(onOpen).toHaveBeenCalledWith({ botId: "atlas", threadId: "atlas-thread", messageId: "atlas-ask" });
});
