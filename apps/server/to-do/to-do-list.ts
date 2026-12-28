import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { z } from "zod";

import {
  isOpenToDo, TO_DO_CLOSED_SHOWN_MS, TO_DO_STATES, TO_DO_WAITS_FOR,
  TO_DO_CHARS, type ArchivedToDo, type ToDoChange, type ToDoInput, type ToDoItem,
} from "../../../packages/shared/to-do.ts";
import { cleanRule, ruleIn } from "../../../packages/shared/permission-rules.ts";
import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";
import { foldForMatch } from "../memory-entries.ts";
import type { WishRules } from "../permissions/wish-rules.ts";

export const keptToDoSchema = z.object({
  id: z.string(), name: z.string(), line: z.string(), nextStep: z.string(), notes: z.string(),
  waitsFor: z.enum(TO_DO_WAITS_FOR).nullable(), state: z.enum(TO_DO_STATES),
  canActNow: z.boolean(), heldUpBy: z.array(z.string()),
  due: z.string().optional(), checkAgain: z.string().optional(), source: z.string().optional(),
  allowedRules: z.array(z.string()).optional(),
  addedAt: z.number(), changedAt: z.number(),
  sameAs: z.string().optional(), removedAt: z.number().optional(), byHandAt: z.number().optional(),
});
export type KeptToDo = z.infer<typeof keptToDoSchema>;

export type ToDoRefusal = "gone" | "removed" | "settled" | "holds-itself-up" | "unknown-item";
export const TO_DO_REFUSALS: Readonly<Record<ToDoRefusal, string>> = {
  gone: "That is not on the list.",
  removed: "The person removed this from the list, so it stays off. Only if they just asked for it again, change it by its id with state to-do.",
  settled: "This was closed before. Only if something new happened, open it again: change it by its id with state to-do.",
  "holds-itself-up": "An item can't wait for itself, also not by way of another one.",
  "unknown-item": "The other item named here is not open on the list.",
};
export interface Wish {
  rule: string;
  isFromNowOn: boolean;
}
export type ToDoHand = "person" | "bot-they-asked" | "bot";
export type ToDoAnswer = { item: ToDoItem; result: "added" | "changed" | "known" } | { refused: ToDoRefusal; item?: ToDoItem };

const keyOf = (name: string) => foldForMatch(name).replace(/[^\p{L}\p{N} ]+/gu, "").replace(/\s+/g, " ").trim();
const wordsOf = (name: string) => keyOf(name).split(" ").filter((word) => word.length > 2);
const sameName = (one: string, other: string): boolean => one === other || (keyOf(one) !== "" && keyOf(one) === keyOf(other));

const asItem = ({ removedAt: _removedAt, sameAs: _sameAs, byHandAt: _byHandAt, ...item }: KeptToDo): ToDoItem => item;
const isSame = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other);

function withChange(item: ToDoItem, { sameAs: _sameAs, ...change }: ToDoChange, at: number): ToDoItem {
  const given = Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)) as Partial<ToDoInput>;
  const { due = undefined, checkAgain = undefined, ...rest } = { ...item, ...given };
  const next: ToDoItem = { ...rest, ...(due ? { due } : {}), ...(checkAgain ? { checkAgain } : {}) };
  const isFreed = item.heldUpBy.length > 0 || !isOpenToDo(item);
  if (next.heldUpBy.length) next.canActNow = false;
  else if (isFreed && given.canActNow === undefined) next.canActNow = true;
  if (!isOpenToDo(next)) {
    Object.assign(next, { waitsFor: null, canActNow: false, heldUpBy: [] });
    delete next.checkAgain;
    delete next.allowedRules;
  }
  const changed = (Object.keys({ ...item, ...next }) as Array<keyof ToDoItem>).some((field) => !isSame(item[field], next[field]));
  return changed ? { ...next, changedAt: at } : item;
}

