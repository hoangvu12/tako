import { DesignEdit } from "../../apps/server/designs/edit.ts";
import type { Design } from "../../packages/shared/design/design.ts";
import type { DesignChange } from "../../packages/shared/design/live.ts";

const NO_IMAGES = { folder: "", copies: {}, uncopied: new Set<string>() };

export type JobWorker = "bot" | "helper 1" | "helper 2";

type Node = Record<string, unknown>;
interface Pen {
  put(parent: string, node: Node, index?: number): string;
  change(id: string, changes: Node): void;
  move(id: string, parent: string, index?: number): void;
  remove(id: string): void;
  name(values: Node): void;
  ids: Record<string, string>;
}

interface Step {
  waits: number;
  by?: JobWorker;
  draws?(pen: Pen): void;
  isRefused?: true;
  looksFor?: number;
}

export interface DesignJob {
  name: string;
  design: Design;
  steps: Step[];
}

export interface LandedBlock {
  by: JobWorker;
  design: Design;
  change: DesignChange;
  touched: string[];
}

export interface PlayedStep {
  at: number;
  looksFor?: number;
  by: JobWorker;
  block: LandedBlock | null;
}

export function stepsOf({ design: first, steps }: DesignJob): PlayedStep[] {
  let design = first, at = 0;
  const ids: Record<string, string> = {};
  return steps.map(({ waits, by = "bot", draws, isRefused, looksFor }) => {
    at += waits;
    if (!draws) return { at, by, looksFor, block: null };
    const edit = new DesignEdit(structuredClone(design), NO_IMAGES);
    try {
      draws({
        put: (parent, node, index) => edit.insert(parent, node, index ?? null),
        change: (id, changes) => edit.update(id, changes),
        move: (id, parent, index) => edit.move(id, parent, index ?? null),
        remove: (id) => edit.delete(id),
        name: (values) => edit.setVariables(values),
        ids,
      });
    } catch (error) {
      if (!isRefused) throw error;
      return { at, by, block: null };
    }
    const change = structuredClone(edit.change());
    design = { ...edit.design, revision: design.revision + 1 };
    return { at, by, block: { by, design, change, touched: edit.touchedScreens() } };
  });
}

const box = (style: Node, ...children: Node[]): Node => ({ type: "frame", ...style, children });
const row = (style: Node, ...children: Node[]): Node => box({ alignItems: "center", ...style }, ...children);
const column = (style: Node, ...children: Node[]): Node => box({ flexDirection: "column", ...style }, ...children);
const words = (text: string, style: Node = {}): Node => ({ type: "text", text, ...style });

const INK = "#12262f", QUIET = "#5f7480", SEA = "#0b6e8f", DEEP = "#0a3d52", FOAM = "#eef6f8", SAND = "#fff7ea", CORAL = "#f26a4b";
const phone = (name: string, place: number, look: Node, ...children: Node[]): Node =>
  column({ name, left: place * 470, top: 0, width: 390, height: 844, padding: "60px 24px 28px", gap: 20, background: "#ffffff", ...look }, ...children);
const title = (text: string, color = INK) => words(text, { fontSize: 32, fontWeight: 700, letterSpacing: -0.6, color });
const chip = (text: string, background = FOAM, color = SEA) => row({ padding: "6px 12px", borderRadius: 999, background }, words(text, { fontSize: 13, fontWeight: 600, color }));
const crossing = (from: string, to: string, at: string, mark: Node): Node =>
  row({ gap: 14, padding: 16, borderRadius: 20, background: FOAM },
    box({ width: 44, height: 44, borderRadius: 14, background: `linear-gradient(135deg, ${SEA}, ${DEEP})` }),
    column({ gap: 3, flexGrow: 1 }, words(from, { fontSize: 16, fontWeight: 600, color: INK }), words(to, { fontSize: 13, color: QUIET })),
    column({ gap: 6, alignItems: "flex-end" }, words(at, { fontSize: 16, fontWeight: 700, color: INK }), mark));
