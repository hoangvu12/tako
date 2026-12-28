import { useMemo } from "react";
import { createRoot } from "react-dom/client";
import { ChatView } from "../../apps/web/src/components/organisms/chat/ChatView";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/organisms/app-frame/DesktopCapabilities";
import { standInDictation } from "../../apps/web/src/lib/dictation/stand-in";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { applySkin, SKINS } from "../../apps/web/src/lib/skins";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { StoreProvider, useStore, type Message } from "../../apps/web/src/state/store";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

setLocale("en");
setEmailGateDone("skipped");
const params = new URLSearchParams(location.search);
applySkin(SKINS.find((one) => one.id === params.get("skin"))?.id ?? "grok");

const shifts: Array<{ value: number; input: boolean; at: number; sources: string[] }> = [];
type ShiftEntry = PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: Array<{ node?: Node | null }> };
function note(entries: PerformanceEntryList) {
  for (const entry of entries as ShiftEntry[]) {
    shifts.push({
      value: entry.value,
      input: entry.hadRecentInput,
      at: Math.round(entry.startTime),
      sources: (entry.sources ?? []).map((source) => {
        const node = source.node instanceof Text ? source.node.parentElement : source.node;
        const what = node instanceof Element ? node.outerHTML.slice(0, 140) : String(source.node?.nodeName);
        const box = (rect: DOMRectReadOnly) => `${Math.round(rect.x)},${Math.round(rect.y)} ${Math.round(rect.width)}x${Math.round(rect.height)}`;
        return `${source.node instanceof Text ? "text in " : ""}${what} ${box((source as unknown as { previousRect: DOMRectReadOnly }).previousRect)} -> ${box((source as unknown as { currentRect: DOMRectReadOnly }).currentRect)}`;
      }),
    });
  }
}
const shiftWatcher = new PerformanceObserver((list) => note(list.getEntries()));
shiftWatcher.observe({ type: "layout-shift", buffered: true });

let watching: { spec: Record<string, string>; places: Record<string, Set<string>> } | null = null;
function look() {
  if (!watching) return;
  for (const [what, selector] of Object.entries(watching.spec)) {
    const box = document.querySelector(selector)?.getBoundingClientRect();
    watching.places[what]!.add(box ? [box.x, box.y, box.width, box.height].map((side) => side.toFixed(2)).join() : "gone");
  }
  requestAnimationFrame(look);
}
Object.assign(window, {
  dictation: standInDictation(),
  __watch: (spec: Record<string, string>) => {
    shiftWatcher.takeRecords();
    shifts.length = 0;
    watching = { spec, places: Object.fromEntries(Object.keys(spec).map((what) => [what, new Set<string>()])) };
    look();
  },
  __watched: async () => {
    await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
    const places = Object.fromEntries(Object.entries(watching!.places).map(([what, seen]) => [what, [...seen]]));
    watching = null;
    note(shiftWatcher.takeRecords());
    return { places, shifts: [...shifts] };
  },
});

const SITE = "https://example.com/guide/getting-started";
const OTHER = "https://docs.example.org/reference";
const at = Date.UTC(2026, 10, 14, 9, 0, 0);
const LINES: Array<Pick<Message, "role" | "text">> = [
  { role: "user", text: "Where do I start with the setup?" },
  { role: "bot", text: `Here is the [getting started guide](${SITE}) you asked for. It walks through installing, signing in and sending a first message.` },
  { role: "user", text: "And the rest of the options?" },
  { role: "bot", text: `The [reference](${OTHER}) covers the rest, one page per setting.` },
];

function Fixture() {
  const { state } = useStore();
  const base = state.bots.find((candidate) => !candidate.hidden);
  const messages = useMemo(() => base ? LINES.map((line, index): Message => ({
    id: `m-${index}`, kind: "text", at: at + index * 30_000, parentId: index ? `m-${index - 1}` : null, ...(line.role === "bot" ? { turnTerminal: true } : {}), ...line,
  })) : [], [base?.id]);
  const bot = useMemo(() => base && {
    ...base, messages, hasMore: false, transcriptLoaded: true, busy: false,
    tasks: [{ threadId: base.threadId, title: "Setup", createdAt: at, usage: { input: 0, output: 0, costUsd: null, turns: 2, context: { tokens: 48_000, window: 200_000 } } }],
  }, [base, messages]);
  if (!bot) return null;
  return <div className="flex h-dvh flex-col bg-app text-ink"><div className="min-h-0 flex-1"><ChatView bot={bot} /></div></div>;
}
createRoot(document.getElementById("root")!).render(<DesktopCapabilitiesProvider><StoreProvider><Fixture /></StoreProvider></DesktopCapabilitiesProvider>);