function inFrontOf(items: readonly KeptToDo[], ids: readonly string[]): Set<string> {
  const found = new Set<string>(), waiting = [...ids];
  for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
    if (found.has(id)) continue;
    found.add(id);
    waiting.push(...items.find((item) => item.id === id)?.heldUpBy ?? []);
  }
  return found;
}

function withoutInFront(items: readonly KeptToDo[], gone: string, at: number, instead?: string): KeptToDo[] {
  return items.map((item) => {
    if (!item.heldUpBy.includes(gone)) return item;
    const heldUpBy = [...new Set(item.heldUpBy.flatMap((id) => (id === gone ? instead ?? [] : id)))].filter((id) => id !== item.id);
    return { ...item, heldUpBy, canActNow: heldUpBy.length === 0, changedAt: at };
  });
}

function withDouble(kept: ToDoItem, double: ToDoItem, at: number): ToDoItem {
  const [due] = [kept.due, double.due].filter((day) => day !== undefined).sort();
  const both = kept.notes.includes(double.notes) ? kept.notes : [kept.notes, double.notes].filter(Boolean).join("\n\n");
  const allowedRules = [...new Set([...kept.allowedRules ?? [], ...double.allowedRules ?? []])];
  return withChange({ ...kept, ...(allowedRules.length ? { allowedRules } : {}) }, {
    line: kept.line || double.line, nextStep: kept.nextStep || double.nextStep, notes: both.length <= TO_DO_CHARS.notes ? both : kept.notes || double.notes,
    waitsFor: kept.waitsFor ?? double.waitsFor, due, state: double.state === "in-progress" ? double.state : kept.state, checkAgain: kept.checkAgain ?? double.checkAgain, source: kept.source ?? double.source,
    heldUpBy: [...new Set([...kept.heldUpBy, ...double.heldUpBy])].filter((id) => id !== kept.id && id !== double.id),
  }, at);
}

export function toDosInOrder(items: readonly ToDoItem[]): ToDoItem[] {
  const open = items.filter(isOpenToDo).sort((one, other) => (one.due ?? "9999").localeCompare(other.due ?? "9999") || one.addedAt - other.addedAt);
  return [...open, ...items.filter((item) => !isOpenToDo(item)).sort((one, other) => other.changedAt - one.changedAt)];
}

const isOpenHere = (item: KeptToDo): boolean => item.removedAt === undefined && item.sameAs === undefined && isOpenToDo(item);
const rulesHeldBy = (items: readonly KeptToDo[]): string[] => items.filter(isOpenHere).flatMap(({ allowedRules = [] }) => allowedRules);
const touchedAt = ({ changedAt, removedAt = 0 }: KeptToDo): number => Math.max(changedAt, removedAt);
const replace = (items: readonly KeptToDo[], next: KeptToDo): KeptToDo[] => items.map((one) => (one.id === next.id ? next : one));

function joined(there: readonly KeptToDo[], arriving: readonly KeptToDo[], at: number): KeptToDo[] {
  const nowId = new Map<string, string>();
  let items = [...there];
  for (const item of arriving) {
    const known = items.find((one) => one.id === item.id), same = items.filter((one) => sameName(one.name, item.name));
    const open = same.find(isOpenHere), removed = same.find((one) => one.removedAt !== undefined);
    if (known) {
      if (touchedAt(item) > touchedAt(known)) items = replace(items, item);
    } else if (isOpenHere(item) && open) {
      items = replace(items, withDouble(open, item, at));
      nowId.set(item.id, open.id);
    } else if (isOpenHere(item) && removed && touchedAt(removed) >= touchedAt(item)) {
      nowId.set(item.id, removed.id);
    } else if (item.removedAt !== undefined && open && touchedAt(item) > touchedAt(open)) {
      items = replace(items, { ...open, removedAt: item.removedAt });
      nowId.set(item.id, open.id);
    } else if (!isOpenHere(item) && same[0]) {
      nowId.set(item.id, same[0].id);
    } else items.push(item);
  }
  const openIds = new Set(items.filter(isOpenHere).map(({ id }) => id));
  for (const item of items) {
    const heldUpBy = [...new Set(item.heldUpBy.map((id) => nowId.get(id) ?? id))].filter((id) => openIds.has(id) && !inFrontOf(items, [id]).has(item.id));
    items = replace(items, {
      ...item, heldUpBy, canActNow: item.canActNow || (item.heldUpBy.length > 0 && !heldUpBy.length && isOpenToDo(item)),
      ...(item.sameAs === undefined ? {} : { sameAs: nowId.get(item.sameAs) ?? item.sameAs }),
    });
  }
  return items;
}

