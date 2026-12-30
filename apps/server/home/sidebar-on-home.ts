import { existsSync, rmSync } from "node:fs";
import { z } from "zod";

import { botMoveRefusal } from "../bot-moves.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import { FILE_SECTIONS, readSectionsOrThrow, SECTION_CONTEXTS_FILE } from "../section-context.ts";
import type { Store } from "../store.ts";
import type { SharedSettings } from "./settings.ts";
import type { HomeState, HomeVault } from "./vault.ts";

export const SIDEBAR_PREFS = ["tako.sidebarSectionOrder.v1", "tako.sidebarSectionOrder.simple.v1"] as const;
export const HOME_AWAY = "Home is unavailable until it's back.";
const FOLLOW_MS = 5_000;
const RETRY_MS = 2_000;

const name = z.string().trim().min(1).max(60);
const names = z.array(name).max(500);
const prefName = z.enum(SIDEBAR_PREFS);
const sectionsFollow = linkRoute("sections-follow", z.object({ name, nextName: name.nullable() }), z.object({}));
const sectionMoving = linkRoute("section-moving", z.object({ name }), z.object({ refusal: z.string().nullable() }));

type Changed = { sections: string[]; refused?: { status: 404 | 409; error: string } };
type Prefs = Record<string, { value: string | null; at: number }>;

export interface SidebarOnHome {
  sections(): Promise<string[]>;
  addSection(name: string): Promise<void>;
  changeSection(name: string, nextName: string | null): Promise<Changed>;
  dropEmptySection(name: string): Promise<Changed>;
  heldOnHome(): readonly string[];
  order(): Promise<Prefs>;
  placeOrder(name: string, value: string | null, at: number): Promise<{ ok: boolean; at: number }>;
}

export function startSidebarOnHome(deps: {
  link: DeviceLink;
  home: HomeVault;
  state(): HomeState;
  store: Pick<Store, "bots" | "sections" | "keepSectionsIn" | "rememberSections" | "renameSection" | "deleteSection" | "changeEmptySection" | "followSection">;
  settings: Pick<SharedSettings, "ui" | "setUi" | "touch">;
  indexedSections(): string[] | null;
}): SidebarOnHome {
  const { link, store } = deps;
  const ownedHere = () => {
    const { home, isHome } = deps.state();
    return !home || isHome;
  };

  const outcomeOf = (error: string | undefined): Changed =>
    ({ sections: store.sections, ...(error ? { refused: { status: error === "No such section" ? 404 : 409, error } } : {}) });

  const movingFrom = (section: string) => botMoveRefusal(store.bots.find((bot) => bot.section?.trim() === section && bot.movedTo?.state === "moving"));

  async function changeHere(section: string, nextName: string | null): Promise<Changed> {
    const others = deps.state().isHome ? link.devices().filter((device) => !device.self && device.online) : [];
    const there = await Promise.all(others.map((device) => link.call(device.id, sectionMoving, { name: section }, { timeoutMs: FOLLOW_MS }).catch(() => null)));
    const refusal = movingFrom(section) ?? there.find((answer) => answer?.refusal)?.refusal;
    if (refusal) return outcomeOf(refusal);
    const error = nextName === null ? store.deleteSection(section) : store.renameSection(section, nextName);
    if (error) return outcomeOf(error);
    await Promise.allSettled(others.map((device) => link.call(device.id, sectionsFollow, { name: section, nextName }, { timeoutMs: FOLLOW_MS })));
    return { sections: store.sections };
  }

  const onHome = deps.home.runOnHome({
    sectionList: () => store.sections,
    sectionsAdd(added: string[]) {
      store.rememberSections(names.parse(added));
      return store.sections;
    },
    sectionChange: (section: string, nextName: string | null) => changeHere(name.parse(section), name.nullable().parse(nextName)),
    sectionDropEmpty: (section: string) => outcomeOf(store.changeEmptySection(name.parse(section), null)),
    sidebarOrder(): Prefs {
      const ui = deps.settings.ui();
      return Object.fromEntries(SIDEBAR_PREFS.map((one) => [one, ui[one] ?? { value: null, at: 0 }]));
    },
    sidebarOrderPlace: (pref: string, value: string | null, at: number) => deps.settings.setUi(prefName.parse(pref), value, at),
  });

  link.handle(sectionMoving, async ({ name: section }) => ({ refusal: movingFrom(section) }));
  link.handle(sectionsFollow, async ({ name: section, nextName }) => {
    if (!ownedHere()) store.followSection(section, nextName);
    return {};
  });

  let indexed: string[] | null = null;
  let known: string[] = [];
  const pending = new Set<string>();
  const took = (sections: string[]) => {
    known = sections;
    for (const one of sections) pending.delete(one);
    return sections;
  };
  const mirrored = () => {
    const fresh = deps.indexedSections();
    if (fresh && fresh !== indexed) took((indexed = fresh));
    return [...known, ...[...pending].filter((one) => !known.includes(one))];
  };

  let sending = false;
  async function sendPending(): Promise<void> {
    if (sending || !pending.size || ownedHere()) return;
    sending = true;
    try {
      for (let sent: string[] = []; [...pending].some((one) => !sent.includes(one));) {
        sent = [...pending];
        took(await onHome.sectionsAdd(sent));
      }
    } catch {
      setTimeout(() => void sendPending(), RETRY_MS).unref();
    } finally {
      sending = false;
    }
  }

  store.keepSectionsIn({
    read: () => (ownedHere() ? FILE_SECTIONS.read() : mirrored()),
    addedNew(added) {
      if (ownedHere()) return FILE_SECTIONS.addedNew(added);
      const here = mirrored();
      const fresh = added.map((one) => one?.trim() ?? "").filter((one) => one && !here.includes(one));
      if (!fresh.length) return false;
      for (const one of fresh) pending.add(one);
      void sendPending();
      return true;
    },
    change(section, nextName) {
      if (ownedHere()) return FILE_SECTIONS.change(section, nextName);
      throw new Error("Sections are changed on Home.");
    },
  });

  async function handOver(): Promise<void> {
    if (ownedHere()) return;
    deps.settings.touch();
    if (!existsSync(SECTION_CONTEXTS_FILE)) return;
    took(await onHome.sectionsAdd(readSectionsOrThrow()));
    rmSync(SECTION_CONTEXTS_FILE, { force: true });
  }
  const loop = async () => {
    await handOver().catch(() => {});
    setTimeout(() => void loop(), RETRY_MS).unref();
  };
  void loop();

  return {
    sections: async () => took(await onHome.sectionList()),
    async addSection(section) {
      took(await onHome.sectionsAdd([section]));
    },
    async changeSection(section, nextName) {
      const outcome = await onHome.sectionChange(section, nextName);
      took(outcome.sections);
      return outcome;
    },
    async dropEmptySection(section) {
      const outcome = await onHome.sectionDropEmpty(section);
      took(outcome.sections);
      return outcome;
    },
    heldOnHome: () => (ownedHere() ? [] : SIDEBAR_PREFS),
    order: () => onHome.sidebarOrder(),
    placeOrder: (pref, value, at) => onHome.sidebarOrderPlace(pref, value, at),
  };
}
