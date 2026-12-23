// Two made-up bots that work for each other, in every state the chat, their DM, the list and the strip can show.
import type { Bot, Message, Task } from "../../../apps/web/src/state/store";
import type { BotJobState, StoppedBy, WireBotJob, WireCommand, WireEvent, WireJobPart, WireOpenBotJob, WireOpenedThread } from "../../../packages/shared/bot-work";

const MINUTE = 60_000;
/** In minutes. */
const DAY = 24 * 60;
const OTTO = { botId: "otto", name: "Otto" };
const JUNO = { botId: "juno", name: "Juno" };
const BY_PERSON: StoppedBy = { kind: "person" };
const BY_OTTO: StoppedBy = { kind: "bot", ...OTTO };

const JOBS: Array<Pick<WireBotJob, "title" | "state" | "stoppedBy" | "at" | "redoOf" | "why">> = [
  { title: "Read the release notes", state: "waiting" },
  { title: "Rename the holiday photos", state: "offline" },
  { title: "Check the links on the start page", state: "working" },
  { title: "Check the links on the price page", state: "working" },
  { title: "Book a room for Thursday", state: "needs-answer", at: { botId: "juno", threadId: "juno-dm", messageId: "room-question" } },
  { title: "Clear out the old drafts", state: "needs-ok", at: { botId: "juno", threadId: "juno-drafts", messageId: "drafts-permission" } },
  { title: "Summarize the meeting", state: "replied" },
  { title: "Convert the video", state: "failed", why: "ffmpeg: no space left on the disk after 2.1 GB of 3.4 GB" },
  { title: "Look up the contract", state: "withheld", why: "The answer holds something shared with Juno only." },
  { title: "Translate the welcome page", state: "stopped", stoppedBy: BY_PERSON },
  { title: "Draw the floor plan", state: "stopped", stoppedBy: BY_OTTO },
  { title: "Translate the welcome page", state: "working", redoOf: "job-10" },
];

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
  { kind: "wait", for: "cloud", state: "waiting" },
  { kind: "wait", for: "cloud", state: "done", ms: 2 * MINUTE },
  { kind: "wait", for: "cloud", state: "stopped", ms: 5 * MINUTE },
  { kind: "ai", state: "switched", name: "Codex", until: now + 90 * MINUTE, why: "Claude reached its limit for these 5 hours." },
  { kind: "ai", state: "switched", name: "Claude Opus 5.6", pickModel: true, why: "The model this bot used isn't offered anymore." },
  { kind: "ai", state: "answered-instead", name: "Codex" },
  { kind: "ai", state: "still-limited", name: "Claude" },
  { kind: "ai", state: "cannot-continue", why: "The session it was in is gone." },
  { kind: "ai", state: "retrying", why: "The connection broke off. Attempt 2 of 5." },
  { kind: "ai", state: "reconnected" },
  { kind: "batch", done: 3, total: 50, until: now + 4 * MINUTE, why: "The site asked to slow down." },
  { kind: "app", state: "not-connected", name: "Linear", why: "connect ETIMEDOUT" },
  { kind: "app", state: "added", name: "Linear" },
  { kind: "app", state: "updated", name: "Linear" },
  { kind: "app", state: "removed", name: "Linear" },
  { kind: "routine", state: "paused", name: "Morning summary", why: "Gmail is signed out." },
  { kind: "routine", state: "stopped", name: "Morning summary", why: "This run was costing 3 times its usual." },
  { kind: "routine", state: "done", name: "Tickets for Friday" },
  { kind: "routine", state: "could-not-check", name: "Price of the kettle", why: "The page didn't load 3 times in a row." },
  { kind: "routine", state: "checking-again", name: "Price of the kettle", at: now + 45 * MINUTE },
  { kind: "same-name", name: "Sam" },
  { kind: "answered-for-you", peer: JUNO },
];

const FINISHED_IN_CHAT = ["Collect the numbers", "Read the old guide", "List the open questions", "Check the spelling", "Find a header picture", "Compare three layouts",
  "Test the sign-up form", "Look for broken images", "Write the short version", "Ask for the brand colors", "Count the visitors"];
