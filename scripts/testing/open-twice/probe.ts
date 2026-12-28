export interface Box { left: number; top: number; right: number; bottom: number }
export interface Moved { control: string; px: number; from: Box; to: Box }
export interface Shift { what: string; px: number; inArea: boolean; isTicking: boolean; atMs: number }
export interface Seen { moved: Moved[]; appeared: string[]; vanished: string[]; shifts: Shift[]; wordsBefore: string; wordsAfter: string }

export interface OpenTwiceProbe {
  arm(): void;
  isStill(area: string): boolean;
  watch(area: string): Promise<void>;
  finish(): Seen;
}

export function selfContainedPageProbe(): void {
  const w = window as unknown as { __openTwice?: OpenTwiceProbe };
  if (w.__openTwice) return;
  const CONTROL = "button,a[href],input:not([aria-hidden=true]),select,textarea,summary,[role=button],[role=link],[role=switch],[role=tab],[role=checkbox],[role=radio],[role=slider],[role=combobox],[role=menuitem],[role=option]";
  const NOT_A_ROUNDING_PX = 1;
  interface Source { node: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }
  interface Watched { name: string; first: Box; last: Box; px: number; worst: Box; isLate: boolean }

  const boxOf = (element: Element): Box => { const { left, top, right, bottom } = element.getBoundingClientRect(); return { left, top, right, bottom }; };
  const isShown = (element: Element) => { const { width, height } = element.getBoundingClientRect(); return width > 0 && height > 0 && getComputedStyle(element).visibility !== "hidden"; };
  const apart = (a: Box, b: Box) => Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.right - b.right), Math.abs(a.bottom - b.bottom));
  const CLOCK = /^(\d+\s?(ms|[dhms])\s?)+$/;
  const CLOCK_FOR_MS = 100;
  const shiftOf = (a: DOMRectReadOnly, b: DOMRectReadOnly) => Math.round(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)));
  const innermost = (node: Node | null): Node | null => {
    const only = node instanceof Element && node.childElementCount === 1 ? node.firstElementChild! : null;
    return only && only.textContent === node!.textContent ? innermost(only) : node;
  };
  const keepsAnEdge = (a: DOMRectReadOnly, b: DOMRectReadOnly) => a.y === b.y && Math.min(Math.abs(a.left - b.left), Math.abs(a.right - b.right)) < NOT_A_ROUNDING_PX;
  const words = (element: Element) => ((element as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim();
  const nameOf = (element: Element) => {
    const marked = [...element.attributes].find(({ name, value }) => value && /^data-(panel|settings|voice|storage|row)-/.test(name));
    const role = element.getAttribute("role") ?? element.tagName.toLowerCase();
    const said = element.getAttribute("aria-label") || words(element).slice(0, 60) || element.getAttribute("title") || "";
    return `${role} "${said}"${marked ? ` [${marked.name}=${marked.value}]` : ""}`;
  };
  const describe = (node: Node | null) => {
    const element = node instanceof Element ? node : node?.parentElement;
    if (!element) return "something no longer there";
    const named = element.closest("[data-panel-row],[data-panel-page],[data-settings-block],[data-panel-card],button,[role]") ?? element;
    return `${nameOf(named)}${named === element ? "" : ` > ${element.tagName.toLowerCase()} "${words(element).slice(0, 30)}"`}`;
  };

  let armedAt = 0;
  let areaSelector = "";
  let frame = 0;
  let wordsBefore = "";
  let shifts: Shift[] = [];
  let watched = new Map<Element, Watched>();
  let clocks = new Map<Element, number>();
  const areaNow = () => (areaSelector ? document.querySelector(areaSelector) : null);
  const controls = () => [...(areaNow()?.querySelectorAll(CONTROL) ?? [])].filter(isShown);

  const noteShifts = (entries: PerformanceEntryList) => {
    for (const entry of entries as unknown as Array<PerformanceEntry & { sources: Source[] }>) {
      if (entry.startTime < armedAt) continue;
      const ticks = ({ node, previousRect, currentRect }: Source) => entry.startTime - (clocks.get(innermost(node) as Element) ?? Infinity) > CLOCK_FOR_MS && keepsAnEdge(previousRect, currentRect);
      const stayedInView = entry.sources.filter(({ previousRect, currentRect }) => previousRect.width > 0 && currentRect.width > 0);
      const isTicking = stayedInView.every((one) => ticks(one) || shiftOf(one.previousRect, one.currentRect) === 0);
      for (const { node, previousRect, currentRect } of stayedInView) {
        shifts.push({ what: describe(node), px: shiftOf(previousRect, currentRect), inArea: Boolean(node && areaNow()?.contains(node)), isTicking, atMs: Math.round(entry.startTime - armedAt) });
      }
    }
  };
  const observer = new PerformanceObserver((list) => noteShifts(list.getEntries()));
  observer.observe({ type: "layout-shift", buffered: false });

  const look = () => {
    const now = [...(areaNow()?.querySelectorAll("*") ?? [])].filter((one) => one.childElementCount === 0 && CLOCK.test(one.textContent!.trim()));
    clocks = new Map(now.map((one) => [one, clocks.get(one) ?? performance.now()]));
    for (const element of controls()) {
      const box = boxOf(element);
      const known = watched.get(element);
      if (!known) { watched.set(element, { name: nameOf(element), first: box, last: box, px: 0, worst: box, isLate: true }); continue; }
      const px = apart(known.first, box);
      if (px > known.px) Object.assign(known, { px, worst: box });
      known.last = box;
    }
  };
  const drawn = () => new Promise<void>((resolve) => { requestAnimationFrame(() => setTimeout(resolve)); });
  const everyFrame = () => { look(); frame = requestAnimationFrame(everyFrame); };

  w.__openTwice = {
    arm() {
      cancelAnimationFrame(frame);
      observer.takeRecords();
      [armedAt, areaSelector, wordsBefore, shifts, watched, clocks] = [performance.now(), "", "", [], new Map(), new Map()];
    },
    isStill: (area) => Boolean(document.querySelector(area)) && !document.getAnimations().some((one) => one.playState === "running" && one.effect?.getComputedTiming().iterations !== Infinity),
    async watch(area) {
      await drawn();
      observer.takeRecords();
      shifts = [];
      areaSelector = area;
      wordsBefore = words(areaNow()!);
      for (const element of controls()) { const box = boxOf(element); watched.set(element, { name: nameOf(element), first: box, last: box, px: 0, worst: box, isLate: false }); }
      frame = requestAnimationFrame(everyFrame);
    },
    finish() {
      cancelAnimationFrame(frame);
      noteShifts(observer.takeRecords());
      look();
      const present = new Set<Element>(controls());
      const early = [...watched].filter(([, one]) => !one.isLate), late = [...watched].filter(([element, one]) => one.isLate && present.has(element));
      const moved: Moved[] = [], vanished: string[] = [], redrawn = new Set<Element>();
      for (const [element, one] of early) {
        const twin = present.has(element) ? undefined : late.find(([other, { name }]) => name === one.name && !redrawn.has(other));
        if (twin) redrawn.add(twin[0]);
        else if (!present.has(element)) { vanished.push(one.name); continue; }
        const to = twin && apart(one.first, twin[1].last) > one.px ? twin[1].last : one.worst;
        const px = apart(one.first, to);
        if (px >= NOT_A_ROUNDING_PX) moved.push({ control: one.name, px: Math.round(px), from: one.first, to });
      }
      const area = areaNow();
      return {
        moved: moved.sort((a, b) => b.px - a.px), vanished, shifts,
        appeared: late.filter(([element]) => !redrawn.has(element)).map(([, { name }]) => name),
        wordsBefore, wordsAfter: area ? words(area) : "",
      };
    },
  };
}
