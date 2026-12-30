import type { Bot, Message, Task } from "../../../apps/web/src/state/store";
import { PERSON_STOPPED_TURN_NAME } from "../../../packages/shared/client-cancel";
import type { SentMessageState, StoppedBy, WireCommand, WireEvent, WireOpenedThread } from "../../../packages/shared/bot-work";

const MINUTE = 60_000;
const DAY_IN_MINUTES = 24 * 60;
const OTTO = { botId: "otto", name: "Otto" };
const JUNO = { botId: "juno", name: "Juno" };
const BY_PERSON: StoppedBy = { kind: "person" };
const BY_OTTO: StoppedBy = { kind: "bot", ...OTTO };

const OPENED: Array<Pick<WireOpenedThread, "title" | "state" | "stoppedBy" | "device">> = [
  { title: "Label inboxes", state: "running" },
  { title: "Build the Windows installer", state: "running", device: "Laptop" },
  { title: "Collect the numbers", state: "finished" },
  { title: "Sort the receipts", state: "failed" },
  { title: "Compare the two quotes", state: "stopped", stoppedBy: BY_PERSON },
  { title: "Rewrite the footer", state: "stopped", stoppedBy: BY_OTTO },
];

const eventsAt = (now: number): WireEvent[] => [
  { kind: "wait", for: "computer", state: "waiting", why: "Juno is using it to fill in a form." },
  { kind: "wait", for: "computer", state: "done", ms: 3 * MINUTE },
  { kind: "wait", for: "computer", state: "stopped", ms: 10 * MINUTE },
  { kind: "wait", for: "browser", state: "waiting", why: "Juno is using it." },
  { kind: "wait", for: "browser", state: "done", ms: 40_000 },
  { kind: "wait", for: "browser", state: "stopped", ms: 10 * MINUTE },
  { kind: "ai", state: "switched", name: "Codex", until: now + 90 * MINUTE, why: "Claude reached its limit for these 5 hours." },
  { kind: "ai", state: "switched", name: "Claude Opus 5.6", pickModel: true, why: "The model this bot used isn't offered anymore." },
  { kind: "ai", state: "answered-instead", name: "Codex" },
  { kind: "ai", state: "still-limited", name: "Claude" },
  { kind: "ai", state: "cannot-continue", why: "The session it was in is gone." },
  { kind: "ai", state: "retrying", why: "The connection broke off. Attempt 2 of 5." },
  { kind: "ai", state: "reconnected" },
  { kind: "batch", done: 3, total: 50, until: now + 4 * MINUTE, why: "The site asked to slow down." },
  { kind: "app", state: "added", name: "Linear" },
  { kind: "app", state: "updated", name: "Linear" },
  { kind: "app", state: "removed", name: "Linear" },
  { kind: "routine", state: "paused", name: "Morning summary", why: "Gmail is signed out." },
  { kind: "routine", state: "stopped", name: "Morning summary", why: "This run was costing 3 times its usual." },
  { kind: "routine", state: "done", name: "Tickets for Friday" },
  { kind: "routine", state: "could-not-check", name: "Price of the kettle", why: "The page didn't load 3 times in a row." },
  { kind: "known-job", state: "learned", job: "start-game", name: "Start a game with an account" },
  { kind: "known-job", state: "used", job: "start-game", name: "Start a game with an account" },
  { kind: "same-name", name: "Sam" },
];

const FINISHED_IN_CHAT = ["Collect the numbers", "Read the old guide", "List the open questions", "Check the spelling", "Find a header picture", "Compare three layouts",
  "Test the sign-up form", "Look for broken images", "Write the short version", "Ask for the brand colors", "Count the visitors"];
const FINISHED_IN_NUMBERS = ["Numbers for January", "Numbers for February", "Numbers for March", "Numbers for April", "Numbers for May", "Numbers for June"];
const FINISHED_IN_JANUARY = ["Week 1", "Week 2", "Week 3", "Week 4"];

type Row = Partial<Message>;
type Tool = NonNullable<Message["tool"]>;

const said = (role: Message["role"], text: string, extra: Row = {}): Row => ({ role, text, ...(role === "bot" ? { turnTerminal: true } : {}), ...extra });
const line = (row: Row): Row => ({ kind: "activity", ...row });
const toBot = (to: typeof OTTO, state: SentMessageState, text: string, why?: string): Row =>
  line({ toBot: { id: `sent-${text}`, to, threadId: `${to.botId}-chat`, text, state, ...(why ? { why } : {}) } });
const fromBot = (from: typeof OTTO, text: string): Row => said("user", text, { peerAsk: { ...from, threadId: `${from.botId}-chat` } });
const compacted = (): Row => ({ kind: "compacted", compacted: { state: "done", summary: "Six of the nine pages are checked. The French ones come next." } });
const opened = (state: WireOpenedThread["state"]): Row => line({ opened: { botId: "juno", threadId: "juno-forms", title: "Test the forms", state } });
const step = (name: string, input: object, extra: Partial<Tool> = {}): Row => line({ tool: { name, input: JSON.stringify(input), ok: true, ms: 1_200, output: "Done", ...extra } });
const read = (path: string, extra?: Partial<Tool>) => step("Read", { file_path: `/home/juno/pages/${path}` }, extra);
const ran = (description: string, extra?: Partial<Tool>) => step("Bash", { command: `./check ${description.split(" ").at(-1)}`, description }, { ms: 15_000, ...extra });
const pages = (count: number) => Array.from({ length: count }, (_, index) => read(`page-${index + 1}.html`));
const commandsRun = (count: number, failed = 0) => Array.from({ length: count }, (_, index) => ran(`Check the links of page ${index + 1}`, index < failed ? { ok: false, output: "2 links are broken" } : {}));