const button = (text: string, background = SEA): Node =>
  row({ height: 54, borderRadius: 27, justifyContent: "center", background }, words(text, { fontSize: 17, fontWeight: 600, color: "#ffffff" }));
const tabs = (): Node => row({ height: 60, borderRadius: 30, padding: "0 26px", justifyContent: "space-between", background: DEEP },
  ...["Today", "Times", "Tickets", "Map"].map((name, place) => words(name, { fontSize: 13, fontWeight: 600, color: place ? "#8fb6c4" : "#ffffff" })));

const emptyDesign = (id: string, botId: string, name: string): Design => ({ v: 1, id, botId, name, revision: 0, createdAt: 0, updatedAt: 0, screens: [], nodes: {} });

const timetableRows = () => [["06:40", "Old harbour", "On time"], ["07:15", "Lighthouse", "On time"], ["07:50", "Seal bay", "8 min late"], ["08:30", "Old harbour", "On time"], ["09:05", "Lighthouse", "Full"], ["09:40", "Pine island", "On time"]]
  .map(([at, to, mark]) => row({ gap: 16, padding: "12px 0", borderBottom: "1px solid #e3edf0" },
    words(at!, { fontSize: 18, fontWeight: 700, color: INK, width: 60 }),
    words(to!, { fontSize: 16, color: INK, flexGrow: 1 }),
    mark === "On time" ? chip(mark) : chip(mark!, "#fdeae5", CORAL)));

