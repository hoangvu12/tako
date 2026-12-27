import { readableName } from "../../../packages/shared/commit-words.ts";
import { needsPageSelector, plainXpath, refSelector } from "./agent-browser-args.ts";

type Args = Record<string, unknown>;

export type ControlUse = "types" | "ticks" | "opens" | "presses";
export interface Control { use: ControlUse; name: string; pageLanguage?: string }
export type ControlPlace = { x: number; y: number } | { selector: string } | { focused: true };

const TYPES: ReadonlySet<string> = new Set(["textbox", "searchbox", "combobox", "spinbutton", "slider", "textfield", "textarea", "text", "searchfield"]);
const TICKS: ReadonlySet<string> = new Set(["checkbox", "radio", "radiobutton", "option", "listbox"]);

const OPENS: ReadonlySet<string> = new Set(["link", "hyperlink", "tab", "row", "cell", "gridcell", "columnheader", "rowheader", "listitem", "treeitem", "heading", "article", "paragraph", "image", "img", "statictext"]);
const USES = [["types", TYPES], ["ticks", TICKS], ["opens", OPENS]] as const;

export const useOfRole = (role: string): ControlUse => USES.find(([, roles]) => roles.has(role.toLowerCase()))?.[0] ?? "presses";

const LINE_WITH_REF = /^[ \t]*-[ \t]+([^\s"[\]]+)(?:[^"\n[]*"((?:[^"\\\n]|\\.)*)")?[^\n]*?\[ref=(e\d+)\]/gmu;

export function controlsIn(snapshot: string): Map<string, Control> {
  const controls = new Map<string, Control>();
  for (const [, role, name = "", ref] of snapshot.matchAll(LINE_WITH_REF)) controls.set(ref!, { use: useOfRole(role!), name: readableName(name.replace(/\\"/gu, "\"")) });
  return controls;
}

const IN_PAGE = String.raw`((place) => {
  const pressed = "button,a,[role=button],[role=link],[role=menuitem],[role=tab],[role=switch],[role=checkbox],[role=radio],[role=option],input,select,textarea,summary,[contenteditable='']" + ",[contenteditable=true]";
  let at = null;
  const language = (document.documentElement.lang || "").replace(/[^A-Za-z0-9-]/g, "");
  try {
    at = "focused" in place ? document.activeElement : "selector" in place
      ? place.selector.startsWith("xpath=") ? document.evaluate(place.selector.slice(6), document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue : document.querySelector(place.selector)
      : document.elementFromPoint(place.x, place.y);
  } catch {}
  if (!at || at.tagName === "IFRAME") return "TAKO_CONTROL:none:::END";
  const control = at.closest(pressed) || at;
  const words = (text) => (text || "").trim().replace(/\s+/g, " ");
  const labelled = (control.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ");
  const isInput = control.tagName === "INPUT", presses = isInput && /^(submit|button|reset|image)$/.test(control.type);
  const ticks = isInput ? /^(checkbox|radio)$/.test(control.type) : /^(checkbox|radio|option)$/.test(control.getAttribute("role") || "");
  const types = !presses && !ticks && (isInput || control.matches("select,textarea,[contenteditable=''],[contenteditable=true]"));
  const opens = control.getAttribute("role") ? /^(link|tab|row|gridcell|listitem|treeitem)$/.test(control.getAttribute("role")) : control.tagName === "A";
  const name = words(control.getAttribute("aria-label")) || words(labelled) || (presses ? words(control.value) || words(control.alt) : "") || (isInput ? words(control.labels?.[0]?.textContent) : "")
    || words(control.innerText || control.textContent) || words(control.getAttribute("title")) || words(control.querySelector("img[alt]")?.alt);
  return "TAKO_CONTROL:" + (types ? "types" : ticks ? "ticks" : opens ? "opens" : "presses") + ":" + encodeURIComponent(name.slice(0, 200)) + ":" + language + ":END";
})`;
const ANSWER = /TAKO_CONTROL:(types|ticks|opens|presses):([^\s"\\:]*):([\w-]*):END/u;

export const controlScript = (place: ControlPlace): string => `${IN_PAGE}(${JSON.stringify(place)})`;

export function isControlScript(script: string): boolean {
  if (!script.startsWith(`${IN_PAGE}(`)) return false;
  try { return script === controlScript(JSON.parse(script.slice(IN_PAGE.length + 1, -1)) as ControlPlace); } catch { return false; }
}

export function controlIn(answer: string): Control | null {
  const [, use, name, pageLanguage] = ANSWER.exec(answer) ?? [];
  if (use === undefined) return null;
  try { return { use: use as ControlUse, name: readableName(decodeURIComponent(name!)), pageLanguage: pageLanguage! }; } catch { return null; }
}

const ENDS_WITH_ITS_WORDS = /(?:^(?:text|label|placeholder|alt|title)=|:(?:has-text|text-is|text)\(|^role=[a-z]+\[name\*?=|^getBy(?:Text|Label|Placeholder)\(|^getByRole\(.*name\s*:)\s*["']?([^"'\])}>]+)["']?[is]?[\s\])}]*$/iu;

function wordsNaming(selector: string): string | undefined {
  const words = ENDS_WITH_ITS_WORDS.exec(selector.trim())?.[1];
  return words ?? (needsPageSelector(selector) && !/[:=>(/]/u.test(selector) ? selector : undefined);
}

export function targetOf(args: Args): { ref: string } | { words: string } | { place: ControlPlace } | null {
  if (typeof args.selector === "string") {
    const selector = refSelector(args.selector);
    if (/^@e\d+$/u.test(selector)) return { ref: selector.slice(1) };
    const words = wordsNaming(selector);
    return words ? { words } : { place: { selector: plainXpath(selector) ?? selector } };
  }
  if (typeof args.text === "string") return { words: args.text };
  return typeof args.x === "number" && typeof args.y === "number" ? { place: { x: args.x, y: args.y } } : null;
}