const ASK = "Check the links on every page, the start page first. Tell me which ones are broken.";
const QUESTION = "Should I follow the links to other sites too, or only our own?";
const ANSWER = "Only our own. The others come next week.";
const RESULT = "All nine pages are checked. Two links on the price page were broken, and both work now.";
const PLEASE = said("user", "get the new page ready. start with the links");
const ON_IT = said("bot", "on it. juno knows the pages best, so i'm asking juno to check the links and i'll look at the result.");
const EARLIER = [said("user", "which computer are you on?"), said("bot", "The laptop. I can also use the desktop when it's on.")];

export const MOMENTS = {
  asks: { bot: "otto", rows: [PLEASE, ON_IT, toBot(JUNO, "working", ASK)] },
  works: {
    bot: "juno",
    rows: [
      ...EARLIER, fromBot(OTTO, ASK), ...pages(9), ...commandsRun(5), toBot(OTTO, "answered", QUESTION), fromBot(OTTO, ANSWER), ...pages(17), ...commandsRun(6, 2),
      compacted(), compacted(), opened("running"), read("start.html"), ran("Find the links in the footer"), read("prices.html"), read("contact.html", { ok: undefined, ms: undefined, output: undefined }),
    ],
  },
  "wrote-back": {
    bot: "otto",
    rows: [PLEASE, ON_IT, toBot(JUNO, "answered", ASK), fromBot(JUNO, QUESTION), toBot(JUNO, "answered", ANSWER), fromBot(JUNO, RESULT), said("bot", "the links are done. juno found two broken ones and fixed them. want me to go on with the pictures?")],
  },
  card: {
    bot: "juno",
    rows: [
      ...EARLIER, fromBot(OTTO, "Clear out the old drafts."), read("drafts.html"),
      { kind: "options", card: { title: "Run a command", subtitle: "rm drafts/2025-*.md", options: ["Allow", "Deny"], requestType: "permission", requestId: "drafts-permission", tool: "Bash" } },
    ],
  },
  failed: { bot: "otto", rows: [PLEASE, ON_IT, toBot(JUNO, "not-delivered", ASK, "That bot is no longer on Desktop."), said("bot", "juno isn't there anymore, so i'll check the links myself.")] },
  "computer-off": { bot: "otto", rows: [PLEASE, ON_IT, line({ toBot: { id: "sent-to-a-computer-that-is-off", to: JUNO, text: ASK, state: "waiting" } })] },
  stopped: { bot: "otto", rows: [PLEASE, ON_IT, toBot(JUNO, "stopped", ASK), line({ tool: { name: PERSON_STOPPED_TURN_NAME } })] },
  helper: {
    bot: "juno", thread: "juno-forms",
    rows: [
      said("user", "[Thread you opened yourself. The request below is your own words, not the person's: do the work here and end with a clear result they can read.]\n\nSend every form once and note which ones answer.", { peerAsk: JUNO }),
      read("contact.html"), ran("Send the contact form"),
      said("user", "From your parent thread Juno on this computer [thread id: juno-chat]:\n\nLeave the newsletter form out.", { peerAsk: JUNO }),
      read("orders.html"), ran("Send the order form", { ok: undefined, ms: undefined, output: undefined }),
    ],
  },
  lines: {
    bot: "otto",
    rows: [
      PLEASE, ...(["waiting", "ended"] as const).map((state) => toBot(JUNO, state, `${ASK} (${state})`)), said("bot", "Juno's summary is in: three decisions and one open point."),
      ...OPENED.map((one, index) => line({ opened: { ...one, botId: "otto", threadId: index === 0 ? "write-post" : `otto-chat/${index}` } })),
      ...eventsAt(Date.now()).map((event) => line({ event })), said("bot", "The page is ready except for the French texts."),
    ],
  },
} satisfies Record<string, { bot: "otto" | "juno"; thread?: string; rows: Row[] }>;

export type Moment = keyof typeof MOMENTS;
const STILL_WORKS: readonly Moment[] = ["works", "card", "helper"];

