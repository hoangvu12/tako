import { z } from "zod";

import { BUSY } from "./cdp/settle.ts";

export type WatchAsk =
  | { do: "watch" }
  | { do: "before" }
  | { do: "after"; waitMs: number; pending?: PendingRequest[] };

export interface PendingRequest { url: string; at: number; isAnswered: boolean }

const TEXT = z.string(), TEXTS = z.array(TEXT);
const CHANGES = z.object({
  appeared: TEXTS, gone: TEXTS, changed: z.array(z.tuple([TEXT, TEXT])), states: TEXTS,
  controls: z.array(z.object({ role: TEXT.regex(/^[\w-]+$/u), name: TEXT, place: z.number(), sameName: z.number() })),
});
export const PAGE_BEFORE = z.object({ url: TEXT, page: z.number(), text: TEXT, isAsBeforeLastStep: z.boolean() });
export const PAGE_AFTER = z.object({
  url: TEXT, title: TEXT, page: z.number(), text: TEXT.optional(), answered: z.boolean(), isWaiting: z.boolean(), loads: z.boolean(),
  byStep: CHANGES, maybe: CHANGES, byItself: TEXTS,
});
export type PageChanges = z.infer<typeof CHANGES>;
export type NewControl = PageChanges["controls"][number];
export type PageBefore = z.infer<typeof PAGE_BEFORE>;
export type PageAfter = z.infer<typeof PAGE_AFTER>;

