import { randomInt } from "node:crypto";
import type { Design, DesignSummary } from "../../../packages/shared/design/design.ts";
import type { DesignFrame } from "../../../packages/shared/design/live.ts";
import type { BlockMedia, ReadFile, Uncopied } from "./block-media.ts";
import { NotCopied } from "./block-media.ts";
import { runBlock, type NodeOrWholeDesign } from "./block.ts";
import type { DesignCards } from "./cards.ts";
import { oneAtATimePerDesign } from "./in-turn.ts";
import type { KeptFiles } from "./kept-files.ts";
import { newDesignId, summaryOf, type DesignStore } from "./store.ts";

const NAME_MAX = 120;
const NAME_TOO_LONG = `The name is longer than ${NAME_MAX} characters.`;

export interface DrawCall {
  botId: string;
  threadId: string;
  helper?: string;
  designId?: string;
  name?: string;
  copyOf?: Design;
  code: string;
  readFile: ReadFile;
  active(): boolean;
}

type Refused = { ok: false; status: 400 | 401 | 404; error: string };
export interface Drawn { stored: Uint8Array; touched: string[]; pictures: NodeOrWholeDesign[] }
export type DrawResult =
  | Refused
  | { ok: true; id: string; name: string; revision: number; said: string; card: { messageId: string; addedHere: boolean } | null } & Drawn;
export type RenameResult = Refused | { ok: true; design: DesignSummary };

export interface DesignWriterDeps {
  store: DesignStore;
  cards: DesignCards;
  files: KeptFiles;
  media: BlockMedia;
  broadcast(frame: DesignFrame): void;
}

const MOST_RUNS = 6;
const NOTHING: Uncopied = { images: [], fontFamilies: [], fontFiles: [] };

const refused = (status: Refused["status"], error: string): Refused => ({ ok: false, status, error });
const tidied = (name: string) => name.replace(/\s+/g, " ").trim();

export function createDesignWriter({ store, cards, files, media, broadcast }: DesignWriterDeps) {
  const inTurn = oneAtATimePerDesign();

  async function run(call: DrawCall, copies: Record<string, string>, seed: number, id: string, design: Uint8Array, name?: string): Promise<DrawResult | { uncopied: Uncopied }> {
    const { botId, threadId } = call;
    const now = Date.now();
    const result = await runBlock({ design, copied: Boolean(call.copyOf), name, code: call.code, now, folder: files.folder(botId), copies, seed });
    if (!result.ok && result.uncopied) return { uncopied: result.uncopied };
    if (!result.ok) return refused(400, `Nothing was changed. ${result.error}`);
    if (!call.active()) return refused(401, "Nothing was changed: the turn this block came from is over.");
    const { change, ...drawn } = result;
    if (!change && !call.designId) return refused(400, "The block drew nothing, so no Design was made. Put a Screen on the Canvas with Insert.");
    if (!change) return { ...drawn, id, card: null, stored: design, touched: [] };
    if (!files.touch(botId, change.keptFiles)) return { uncopied: NOTHING };
    const nameBefore = store.summary(botId, id)?.name;
    const summary = store.save(botId, change.design, { id, name: drawn.name, revision: drawn.revision, updatedAt: now, screens: change.screens.length });
    broadcast({ kind: "design.changed", botId, design: summary, change: change.live, by: { threadId } });
    const card = cards.drew(call.helper ?? threadId, botId, { ...drawn, ...change, id });
    if (nameBefore && nameBefore !== drawn.name) cards.rename(id, drawn.name);
    return { ...drawn, id, card, stored: change.design, touched: change.touched };
  }

  async function draw(call: DrawCall): Promise<DrawResult> {
    const { botId, designId, copyOf } = call;
    const name = tidied(call.name ?? "") || undefined;
    if (name && name.length > NAME_MAX) return refused(400, NAME_TOO_LONG);
    if (!designId && !name && !copyOf) return refused(400, "A new Design needs a name. To go on with one you have, give its id as design; read_design lists yours.");

    const at = Date.now();
    const id = designId ?? newDesignId();
    const started: Design = { v: 1, revision: 0, screens: [], nodes: {}, ...copyOf, id, botId, name: name ?? copyOf?.name ?? "", createdAt: at, updatedAt: at };
    if (copyOf) await files.copyFilesOf(copyOf, botId);
    const copies: Record<string, string> = {}, seed = randomInt(2 ** 32);
    const runOnce = () => inTurn(id, async () => {
      const design = designId ? store.bytes(botId, designId) : Buffer.from(JSON.stringify(started));
      return design ? run(call, copies, seed, id, design, name)
        : refused(404, `You have no Design with the id ${JSON.stringify(designId)}. read_design lists yours; without design, a block starts a new one.`);
    });
    for (let runs = 0; runs < MOST_RUNS; runs++) {
      const drawn = await runOnce();
      if (!("uncopied" in drawn)) return drawn;
      try {
        Object.assign(copies, await media.copy(botId, drawn.uncopied, call.readFile));
      } catch (error) {
        if (!(error instanceof NotCopied)) throw error;
        return refused(400, `Nothing was changed. ${error.message}`);
      }
    }
    return refused(400, "Nothing was changed. The block asked for other images or fonts each time it ran. Give the same ones each time.");
  }

  async function rename(botId: string, designId: string, to: string): Promise<RenameResult> {
    const name = tidied(to);
    if (!name) return refused(400, "A Design needs a name.");
    if (name.length > NAME_MAX) return refused(400, NAME_TOO_LONG);
    return inTurn(designId, async () => {
      const before = store.design(botId, designId);
      if (!before) return refused(404, "This Design was deleted.");
      if (before.name === name) return { ok: true, design: store.summary(botId, designId)! };
      const renamed: Design = { ...before, name, revision: before.revision + 1 };
      const design = store.save(botId, Buffer.from(JSON.stringify(renamed)), summaryOf(renamed));
      broadcast({ kind: "design.changed", botId, design, change: { nodes: {} } });
      cards.rename(designId, name);
      return { ok: true, design };
    });
  }

  const remove = (botId: string, designId: string): Promise<boolean> => inTurn(designId, async () => {
    const removed = store.remove(botId, designId);
    if (removed) broadcast({ kind: "design.deleted", botId, designId });
    return removed;
  });

  return { draw, rename, remove };
}

export type DesignWriter = ReturnType<typeof createDesignWriter>;