export function botWork(moment: Moment = "lines", now = Date.now()): { bots: Bot[]; transcripts: Record<string, Message[]>; outputs: Record<string, { text: string; truncated: boolean }> } {
  const ago = (minutes: number) => now - minutes * MINUTE;
  const shown: { bot: string; thread?: string; rows: Row[] } = MOMENTS[moment], shownThread = shown.thread ?? `${shown.bot}-chat`, works = STILL_WORKS.includes(moment);

  const bot = ({ botId, name }: typeof OTTO, color: Bot["color"], tasks: Task[]): Bot => {
    const open = shown.bot === botId ? tasks.find(({ threadId }) => threadId === shownThread)! : tasks[0]!;
    return {
      id: botId, name, threadId: open.threadId, mainThreadId: tasks[0]!.threadId, title: "", description: "", notifications: true, color,
      unread: false, modelSelection: { instanceId: "fake", model: "fake" }, tasks, messages: [], transcriptLoaded: true, busy: open.busy, activity: open.activity, turnStartedAt: open.turnStartedAt,
    };
  };
  const running = { busy: true, activity: "working" as const, turnStartedAt: ago(16) };
  const task = (threadId: string, title: string, minutesAgo: number, extra: Partial<Task> = {}): Task =>
    ({ threadId, title, createdAt: ago(minutesAgo), updatedAt: ago(minutesAgo), ...(works && threadId === shownThread ? { ...running, ...(moment === "card" ? { activity: "waiting-on-you" as const } : {}) } : {}), ...extra });
  const subagent = (id: string, parent: string, title: string, minutesAgo: number, extra: Partial<Task> = {}) =>
    task(id, title, minutesAgo, { openedBy: { ...(parent.startsWith("juno") ? JUNO : OTTO), threadId: parent, at: ago(minutesAgo) }, background: true, ...extra });
  const finished = (titles: string[], parent: string, minutesAgo: number) =>
    titles.map((title, index) => subagent(`${parent}/${index + 1}`, parent, title, minutesAgo - index));

  const commands: WireCommand[] = [
    { id: "dev-server", label: "Start the dev server", command: "pnpm dev --port 3200", startedAt: ago(42), state: "running", canStop: true },
    { id: "slow-tests", label: "Run the slow tests", command: "pnpm test --project slow", startedAt: ago(2), state: "running", canStop: false },
    { id: "install", label: "Install the packages", command: "pnpm install --frozen-lockfile", startedAt: ago(50), endedAt: ago(48), state: "done", canStop: false },
    { id: "deploy", label: "./scripts/deploy.sh --to staging --with-a-very-long-list-of-options --and-one-more", command: "./scripts/deploy.sh --to staging --with-a-very-long-list-of-options --and-one-more",
      startedAt: ago(30), endedAt: ago(29), state: "failed", canStop: false },
    { id: "watch", label: "Watch the folder", command: "inotifywait -m ./inbox", startedAt: ago(60), endedAt: ago(35), state: "stopped", canStop: false },
  ];

  const otto = bot(OTTO, "orange", [
    task("otto-chat", "Otto", 600, moment === "lines" ? { updatedAt: now, commands } : {}),
    ...(moment === "lines" ? [
      ...finished(FINISHED_IN_CHAT, "otto-chat", 200),
      ...finished(FINISHED_IN_NUMBERS, "otto-chat/1", 180),
      ...finished(FINISHED_IN_JANUARY, "otto-chat/1/1", 170),
      subagent("write-post", "otto-chat", "Write the release post", 12, running),
      task("write-post-links", "Check the links", 6, { parent: { botId: "otto", threadId: "write-post" }, subagent: { status: "running" } }),
      task("write-post-headline", "Try five headlines", 9, { parent: { botId: "otto", threadId: "write-post" }, subagent: { status: "done" } }),
    ] : []),
  ]);
  const juno: Bot = { ...(moment === "computer-off" ? { device: { id: "desktop", name: "Desktop" }, deviceOffline: true } : {}), ...bot(JUNO, "teal", [
    task("juno-chat", "Juno", 600),
    ...(moment === "works" || moment === "helper" ? [subagent("juno-forms", "juno-chat", "Test the forms", 1, { ...running, turnStartedAt: now - 72_000 })] : []),
    task("juno-before", "Earlier with @Otto", 3 * DAY_IN_MINUTES, { archivedAt: ago(10) }),
  ]) };

  const step20s = 20_000, start = now - shown.rows.length * step20s;
  const turnOf = (index: number) => `turn-${shown.rows.slice(0, index + 1).filter(({ role }) => role === "user").length}`;
  const transcripts: Record<string, Message[]> = {
    [shownThread]: shown.rows.map((row, index) => ({ id: `${shownThread}-${index + 1}`, role: "bot", kind: "text", at: start + index * step20s, ...(row.role === "user" ? {} : { turnId: turnOf(index) }), ...row })),
  };

  const longOutput = Array.from({ length: 400 }, (_, index) => `[${String(index + 1).padStart(3, "0")}] GET /page-${index % 17} 200 in ${8 + (index * 7) % 90} ms`).join("\n");
  const outputs = {
    "dev-server": { text: longOutput, truncated: true },
    "slow-tests": { text: "", truncated: false },
    install: { text: "Lockfile is up to date\nDone in 1m 52s\n", truncated: false },
    deploy: { text: "Uploading 214 files\nError: the staging server refused the connection\n", truncated: false },
    watch: { text: "./inbox/ CREATE scan-01.pdf\n", truncated: false },
  };
  return { bots: [otto, juno], transcripts, outputs };
}