const WATCH = String.raw`(ask) => {
  const NAME = "__takoPageWatch";
  const start = () => {
    const NEAR_MS = 50, ANSWER_MS = 500, WATCHED_MS = 1200, BURST_MS = 250, LINGER_MS = 150, SELF_MOVED_MS = 1100, KEPT = 60, CHARS = 500;
    const CONTROL = "a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=''],[contenteditable=true],[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=option],[role=combobox],[role=textbox],[role=searchbox],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=treeitem]";
    const INPUTS = { checkbox: "checkbox", radio: "radio", button: "button", submit: "button", reset: "button", image: "button", range: "slider", search: "searchbox", number: "spinbutton" };
    const TAGS = { A: "link", BUTTON: "button", SELECT: "combobox", TEXTAREA: "textbox", SUMMARY: "button" };
    const PICTURES = "img,svg,canvas,video", FIELDS = "input,textarea,select", LOOKS = ["class", "style", "src"], ATTRIBUTES = [...LOOKS, "hidden", "disabled", "open", "inert", "aria-hidden", "aria-expanded", "aria-selected", "aria-checked", "aria-pressed", "aria-current", "aria-disabled", "aria-busy"];
    const WAITING = /(?:\.\.\.|…)$|^(?:loading|please wait|saving|sending|adding|working|processing|searching)$/i;
    const now = () => performance.now();
    const parentGetter = Object.getOwnPropertyDescriptor(Node.prototype, "parentElement").get, parentOf = (node) => parentGetter.call(node);
    const slotGetter = Object.getOwnPropertyDescriptor(Element.prototype, "assignedSlot").get, slotOf = (element) => slotGetter.call(element);
    const hostOf = (node) => node.nodeType === 11 ? node.host : null;
    const words = (text) => String(text || "").replace(/\s+/g, " ").trim();
    const since = now();
    const rhythms = new WeakMap(), places = new WeakMap(), watched = new WeakSet(), restless = new WeakSet(), movers = new WeakSet();
    const paths = new Set(), ended = new Map();
    let log = [], doubts = [], requests = [], marks = new WeakMap(), marked = [];
    let step = null, inputAt = -Infinity, inInput = false, wake = null;

    const pathOf = (url) => { try { const at = new URL(url, location.href); return at.origin + at.pathname; } catch { return url; } };
    const isOfStep = (path, startedAt) => startedAt - step.at <= 100 || !step.paths.has(path);
    const hear = (entries) => {
      for (const { name, startTime, responseEnd, initiatorType } of entries) {
        if (initiatorType !== "fetch" && initiatorType !== "xmlhttprequest") continue;
        const path = pathOf(name);
        if (step && startTime >= step.at && isOfStep(path, startTime)) { requests.push({ from: responseEnd - 50, to: responseEnd + ANSWER_MS }); ended.set(path, (ended.get(path) || 0) + 1); }
        else paths.add(path);
      }
    };
    const stillOpen = (pending) => {
      const over = new Map(ended);
      return pending.filter(({ url, at, isAnswered }) => {
        const path = pathOf(url), count = over.get(path) || 0;
        if (!isOfStep(path, at - performance.timeOrigin)) return false;
        over.set(path, count - 1);
        if (isAnswered && count <= 0) requests.push({ from: at - performance.timeOrigin, to: now() });
        return count <= 0;
      }).length > 0;
    };
    const timeline = new PerformanceObserver((list) => { hear(list.getEntries()); if (wake) wake(); });
    timeline.observe({ type: "resource", buffered: true });

    const onInput = (event) => {
      if (!event.isTrusted && event.type !== "input" && event.type !== "change") return;
      inInput = true;
      inputAt = now();
      scheduler.postTask(() => { inInput = false; inputAt = now(); }, { priority: "user-blocking" });
      if (event.type === "pointerdown" && step && !step.isPressed) { step.isPressed = true; step.before = read(); }
      if (!step || step.isSeen || !/^(?:pointermove|pointerdown|mousedown|keydown|input|change)$/.test(event.type)) return;
      const target = event.composedPath()[0];
      step.isSeen = true;
      step.pressed = (target.closest && target.closest(CONTROL)) || target;
      step.at = inputAt;
      step.scroll = scrolled();
      step.isBlind = Boolean(target.closest && target.closest("iframe,canvas,video,embed,object"));
    };

    const shape = (node) => node.nodeName + "." + (typeof node.className === "string" ? node.className : "");
    const rhythm = (element, kind) => {
      let kinds = rhythms.get(element);
      if (!kinds) rhythms.set(element, kinds = new Map());
      let found = kinds.get(kind);
      if (!found) kinds.set(kind, found = { times: 0, first: 0, last: -Infinity, owesUndo: false });
      return found;
    };
    const keepsMoving = ({ times, first, last }, at) => times >= 2 && at - last <= 2 * (last - first) / (times - 1) + 500;
    const isRestless = (element) => { for (let at = element; at; at = parentOf(at)) if (restless.has(at)) return true; return false; };
    const isAfterRequest = (at) => requests.some(({ from, to }) => at >= from && at <= to);
    const judge = ({ at, isInInput, isNearInput }, beat, element) => {
      if (isInInput) return "step";
      if (keepsMoving(beat, at) || isRestless(element)) return isAfterRequest(at) ? "maybe" : "itself";
      if (isNearInput || isAfterRequest(at)) return "step";
      return step && at >= step.at && at <= step.until && beat.times === 0 && step.at - since >= WATCHED_MS ? "step" : "maybe";
    };
    const RANK = { step: 3, maybe: 2, itself: 1 };
    const mark = (node, kind, verdict) => {
      let kinds = marks.get(node);
      if (!kinds) { marks.set(node, kinds = {}); marked.push(node); }
      if (!kinds[kind] || RANK[verdict] > RANK[kinds[kind]]) kinds[kind] = verdict;
    };
    const elementOf = (node) => node.nodeType === 1 ? node : hostOf(node) || parentOf(node) || node.documentElement || document.documentElement;
    const sort = () => {
      hear(timeline.takeRecords());
      const entries = log;
      log = [];
      for (const entry of entries) {
        const { record } = entry, element = elementOf(record.target);
        const hits = record.type === "attributes" ? [[element, "attribute", "@" + record.attributeName]]
          : record.type === "characterData" ? [[element, "text", "#text"]]
          : [...record.addedNodes, ...record.removedNodes].flatMap((node) => node.nodeType === 3 ? [[element, "text", "#text"]] : node.nodeType === 1 ? [[node, "moved", shape(node)]] : []);
        if (record.type === "childList") for (const node of record.removedNodes) places.set(node, element);
        noteLook(entry, element);
        const verdicts = new Map();
        for (const [node, kind, key] of hits) {
          let verdict = verdicts.get(key);
          if (!verdict) {
            const beat = rhythm(element, key);
            verdicts.set(key, verdict = judge(entry, beat, element));
            if (step && entry.at >= step.armed && verdict !== "step" && !isAfterRequest(entry.at)) doubts.push({ at: entry.at, verdict, beat, was: { ...beat }, nodes: hits.filter((hit) => hit[2] === key) });
            if (verdict === "step") beat.owesUndo = true;
            else if (beat.owesUndo) { beat.owesUndo = false; beat.last = entry.at; }
            else if (entry.at - beat.last > BURST_MS) { if (!beat.times) beat.first = entry.at; beat.times++; beat.last = entry.at; }
          }
          if (kind === "moved" && verdict === "itself") restless.add(node);
          if (step && entry.at >= step.armed) mark(node, kind, verdict);
        }
      }
      settleDoubts();
    };
    const movesByItself = (element, at) => { if (at - inputAt > SELF_MOVED_MS) movers.add(element); return movers.has(element); };
    const isFocusMark = (target) => target.contains(step.pressed) || target.matches(FIELDS) || target.querySelector(FIELDS);
    const noteLook = ({ record, at, isNearInput, isInInput }, element) => {
      const { type, target, attributeName, oldValue, addedNodes } = record;
      if (type === "characterData" || (type === "attributes" && !LOOKS.includes(attributeName)) || movesByItself(element, at)) return;
      if (!step || !step.pressed || at < step.at || !(isInInput || isNearInput || isAfterRequest(at)) || step.pressed.contains(target)) return;
      if (type === "childList") step.pictures.push(...[...addedNodes].filter((node) => node.nodeType === 1 && (node.matches(PICTURES) || node.querySelector(PICTURES))));
      else if (!(attributeName === "class" && isFocusMark(target)) && !step.looks.some((look) => look.target === target && look.attributeName === attributeName)) step.looks.push({ target, attributeName, oldValue });
    };
    const looksDifferent = () => step.hasScrolledInside || step.pictures.some((node) => node.isConnected && !movers.has(parentOf(node)))
      || step.looks.some(({ target, attributeName, oldValue }) => target.isConnected && !movers.has(target) && target.getAttribute(attributeName) !== oldValue);
    const onScroll = ({ target }) => {
      if (target.nodeType === 9 || movesByItself(target, now())) return;
      if (step && step.pressed && now() - inputAt <= 2 * NEAR_MS) step.hasScrolledInside = true;
    };
    const drawingOf = (canvas) => {
      try {
        const small = new OffscreenCanvas(32, 32).getContext("2d");
        small.drawImage(canvas, 0, 0, 32, 32);
        const { data } = small.getImageData(0, 0, 32, 32);
        return data.some(Boolean) ? data.join() : null;
      } catch { return null; }
    };
    const drawings = () => new Map([...document.querySelectorAll("canvas")].filter((canvas) => canvas.clientWidth >= 200 && canvas.clientHeight >= 100 && canvas.checkVisibility()).map((canvas) => [canvas, drawingOf(canvas)]));
    const liesOver = (element, canvas) => {
      const [one] = element.getClientRects(), [other] = canvas.getClientRects();
      return one && one.left < other.right && one.right > other.left && one.top < other.bottom && one.bottom > other.top;
    };
    const mayHaveDrawn = () => [...drawings()].some(([canvas, drawn]) => liesOver(step.pressed, canvas) && (drawn === null || drawn !== step.drawn.get(canvas)));
    const settleDoubts = () => {
      doubts = doubts.filter(({ at, verdict, beat, was, nodes }) => {
        if (!isAfterRequest(at)) return true;
        if (verdict === "maybe") Object.assign(beat, was, { owesUndo: true });
        for (const [node, kind] of nodes) mark(node, kind, verdict === "maybe" ? "step" : "maybe");
        return false;
      });
    };
    const observer = new MutationObserver((records) => {
      const at = now();
      for (const record of records) log.push({ record, at, isInInput: inInput, isNearInput: at - inputAt <= NEAR_MS });
      if (log.length > 5000) sort();
      if (wake) wake();
    });
    const watch = (root) => {
      if (watched.has(root)) return;
      watched.add(root);
      observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true, attributeFilter: ATTRIBUTES });
      root.addEventListener("scroll", onScroll, { capture: true, passive: true });
      if (root.nodeType !== 9) return;
      for (const type of ["pointermove", "pointerdown", "mousedown", "pointerup", "mouseup", "click", "keydown", "keyup", "input", "change", "submit"]) root.defaultView.addEventListener(type, onInput, { capture: true, passive: true });
    };

    const scrolled = () => { const at = document.scrollingElement; return at ? at.scrollTop + at.scrollLeft : 0; };
    const focused = () => { let at = document.activeElement; while (at && at.shadowRoot && at.shadowRoot.activeElement) at = at.shadowRoot.activeElement; return at; };
    const editable = (element) => Boolean(element && (element.isContentEditable || element.matches("input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset]),textarea,select")));
    const roleOf = (element) => words(element.getAttribute("role")).split(" ")[0] || (element.tagName === "INPUT" ? INPUTS[element.type] || "textbox" : TAGS[element.tagName] || "textbox");
    const shownText = (element) => element.innerText === undefined ? element.textContent : element.innerText;
    const nameOf = (element, textOf = shownText) => {
      const by = element.getAttribute("aria-labelledby");
      const image = () => element.querySelector("img[alt]");
      return words(element.getAttribute("aria-label")) || (by ? words(by.split(/\s+/).map((id) => { const at = element.ownerDocument.getElementById(id); return at ? at.textContent : ""; }).join(" ")) : "")
        || (/^(?:INPUT|SELECT|TEXTAREA)$/.test(element.tagName) && element.labels && element.labels.length ? words([...element.labels].map((label) => label.textContent).join(" ")) : "")
        || (/^(?:button|submit|reset)$/.test(element.type) && element.tagName === "INPUT" ? words(element.value) : "")
        || (/^(?:INPUT|SELECT|TEXTAREA)$/.test(element.tagName) ? "" : words(textOf(element)))
        || (image() ? words(image().alt) : "") || words(element.getAttribute("placeholder")) || words(element.getAttribute("title"));
    };
    const stateOf = (element) => {
      const aria = (name) => element.getAttribute("aria-" + name);
      const ticks = element.tagName === "INPUT" && /^(?:checkbox|radio)$/.test(element.type);
      const holds = /^(?:SELECT|TEXTAREA)$/.test(element.tagName) || (element.tagName === "INPUT" && !ticks && !/^(?:range|button|submit|reset|image)$/.test(element.type));
      return [ticks ? String(element.checked) : aria("checked") || aria("pressed") || aria("selected") || aria("current") || "",
        element.tagName === "SUMMARY" && element.parentElement ? String(element.parentElement.open === true) : aria("expanded") || "",
        String(element.disabled === true || aria("disabled") === "true"), holds ? element.value : ""];
    };
    const said = (element, before, after) => {
      const who = roleOf(element) + " " + JSON.stringify(nameOf(element).slice(0, 80)), on = (value) => value !== "" && value !== "false";
      if (before[3] !== after[3]) return who + (after[3] === "" ? " is empty now" : element.tagName === "SELECT" ? " is now " + JSON.stringify(words(element.selectedOptions[0] && element.selectedOptions[0].textContent).slice(0, 80)) : " is filled now");
      if (before[0] !== after[0]) return who + (on(after[0]) ? " is on now" : " is off now");
      if (before[1] !== after[1]) return who + (on(after[1]) ? " is open now" : " is closed now");
      return who + (after[2] === "true" ? " cannot be used now" : " can be used now");
    };

    const read = () => {
      const texts = new Map(), controls = new Map(), canAct = new Set(), showsBusy = new Set();
      let isBusy = false;
      const collect = (root) => { for (const element of root.querySelectorAll(CONTROL)) canAct.add(element); for (const element of root.querySelectorAll(BUSY)) showsBusy.add(element); };
      const add = (unit, text) => { const parts = texts.get(unit); if (parts) parts.push(text); else texts.set(unit, [text]); };
      const visit = (node, unit, isShown) => {
        if (node.nodeType === 3) { if (isShown && /\S/.test(node.data)) add(unit, node.data); else if (texts.has(unit)) add(unit, " "); return; }
        if (node.nodeType !== 1) return;
        const { display, visibility, opacity } = getComputedStyle(node);
        if (display === "none" || opacity === "0") return;
        const shown = visibility === "visible", isControl = canAct.has(node);
        if (shown && isControl) controls.set(node, stateOf(node));
        if (shown && showsBusy.has(node)) isBusy = true;
        if (/^(?:SELECT|TEXTAREA|SCRIPT|STYLE)$/.test(node.tagName)) return;
        const own = isControl || (display !== "inline" && display !== "contents") ? node : unit;
        if (node.tagName === "IFRAME") { const inner = node.contentDocument; if (inner && inner.body) { watch(inner); collect(inner); visit(inner.body, inner.body, true); } return; }
        if (node.shadowRoot) { watch(node.shadowRoot); collect(node.shadowRoot); for (const child of node.shadowRoot.childNodes) visit(child, own, shown); return; }
        const slotted = node.tagName === "SLOT" ? node.assignedNodes() : [];
        const isClosed = node.tagName === "DETAILS" && !node.open;
        for (const child of slotted.length ? slotted : node.childNodes) if (!isClosed || child.nodeName === "SUMMARY") visit(child, own, shown);
      };
      collect(document);
      if (document.body) visit(document.body, document.body, true);
      for (const [unit, parts] of texts) { const text = words(parts.join("")); if (text) texts.set(unit, text); else texts.delete(unit); }
      return { url: location.href, title: document.title, texts, controls, isBusy, focus: focused() };
    };

    const whyShown = (element) => {
      const passed = new Set();
      for (let at = element; at && !passed.has(at); at = slotOf(at) || parentOf(at) || places.get(at) || hostOf(at.getRootNode())) {
        passed.add(at);
        const kinds = marks.get(at) || {}, verdicts = [kinds.moved, kinds.attribute].filter(Boolean);
        if (verdicts.length) return verdicts.sort((a, b) => RANK[b] - RANK[a])[0];
      }
      return "step";
    };
    const whyText = (unit) => {
      let found = null;
      for (const node of marked) {
        const verdict = (node === unit || unit.contains(node)) && (marks.get(node).text || marks.get(node).moved);
        if (verdict && (!found || RANK[verdict] > RANK[found])) found = verdict;
      }
      return found || whyShown(unit);
    };
    const empty = () => ({ appeared: [], gone: [], changed: [], controls: [], states: [] });
    const isEmpty = (changes) => Object.values(changes).every((list) => !list.length);
    const compare = (before, after) => {
      const out = { step: empty(), maybe: empty(), itself: empty() };
      const fresh = [], gone = [];
      for (const [unit, text] of after.texts) {
        const old = before.texts.get(unit);
        if (old === undefined) fresh.push([unit, text]);
        else if (old !== text) out[whyText(unit)].changed.push([old, text]);
      }
      for (const [unit, text] of before.texts) if (!after.texts.has(unit)) gone.push([unit, text]);
      const pair = (list, others, same) => { const at = others.findIndex((other) => same(list, other)); if (at < 0) return false; others.splice(at, 1); return true; };
      const isNews = fresh.length && gone.length && fresh.length * gone.length < 250000 ? fresh.filter((one) => !pair(one, gone, (a, b) => a[1] === b[1])) : fresh;
      for (const [unit, text] of isNews) out[whyShown(unit)].appeared.push([unit, text]);
      for (const [unit, text] of gone) out[whyShown(unit)].gone.push(text);
      const added = [...after.controls.keys()].filter((element) => !before.controls.has(element)), lost = [...before.controls.keys()].filter((element) => !after.controls.has(element));
      const lostNames = lost.length && added.length ? lost.map(quickKey) : [];
      for (const element of added) {
        if (lostNames.length && pair(quickKey(element), lostNames, (a, b) => a === b)) continue;
        out[whyShown(element)].controls.push(element);
      }
      for (const [element, state] of after.controls) {
        const old = before.controls.get(element);
        if (!old || old.every((value, at) => value === state[at])) continue;
        const kinds = marks.get(element), verdict = kinds && kinds.attribute && old[3] === state[3] ? kinds.attribute : "step";
        out[verdict].states.push([element, said(element, old, state)]);
      }
      if (before.title !== after.title) { const title = document.querySelector("title"); out[title ? whyText(title) : "step"].states.push([null, "the page's title is " + JSON.stringify(words(after.title).slice(0, 200)) + " now"]); }
      const kept = [...after.texts.keys()].filter((unit) => before.texts.has(unit)), were = [...before.texts.keys()].filter((unit) => after.texts.has(unit)), at = kept.findIndex((unit, index) => unit !== were[index]);
      if (at >= 0) out[whyShown(kept[at])].states.push([null, "the order of the page's parts changed"]);
      return out;
    };
    const quickKey = (element) => roleOf(element) + " " + nameOf(element, (at) => at.textContent).replace(/\s/g, "");
    const told = (changes, controls) => {
      const named = new Set(changes.controls), alike = new Map();
      const roles = new Set(changes.controls.map(roleOf));
      if (named.size) for (const element of controls.keys()) if (roles.has(roleOf(element))) { const key = quickKey(element), same = alike.get(key); if (same) same.push(element); else alike.set(key, [element]); }
      return {
        appeared: changes.appeared.filter(([unit]) => !named.has(unit)).map(([, text]) => text.slice(0, CHARS)).slice(0, KEPT),
        gone: changes.gone.map((text) => text.slice(0, CHARS)).slice(0, KEPT),
        changed: changes.changed.map(([from, to]) => [from.slice(0, CHARS), to.slice(0, CHARS)]).slice(0, KEPT),
        controls: changes.controls.slice(0, KEPT).map((element) => { const same = alike.get(quickKey(element)); return { role: roleOf(element), name: nameOf(element).slice(0, 200), place: same.indexOf(element), sameName: same.length }; }),
        states: changes.states.map(([, text]) => text).slice(0, KEPT),
      };
    };
    const route = (url) => url.replace(/#(?![!/]).*$/, "");
    const see = () => {
      sort();
      const after = read(), out = compare(step.before, after), mine = out.step;
      const moved = route(after.url) !== route(step.before.url);
      if (after.focus !== step.before.focus && editable(after.focus)) mine.states.push([null, "the cursor is in " + roleOf(after.focus) + " " + JSON.stringify(nameOf(after.focus).slice(0, 80)) + " now"]);
      if (step.isSeen && Math.abs(scrolled() - step.scroll) > 3) mine.states.push([null, "the page scrolled"]);
      const showsWaiting = [...mine.appeared.map(([, text]) => text), ...mine.changed.map(([, text]) => text)];
      const isWaiting = (after.isBusy && !step.before.isBusy) || (moved && isEmpty(mine))
        || (!isEmpty(mine) && !mine.gone.length && !mine.controls.length && showsWaiting.every((text) => WAITING.test(text)) && mine.states.every(([element, text]) => element && text.endsWith("cannot be used now")));
      return { after, out, isWaiting, answered: (moved || !isEmpty(mine)) && !isWaiting };
    };
    const pause = (ms) => new Promise((done) => { const timer = setTimeout(finish, ms); function finish() { clearTimeout(timer); wake = null; done(); } wake = finish; });
    const rest = (ms) => new Promise((done) => setTimeout(done, ms));

    watch(document);
    return {
      page: { read, nameOf, roleOf, stateOf, words, scrolled },
      before() {
        sort();
        const shown = read();
        let isAsBeforeLastStep = false;
        if (step && step.isSeen && !step.isBlind && !step.hasChanged && (!step.loads || requests.length) && step.before.url === shown.url && !looksDifferent() && !mayHaveDrawn()) { const { step: mine, maybe } = compare(step.before, shown); isAsBeforeLastStep = isEmpty(mine) && isEmpty(maybe); }
        const armed = now();
        step = { armed, at: armed, until: Infinity, isSeen: false, isPressed: false, isBlind: false, hasChanged: false, loads: false, scroll: scrolled(), before: shown, paths: new Set(paths), pressed: null, looks: [], pictures: [], drawn: drawings(), hasScrolledInside: false };
        marks = new WeakMap(); marked = []; requests = []; doubts = []; ended.clear();
        return { url: shown.url, page: performance.timeOrigin, text: [...shown.texts.values()].join("\n").slice(0, 200000), isAsBeforeLastStep };
      },
      async after({ waitMs, pending }) {
        const page = { url: location.href, title: document.title, page: performance.timeOrigin };
        if (!step) return { ...page, text: [...read().texts.values()].join("\n").slice(0, 200000), answered: true, isWaiting: false, loads: false, byStep: empty(), maybe: empty(), byItself: [] };
        const loads = Boolean(pending && stillOpen(pending));
        step.loads = loads;
        const end = now() + (pending && !loads ? 0 : waitMs);
        step.until = Infinity;
        let seen, isFirst = true;
        for (;;) {
          const began = now();
          seen = see();
          if (seen.answered || now() >= end) break;
          const cost = now() - began;
          await rest(Math.min(Math.max(8, 2 * cost), Math.max(0, end - now())));
          if (!log.length && now() < end) await pause(Math.min(100, end - now()));
          isFirst = false;
        }
        if (seen.answered && !isFirst) { await rest(40); seen = see(); }
        step.until = now() + LINGER_MS;
        const { after, out } = seen;
        if (!loads && isEmpty(out.step) && looksDifferent()) out.step.states.push([null, "something looks different, such as a picture, a color or a position; no text changed"]);
        step.hasChanged = !isEmpty(out.step) || !isEmpty(out.maybe);
        return { url: after.url, title: after.title, page: page.page, answered: seen.answered, isWaiting: seen.isWaiting, loads,
          byStep: told(out.step, after.controls), maybe: told(out.maybe, after.controls),
          byItself: [...out.itself.changed.map(([, text]) => text), ...out.itself.appeared.map(([, text]) => text)].map((text) => text.slice(0, CHARS)).slice(0, 5) };
      },
    };
  };
  const BUSY = ${JSON.stringify(BUSY)};
  if (!document[NAME]) Object.defineProperty(document, NAME, { value: start() });
  if (ask.do === "page") return document[NAME].page;
  if (ask.do === "before") return JSON.stringify(document[NAME].before());
  if (ask.do === "after") return document[NAME].after(ask).then(JSON.stringify);
}`;

export const watchScript = (ask: WatchAsk): string => `(${WATCH})(${JSON.stringify(ask)})`;
export const WATCHED_PAGE = `(${WATCH})({ do: "page" })`;
