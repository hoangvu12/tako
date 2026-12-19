// The paused cloud's screen as it ships, every state. Query: ?kind=ended|payment|trial&theme=light|dark
import { createRoot } from "react-dom/client";
import type { HomeView } from "../../electron/home-window.mjs";
import { HomeScreen } from "../components/HomeScreen";
import type { PausedKind } from "../lib/paused-cloud";
import { applySkin, THEME_SKINS } from "../lib/skins";
import "../font-faces.css";
import "../styles.css";
import "../styles/motion.css";

const query = new URLSearchParams(location.search);
const kind = (query.get("kind") ?? "ended") as PausedKind;
const deleteAt = kind === "payment" ? Date.UTC(2026, 11, 31, 9) : Date.UTC(2026, 11, 8, 9);
const view: HomeView = kind === "ended" ? { screen: "ended", name: "My Cloud", deleteAt, removable: true, tier: "pro" }
  : { screen: "payment", name: "My Cloud", deleteAt, ...(kind === "trial" ? { trial: true as const } : {}) };
const bridge = { state: async () => view, onState: () => () => {}, retry: async () => view, signIn: async () => {}, repair: async () => {},
  remove: async () => "failed" as const, buyBack: async () => "opened" };

applySkin(query.get("theme") === "dark" ? THEME_SKINS.dark : THEME_SKINS.light);
createRoot(document.getElementById("root")!).render(<HomeScreen bridge={bridge} manage={async () => {}} />);