export interface ToDoListDeps {
  file: string;
  changed(): void;
  rules: WishRules;
  now?(): number;
}

export function createToDoList({ file, changed: tellChanged, rules, now = Date.now }: ToDoListDeps) {
  const everything = (): KeptToDo[] => readSavedStateOrEmpty(file, z.array(keptToDoSchema), []);
  function save(items: readonly KeptToDo[]): void {
    writeFileAtomic(file, JSON.stringify(items), { mode: 0o600 });
    tellChanged();
  }
  function write(items: readonly KeptToDo[]): void {
    const held = rulesHeldBy(items), gone = rulesHeldBy(everything()).filter((rule) => !held.includes(rule));
    save(items);
    if (gone.length) rules.takeBack(gone);
  }
  function withStandingRules(item: ToDoItem): ToDoItem {
    const { allowedRules, ...rest } = item, standing = allowedRules?.filter(rules.stands);
    return standing?.length ? { ...rest, allowedRules: standing } : rest;
  }
  const isOnPage = (item: KeptToDo): boolean => item.removedAt === undefined && item.sameAs === undefined && (isOpenToDo(item) || now() - item.changedAt <= TO_DO_CLOSED_SHOWN_MS);
  const byId = (items: readonly KeptToDo[], id: string): KeptToDo | undefined => {
    const item = items.find((one) => one.id === id);
    return item?.sameAs === undefined ? item : items.find((one) => one.id === item.sameAs);
  };

  function whyNotHeldUpBy(items: readonly KeptToDo[], id: string | undefined, ids: readonly string[]): ToDoRefusal | null {
    if (!ids.every((one) => items.some((item) => item.id === one && isOpenHere(item)))) return "unknown-item";
    return id !== undefined && inFrontOf(items, ids).has(id) ? "holds-itself-up" : null;
  }

  function change(asked: string, wanted: ToDoChange, by: ToDoHand): ToDoAnswer {
    const items = everything(), kept = byId(items, asked);
    if (!kept) return { refused: "gone" };
    const { id } = kept, before = asItem(kept), at = now(), { sameAs } = wanted;
    const comesBack = by !== "bot" && wanted.state !== undefined && isOpenToDo({ state: wanted.state });
    if (kept.removedAt !== undefined && !comesBack) return { refused: "removed", item: before };
    const refused = wanted.heldUpBy && whyNotHeldUpBy(items, id, wanted.heldUpBy);
    if (refused) return { refused, item: before };
    if (sameAs !== undefined) {
      const other = items.find((one) => one.id === sameAs && isOnPage(one));
      if (!other || sameAs === id) return { refused: "unknown-item" };
      const dropped = withChange(before, { state: "dropped" }, at), isOpen = isOpenToDo(other);
      const merged = isOpen ? withDouble(other, withChange(before, wanted, at), at) : other;
      const ledHere = replace(items, merged).map((one) => (one.sameAs === id ? { ...one, sameAs } : one));
      const after = withoutInFront(replace(ledHere, { ...dropped, sameAs }), id, at, isOpen ? sameAs : undefined);
      if (inFrontOf(after, merged.heldUpBy).has(sameAs)) return { refused: "holds-itself-up", item: before };
      write(after);
      return { item: merged, result: "changed" };
    }
    const next = kept.removedAt === undefined ? withChange(before, wanted, at) : { ...withChange(before, wanted, at), changedAt: at };
    if (next === before) return { item: before, result: "known" };
    const byHandAt = by === "person" ? at : kept.byHandAt;
    const changed = replace(items, { ...next, ...(byHandAt === undefined ? {} : { byHandAt }) });
    write(isOpenToDo(next) ? changed : withoutInFront(changed, id, at));
    return { item: next, result: "changed" };
  }

  return {
    shown: (): ToDoItem[] => toDosInOrder(everything().filter(isOnPage).map((item) => withStandingRules(asItem(item)))),
    archive: (): ArchivedToDo[] => everything().filter((item) => !isOnPage(item)).sort((one, other) => other.changedAt - one.changedAt),

    find(words: string): ToDoItem | undefined {
      const kept = everything(), named = kept.filter((item) => isOnPage(item) && sameName(item.name, words));
      const exact = byId(kept, words.trim()) ?? named.find(isOpenHere) ?? named[0];
      if (exact) return asItem(exact);
      const asked = wordsOf(words);
      const fits = asked.length ? kept.filter((item) => isOpenHere(item) && asked.every((word) => wordsOf(item.name).includes(word))) : [];
      return fits.length === 1 ? asItem(fits[0]!) : undefined;
    },

    add(input: ToDoInput, by: ToDoHand): ToDoAnswer {
      const items = everything(), same = items.filter((one) => sameName(one.name, input.name));
      const found = same.find(isOpenHere) ?? same.at(-1), known = found && byId(items, found.id);
      if (known) {
        const isOpen = isOpenHere(known);
        if (!isOpen && by === "bot") return { refused: known.removedAt === undefined ? "settled" : "removed", item: asItem(known) };
        return change(known.id, { ...(isOpen ? {} : { state: "to-do" }), ...input, ...(known === found ? {} : { name: known.name }) }, by);
      }
      const refused = whyNotHeldUpBy(items, undefined, input.heldUpBy ?? []);
      if (refused) return { refused };
      const at = now(), empty: ToDoItem = { id: randomBytes(4).toString("hex"), name: input.name, line: "", nextStep: "", notes: "", waitsFor: null, state: "to-do", canActNow: true, heldUpBy: [], addedAt: at, changedAt: at };
      const item = withChange(empty, input, at);
      write([...items, by === "person" ? { ...item, byHandAt: at } : item]);
      return { item, result: "added" };
    },

    change,

    allow(id: string, wish: Wish | null): "saved" | "there" | "full" | "none" | "gone" {
      const item = byId(everything(), id);
      if (!item || !isOpenHere(item)) return "gone";
      const { allowedRules, ...rest } = item, changedAt = now();
      if (allowedRules?.length) write(replace(everything(), { ...rest, changedAt }));
      if (!wish) return allowedRules?.length ? "saved" : "none";
      const rule = cleanRule(wish.rule), items = everything(), held = ruleIn(rulesHeldBy(items), rule), answer = rules.save(rule);
      if (answer === "full") return answer;
      if (wish.isFromNowOn) {
        if (held) save(items.map((one) => (one.allowedRules ? { ...one, allowedRules: one.allowedRules.filter((other) => other !== held) } : one)));
      } else if (answer === "saved" || held) write(replace(items, { ...rest, allowedRules: [held ?? rule], changedAt }));
      return answer;
    },

    remove(id: string): boolean {
      const items = everything(), item = byId(items, id);
      if (item && item.removedAt === undefined) write(withoutInFront(replace(items, { ...item, allowedRules: undefined, removedAt: now() }), item.id, now()));
      return item !== undefined;
    },

    everything,
    touchedByHand: (since: number): KeptToDo[] => everything().filter(({ byHandAt = 0, removedAt = 0 }) => Math.max(byHandAt, removedAt) > since),
    takeIn(arriving: readonly KeptToDo[]): void {
      if (arriving.length) write(joined(everything(), arriving, now()));
    },
    leave(): void {
      rmSync(file, { force: true });
    },
  };
}

export type ToDoListStore = ReturnType<typeof createToDoList>;