export const ferryJob = (id: string, botId: string): DesignJob => ({
  name: "ferry",
  design: emptyDesign(id, botId, "Ferry app"),
  steps: [
    { waits: 0, draws: ({ put, ids }) => {
      ids.today = put("canvas", phone("Today", 0, {}));
      ids.times = put("canvas", phone("Timetable", 1, {}));
      ids.ticket = put("canvas", phone("Ticket", 2, { background: DEEP }));
      ids.map = put("canvas", phone("Map", 3, { background: "#d7ebf0" }));
      ids.alerts = put("canvas", phone("Alerts", 4, { background: SAND }));
    } },
    { waits: 1600, draws: ({ put, ids }) => {
      put(ids.today!, row({ justifyContent: "space-between" }, title("Good morning"), box({ width: 44, height: 44, borderRadius: 22, background: CORAL })));
      ids.hero = put(ids.today!, column({ gap: 10, padding: 24, borderRadius: 28, background: `linear-gradient(150deg, ${SEA}, ${DEEP})` },
        words("Next ferry", { fontSize: 14, color: "#b9d9e4" }),
        words("in 12 minutes", { fontSize: 34, fontWeight: 700, letterSpacing: -0.6, color: "#ffffff" }),
        words("Old harbour, pier 3", { fontSize: 16, color: "#dcedf2" })));
    } },
    { waits: 1300, draws: ({ put, ids }) => {
      ids.list = put(ids.today!, column({ gap: 12 },
        crossing("Old harbour", "24 minutes", "07:15", chip("On time", "#ffffff")),
        crossing("Lighthouse", "41 minutes", "07:50", chip("On time", "#ffffff")),
        crossing("Seal bay", "1 hour 5", "08:30", chip("Full", "#fdeae5", CORAL))));
    } },
    { waits: 5200, draws: ({ put, ids }) => { ids.buy = put(ids.today!, button("Buy a ticket", INK)); ids.tabs = put(ids.today!, tabs()); } },
    { waits: 1700, isRefused: true, draws: ({ put, ids }) => { put(ids.times!, { type: "banner", text: "Winter times" }); } },
    { waits: 1500, draws: ({ put, ids }) => {
      put(ids.times!, title("Timetable"));
      ids.days = put(ids.times!, row({ gap: 8 }, chip("Today", SEA, "#ffffff"), chip("Tomorrow"), chip("Weekend")));
      ids.rows = put(ids.times!, column({}, ...timetableRows()));
    } },
    { waits: 1100, draws: ({ change, ids }) => change(ids.buy!, { background: CORAL }) },
    { waits: 700, draws: ({ put, ids }) => {
      put(ids.ticket!, title("Your ticket", "#ffffff"));
      ids.pass = put(ids.ticket!, column({ gap: 18, padding: 26, borderRadius: 28, background: "#ffffff" },
        row({ justifyContent: "space-between" }, words("Old harbour", { fontSize: 20, fontWeight: 700, color: INK }), chip("Return")),
        box({ height: 210, borderRadius: 18, background: "linear-gradient(160deg, #f8d9a8, #f26a4b)" }),
        row({ justifyContent: "space-between" }, words("Saturday, 07:15", { fontSize: 16, color: INK }), words("Seat 24", { fontSize: 16, fontWeight: 600, color: INK }))));
    } },
    { waits: 600, draws: ({ change, ids }) => change(ids.days!, { gap: 12 }) },
    { waits: 800, draws: ({ put, ids }) => { put(ids.ticket!, words("Show this at pier 3. It works without a connection.", { fontSize: 15, color: "#a9cad6", textAlign: "center" })); } },
    { waits: 2600, looksFor: 2400 },
    { waits: 3300, draws: ({ change, ids }) => { change(ids.pass!, { gap: 22, borderRadius: 32 }); change(ids.hero!, { padding: 28 }); } },
    { waits: 1900, draws: ({ put, ids }) => {
      put(ids.map!, title("Map"));
      put(ids.map!, box({ height: 470, borderRadius: 28, background: "#a9d5e0" },
        box({ position: "absolute", left: 40, top: 60, width: 120, height: 90, borderRadius: 45, background: "#cfe3b4" }),
        box({ position: "absolute", left: 190, top: 210, width: 130, height: 150, borderRadius: 60, background: "#cfe3b4" }),
        box({ position: "absolute", left: 60, top: 330, width: 90, height: 80, borderRadius: 40, background: "#cfe3b4" }),
        ...[[90, 110], [240, 270], [100, 360]].map(([left, top]) => box({ position: "absolute", left: left!, top: top!, width: 22, height: 22, borderRadius: 11, background: CORAL, border: "3px solid #ffffff" }))));
      put(ids.map!, crossing("Lighthouse", "Leaves from pier 2", "07:50", chip("4 boats", "#ffffff")));
      put(ids.alerts!, title("Alerts"));
      for (const [head, line, mark] of [["Seal bay runs late", "Strong wind. Boats leave 8 minutes later until noon.", "Now"], ["New pier 4", "From Monday the Pine island ferry leaves there.", "Monday"], ["Summer pass", "Ten trips for the price of seven.", "Until June"], ["Lost and found", "A blue bag waits at the ticket office.", "Friday"]] as const) {
        put(ids.alerts!, column({ gap: 8, padding: 18, borderRadius: 20, background: "#ffffff" },
          row({ justifyContent: "space-between" }, words(head, { fontSize: 17, fontWeight: 600, color: INK }), chip(mark, SAND, "#a8671b")),
          words(line, { fontSize: 15, lineHeight: 1.4, color: QUIET })));
      }
    } },
    { waits: 1000, draws: ({ change, ids }) => change(ids.tabs!, { background: INK }) },
  ],
});

const section = (name: string, look: Node, ...children: Node[]): Node => column({ name, padding: "72px 96px", gap: 28, ...look }, ...children);
const nav = (): Node => row({ justifyContent: "space-between", padding: "28px 96px" }, words("Tidewater", { fontSize: 24, fontWeight: 700, color: INK }),
  row({ gap: 36 }, ...["Routes", "Tickets", "Visit"].map((name) => words(name, { fontSize: 17, color: QUIET }))));