const FINISHED_IN_NUMBERS = ["Numbers for January", "Numbers for February", "Numbers for March", "Numbers for April", "Numbers for May", "Numbers for June"];
const FINISHED_IN_JANUARY = ["Week 1", "Week 2", "Week 3", "Week 4"];

const OPEN_STATES: readonly BotJobState[] = ["waiting", "offline", "working", "needs-answer", "needs-ok"];
const isOpen = (state: BotJobState): state is WireOpenBotJob["state"] => OPEN_STATES.includes(state);

export function botWork(now = Date.now()): { bots: Bot[]; transcripts: Record<string, Message[]>; outputs: Record<string, { text: string; truncated: boolean }> } {
  const ago = (minutes: number) => now - minutes * MINUTE;
  const jobs = JOBS.map((job, index) => ({ id: `job-${index + 1}`, ...job }));

  const bot = ({ botId, name }: typeof OTTO, color: Bot["color"], tasks: Task[]): Bot => ({
    id: botId, name, threadId: tasks[0]!.threadId, mainThreadId: tasks[0]!.threadId, title: "", description: "", notifications: true, color,
    unread: false, modelSelection: { instanceId: "fake", model: "fake" }, tasks, messages: [], transcriptLoaded: true,
  });
  const task = (threadId: string, title: string, minutesAgo: number, extra: Partial<Task> = {}): Task =>
    ({ threadId, title, createdAt: ago(minutesAgo), updatedAt: ago(minutesAgo), ...extra });
  const half = (threadId: string, other: typeof OTTO, minutesAgo: number, extra: Partial<Task> = {}) =>
    task(threadId, `@${other.name}`, minutesAgo, { openedBy: { ...other, kind: "pair", at: ago(minutesAgo) }, updatedAt: ago(1), ...extra });
  const running = { busy: true, activity: "working" as const, turnStartedAt: ago(3) };
  const subagent = (id: string, parent: string, title: string, minutesAgo: number, extra: Partial<Task> = {}) =>
    task(id, title, minutesAgo, { openedBy: { ...OTTO, threadId: parent, at: ago(minutesAgo) }, background: true, ...extra });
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
    task("otto-chat", "Otto", 600, {
      updatedAt: now, commands,
      botJobs: jobs.flatMap(({ id, title, state }, index) => isOpen(state) ? [{ id, peer: JUNO, title, startedAt: ago(26 - 2 * index), state }] : []),
    }),
    half("otto-dm", JUNO, 300),
    ...finished(FINISHED_IN_CHAT, "otto-chat", 200),
    ...finished(FINISHED_IN_NUMBERS, "otto-chat/1", 180),
    ...finished(FINISHED_IN_JANUARY, "otto-chat/1/1", 170),
    subagent("write-post", "otto-chat", "Write the release post", 12, running),
    task("write-post-links", "Check the links", 6, { parent: { botId: "otto", threadId: "write-post" }, subagent: { status: "running" } }),
    task("write-post-headline", "Try five headlines", 9, { parent: { botId: "otto", threadId: "write-post" }, subagent: { status: "done" } }),
  ]);
  const juno = bot(JUNO, "teal", [
    task("juno-chat", "Juno", 600),
    half("juno-dm", OTTO, 280, { ...running, updatedAt: now }),
    half("juno-dm-outside", OTTO, 90, { updatedAt: ago(80) }),
    task("juno-links", "Check the links on the start page", 4, { openedBy: { ...JUNO, threadId: "juno-dm", delegationId: "job-3", at: ago(4) }, background: true, ...running }),
    task("juno-drafts", "Clear out the old drafts", 3, { openedBy: { ...JUNO, threadId: "juno-dm", delegationId: "job-6", at: ago(3) }, background: true, busy: true, activity: "waiting-on-you", turnStartedAt: ago(3) }),
    task("juno-before", "@Otto · work", 3 * DAY, { openedBy: { ...OTTO, kind: "work", threadId: "otto-chat", at: ago(3 * DAY) }, updatedAt: ago(3 * DAY - 9), closedBy: { ...OTTO, at: ago(3 * DAY - 9) } }),
  ]);

  const transcript = (threadId: string, minutesAgo: number, rows: Array<Partial<Message>>): Message[] =>
    rows.map((row, index) => ({ id: `${threadId}-${index + 1}`, role: "bot", kind: "text", at: ago(minutesAgo) + index * 20_000, ...row }));
  const line = (row: Partial<Message>): Partial<Message> => ({ kind: "activity", ...row });
  const said = (role: Message["role"], text: string, extra: Partial<Message> = {}): Partial<Message> => ({ role, text, ...(role === "bot" ? { turnTerminal: true } : {}), ...extra });
  const asked = (from: typeof OTTO, text: string, extra: Partial<Message> = {}) => said("user", text, { peerAsk: from, ...extra });
  const part = (id: string, part: WireJobPart["part"]): Partial<Message> => ({ jobPart: { id, part } });

  const transcripts: Record<string, Message[]> = {
    "otto-chat": transcript("otto-chat", 30, [
      said("user", "Get the new page ready. Juno can help."),
      ...jobs.map((job) => line({ botJob: { ...job, side: "asked", peer: JUNO } })),
      line({ forModel: true, text: "Juno answered the job \"Summarize the meeting\": three decisions, one open point." }),
      said("bot", "Juno's summary is in: three decisions and one open point."),
      ...OPENED.map((opened, index) => line({ opened: { ...opened, botId: "otto", threadId: index === 0 ? "write-post" : `otto-chat/${index}` } })),
      ...eventsAt(now).map((event) => line({ event })),
      said("bot", "The page is ready except for the French texts."),
    ]),
    "juno-chat": transcript("juno-chat", 30, [
      said("user", "Good morning"),
      said("bot", "Good morning! I'm helping Otto with the new page today."),
      ...jobs.filter((job) => job.state !== "offline").map((job) => line({ botJob: { ...job, side: "received", peer: OTTO } })),
    ]),
    "juno-dm": transcript("juno-dm", 24, [
      asked(OTTO, "Summarize the meeting of this morning. Decisions first, then what is still open.", part("job-7", "request")),
      asked(OTTO, "Keep it to half a page, please.", part("job-7", "change")),
      said("bot", "**Decided**\n\n- The page goes live on Thursday\n- French comes a week later\n- Otto writes the post\n\n**Open**\n\n- Who answers the mails on launch day", part("job-7", "answer")),
      asked(OTTO, "Check the links on the start page and tell me which ones are broken.", part("job-3", "request")),
      line({ opened: { botId: "juno", threadId: "juno-links", title: "Check the links on the start page", state: "running" } }),
      asked(OTTO, "Book a room for Thursday, for six people.", part("job-5", "request")),
      { id: "room-question", kind: "options", ...part("job-5", "question"), card: { title: "Which room?", subtitle: "Both are free from 2 to 4 PM.", options: ["The small one", "The one with the screen"], requestType: "question", requestId: "room-question" } },
      asked(OTTO, "Clear out the old drafts.", part("job-6", "request")),
      line({ opened: { botId: "juno", threadId: "juno-drafts", title: "Clear out the old drafts", state: "running" } }),
    ]),
    "juno-drafts": transcript("juno-drafts", 3, [
      said("user", "Delete the drafts from last year."),
      { id: "drafts-permission", kind: "options", card: { title: "Run a command", subtitle: "rm drafts/2025-*.md", options: ["Allow", "Deny"], requestType: "permission", requestId: "drafts-permission", tool: "Bash" } },
    ]),
    "juno-dm-outside": transcript("juno-dm-outside", 90, [
      asked(OTTO, "A form came in through the website. Is the date in it free?"),
      said("bot", "Yes, that Friday is free."),
    ]),
    "juno-before": transcript("juno-before", 3 * DAY, [
      asked(OTTO, "Which shops around here sell the blue paint?"),
      said("bot", "Two have it: one by the station, one on the market square."),
      said("user", "Only the one by the station, please. The other one is closed on Mondays."),
      said("bot", "Then it's the one by the station. They're open until six."),
    ]),
    "otto-dm": transcript("otto-dm", 21, [
      asked(JUNO, "Which French pages should be checked too?"),
      said("bot", "Only the start page and the prices."),
    ]),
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
