import type { Design } from "../../../packages/shared/design/design.ts";
import { runBlock } from "./block.ts";
import type { DesignCards } from "./cards.ts";
import { newDesignId, type DesignStore } from "./store.ts";

const NAME_MAX = 120;

export interface DrawCall {
  botId: string;
  threadId: string;
  designId?: string;
  name?: string;
  code: string;
  active(): boolean;
}

export type DrawResult =
  | { ok: false; status: 400 | 401 | 404; error: string }
  | { ok: true; id: string; name: string; revision: number; said: string; card: { messageId: string; added: boolean } | null };

const refused = (status: 400 | 401 | 404, error: string): DrawResult => ({ ok: false, status, error });

export function createDraw({ store, cards }: { store: DesignStore; cards: DesignCards }) {
  const lastBlock = new Map<string, Promise<unknown>>();

  function inTurn<T>(designId: string, block: () => Promise<T>): Promise<T> {
    const mine = (lastBlock.get(designId) ?? Promise.resolve()).then(block, block);
    lastBlock.set(designId, mine);
    const forget = () => { if (lastBlock.get(designId) === mine) lastBlock.delete(designId); };
    mine.then(forget, forget);
    return mine;
  }

  async function run(call: DrawCall, id: string, design: Uint8Array, name?: string): Promise<DrawResult> {
    const result = await runBlock({ design, name, code: call.code, now: Date.now() });
    if (!result.ok) return refused(400, `Nothing was changed. ${result.error}`);
    if (!call.active()) return refused(401, "Nothing was changed: the turn this block came from is over.");
    const { change, ...drawn } = result;
    if (!change && !call.designId) return refused(400, "The block drew nothing, so no Design was made. Put a Screen on the Canvas with Insert.");
    if (change) store.save(call.botId, id, change.design);
    return { ...drawn, id, card: change && cards.drew(call.threadId, call.botId, { ...drawn, ...change, id }) };
  }

  return async function draw(call: DrawCall): Promise<DrawResult> {
    const { botId, designId } = call;
    const name = call.name?.replace(/\s+/g, " ").trim() || undefined;
    if (name && name.length > NAME_MAX) return refused(400, `The name is longer than ${NAME_MAX} characters.`);
    if (designId) {
      return inTurn(designId, async () => {
        const design = store.bytes(botId, designId);
        return design ? run(call, designId, design, name)
          : refused(404, `You have no Design with the id ${JSON.stringify(designId)}. read_design lists yours; without design, a block starts a new one.`);
      });
    }
    if (!name) return refused(400, "A new Design needs a name. To go on with one you have, give its id as design; read_design lists yours.");
    const at = Date.now();
    const design: Design = { v: 1, id: newDesignId(), botId, name, revision: 0, createdAt: at, updatedAt: at, screens: [], nodes: {} };
    return run(call, design.id, Buffer.from(JSON.stringify(design)));
  };
}