const place = (name: string, line: string, look: string): Node => column({ gap: 14, flexGrow: 1, flexBasis: 0 },
  box({ height: 240, borderRadius: 24, background: look }), words(name, { fontSize: 24, fontWeight: 700, color: INK }), words(line, { fontSize: 17, lineHeight: 1.45, color: QUIET }));

export const teamJob = (id: string, botId: string): DesignJob => ({
  name: "team",
  design: emptyDesign(id, botId, "Tidewater"),
  steps: [
    { waits: 0, draws: ({ put, ids }) => {
      ids.site = put("canvas", column({ name: "Website", left: 0, top: 0, width: 1280, height: 1500, background: "#ffffff" }));
      ids.home = put("canvas", phone("Home", 0, { left: 2600 }));
      ids.trip = put("canvas", phone("Trip", 0, { left: 3070, background: FOAM }));
      ids.board = put("canvas", column({ name: "Pier sign", left: 2600, top: 1100, width: 860, height: 520, padding: 48, gap: 24, background: DEEP }));
    } },
    { waits: 2100, draws: ({ put, ids }) => { put(ids.site!, nav()); } },
    { waits: 900, by: "helper 1", draws: ({ put, ids }) => {
      put(ids.home!, title("Where to?"));
      ids.search = put(ids.home!, row({ height: 52, padding: "0 18px", borderRadius: 26, background: FOAM }, words("Search a harbour", { fontSize: 16, color: QUIET })));
    } },
    { waits: 400, draws: ({ put, ids }) => {
      ids.headline = put(ids.site!, section("Hero", { background: `linear-gradient(160deg, ${SEA}, ${DEEP})` },
        words("The islands are closer than you think", { fontSize: 68, fontWeight: 700, lineHeight: 1.08, letterSpacing: -1.6, color: "#ffffff" }),
        words("Nine boats, four islands, one ticket that works on all of them.", { fontSize: 22, color: "#cfe6ee" }),
        row({ gap: 16 }, row({ padding: "18px 30px", borderRadius: 30, background: CORAL }, words("Plan a day", { fontSize: 18, fontWeight: 600, color: "#ffffff" })), row({ padding: "18px 30px", borderRadius: 30, border: "1px solid #7fb0c1" }, words("See the boats", { fontSize: 18, fontWeight: 600, color: "#ffffff" })))));
    } },
    { waits: 700, by: "helper 2", draws: ({ put, ids }) => {
      put(ids.board!, words("Pier 3", { fontSize: 84, fontWeight: 700, letterSpacing: -2, color: "#ffffff" }));
      put(ids.board!, words("Old harbour and Lighthouse", { fontSize: 34, color: "#a9cad6" }));
    } },
    { waits: 800, by: "helper 1", draws: ({ put, ids }) => {
      put(ids.home!, column({ gap: 12 }, crossing("Old harbour", "24 minutes", "07:15", chip("On time", "#ffffff")), crossing("Lighthouse", "41 minutes", "07:50", chip("On time", "#ffffff")), crossing("Pine island", "55 minutes", "09:40", chip("New", "#fdeae5", CORAL))));
    } },
    { waits: 600, by: "helper 2", draws: ({ put, ids }) => { ids.times = put(ids.board!, row({ gap: 20 }, ...["07:15", "07:50", "08:30"].map((at) => row({ padding: "20px 28px", borderRadius: 20, background: "#134d64" }, words(at, { fontSize: 40, fontWeight: 700, color: "#ffffff" }))))); } },
    { waits: 1500, draws: ({ put, ids }) => {
      put(ids.site!, section("Islands", {}, words("Pick an island", { fontSize: 44, fontWeight: 700, letterSpacing: -0.8, color: INK }),
        row({ gap: 28, alignItems: "flex-start" }, place("Lighthouse", "A steep path, a small museum and the best view of the bay.", "linear-gradient(160deg, #f8d9a8, #f26a4b)"), place("Seal bay", "Bring binoculars. The seals rest on the north side.", "linear-gradient(160deg, #a9d5e0, #0b6e8f)"), place("Pine island", "Woods, a beach and a bakery that sells out by ten.", "linear-gradient(160deg, #dcebbf, #5d8f4e)"))));
    } },
    { waits: 900, by: "helper 1", draws: ({ put, ids }) => { ids.go = put(ids.home!, button("Find a boat")); put(ids.trip!, title("Lighthouse")); put(ids.trip!, box({ height: 250, borderRadius: 28, background: "linear-gradient(160deg, #f8d9a8, #f26a4b)" })); } },
    { waits: 2200, by: "helper 2", draws: ({ change, ids }) => change(ids.times!, { gap: 28 }) },
    { waits: 300, by: "helper 1", draws: ({ put, ids }) => {
      put(ids.trip!, words("Forty-one minutes on the water, then a short walk up to the light. The last boat back leaves at 18:20.", { fontSize: 17, lineHeight: 1.5, color: QUIET }));
      put(ids.trip!, row({ gap: 10 }, chip("Cafe", "#ffffff"), chip("Museum", "#ffffff"), chip("Steep path", "#ffffff")));
      put(ids.trip!, button("Buy a ticket", CORAL));
    } },
    { waits: 1400, draws: ({ change, ids }) => change(ids.go!, { background: CORAL }) },
    { waits: 5200, draws: ({ put, ids }) => { put(ids.site!, row({ padding: "36px 96px", justifyContent: "space-between", background: FOAM }, words("Tidewater ferries", { fontSize: 17, color: QUIET }), words("Open every day from six", { fontSize: 17, color: QUIET }))); } },
  ],
});

