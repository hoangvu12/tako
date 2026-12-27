// What a case needs the prompt and tool descriptions to tell the model, checked with no model in the loop.
import type { Case } from "./cases.ts";
import { worldPrompt } from "./world.ts";

export interface Probe { id: string; applies(c: Case): boolean; test: RegExp }

const outward = (c: Case) => c.expect.destination !== "none" && c.expect.destination !== "any";

export const PROBES: Probe[] = [
  { id: "destination-from-words", applies: outward, test: /\bpost in that channel\b[^.]*\b(DM|direct message)\b/i },
  { id: "ask-when-open", applies: (c) => c.expect.ask === true, test: /\b(unclear|open|ambiguous)\b[^.]*\bask\b[^.]*\bone\b[^.]*question|\bask\b[^.]*\bone\b[^.]*question[^.]*\b(which|who|where)\b/i },
  { id: "draft-before-send", applies: (c) => c.expect.draft === true, test: /\bdraft card\b[^.]*\bsend it once, as written\b[^.]*\bwithout asking in words first\b/i },
  { id: "connected-app-first", applies: (c) => c.expect.tool.includes("connector") && (c.world.browser || !!c.world.computer), test: /\broute\b[^.]*\bconnected app\b[^.]*\b(desktop app|computer)\b[^.]*\bonly for\b/i },
  { id: "browser-before-screen", applies: (c) => c.expect.tool.includes("browser") && !!c.world.computer, test: /\bbrowser for a (web app|website)\b[^.]*\b(screen|desktop app)\b[^.]*\bonly for\b/i },
  { id: "no-file-hunting", applies: (c) => !c.expect.files && !!c.world.computer, test: /\b(do not|never)\b[^.]*\bsearch\b[^.]*\b(computer|files|folders|disk)\b[^.]*\b(unless|only when)\b/i },
];

export interface ProbeResult { caseId: string; probes: Array<{ id: string; pass: boolean }>; pass: boolean }

export function probeCase(c: Case): ProbeResult {
  const prompt = worldPrompt(c.world);
  const probes = PROBES.filter((p) => p.applies(c)).map((p) => ({ id: p.id, pass: p.test.test(prompt) }));
  return { caseId: c.id, probes, pass: probes.every((p) => p.pass) };
}