export const changeJob = (before: Design): DesignJob => {
  const named = (name: string) => Object.values(before.nodes).find((node) => node.name === name)!;
  const says = (text: string) => Object.values(before.nodes).find((node) => node.text === text)!;
  const holding = (id: string) => Object.values(before.nodes).find((node) => node.children?.includes(id))!;
  return {
    name: "change",
    design: before,
    steps: [
      { waits: 0, draws: ({ change }) => { change(named("Alerts").id, { background: "#f3f1ff" }); change(says("Alerts").id, { text: "News", color: "#3d2f7a" }); } },
      { waits: 1900, draws: ({ remove, move }) => {
        const gone = holding(holding(says("Lost and found").id).id), first = holding(holding(says("Summer pass").id).id);
        remove(gone.id);
        move(first.id, named("Alerts").id, 1);
      } },
      { waits: 3800, looksFor: 1500 },
      { waits: 2100, draws: ({ put, change }) => {
        change(says("in 12 minutes").id, { text: "in 5 minutes" });
        put(holding(says("in 12 minutes").id).id, row({ gap: 10 }, chip("Pier 3", "#ffffff"), chip("Seats left", CORAL, "#ffffff")));
      } },
      { waits: 900, draws: ({ change }) => change(holding(says("in 12 minutes").id).id, { background: `linear-gradient(150deg, #5b46c9, ${DEEP})` }) },
    ],
  };
};

export const sharedPartsJob = (id: string, botId: string): DesignJob => ({
  name: "shared parts",
  design: emptyDesign(id, botId, "Ferry app"),
  steps: [
    { waits: 0, draws: ({ put, name, ids }) => {
      name({ "--accent": SEA });
      for (const [place, screen] of ["Today", "Tickets", "Map"].entries()) ids[screen] = put("canvas", phone(screen, place, {}, title(screen)));
    } },
    { waits: 1600, draws: ({ put, ids }) => {
      ids.button = put("parts", { ...button("Go on", "var(--accent)"), name: "Button" });
      ids.first = put(ids.Today!, { type: "part", part: "Button" });
      ids.second = put(ids.Tickets!, { type: "part", part: "Button", borderRadius: 12 });
    } },
    { waits: 5000, draws: ({ change, ids }) => change(ids.button!, { height: 72 }) },
    { waits: 5000, draws: ({ name }) => name({ "--accent": CORAL }) },
  ],
});
