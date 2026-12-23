import type { AppState, useStore } from "@/state/store";
import { composeMessage, imageAttachmentFromFile, type ImageAttachment } from "@/lib/composer-attachments";
import type { ScreenPick } from "../../../../packages/shared/screen-pick";
import type { PointAct } from "./types";

type Dispatch = ReturnType<typeof useStore>["dispatch"];

let sending: Promise<void> = Promise.resolve();

/** Sends a message with what the person pointed at to the bot's own chat, one after another. A picture that can't be
 * uploaded stays behind; what was read of the thing still goes. */
export function sendPointed(act: PointAct, state: AppState, dispatch: Dispatch): void {
  const bot = state.bots.find((entry) => entry.id === act.botId);
  if (!bot) return;
  sending = sending.then(async () => {
    const images = await Promise.all(act.picks.map(({ picture }, index) => uploaded(picture, index, act.threadId)));
    const pointed = act.picks.map(({ record }, index): ScreenPick => ({ ...record, picture: images[index]?.name ?? "" }));
    const text = composeMessage(act.text, images.filter((image) => image !== null));
    dispatch({ type: "send", botId: bot.id, threadId: act.threadId, text, ...(pointed.length ? { pointed } : {}) });
  });
}

async function uploaded(picture: Uint8Array<ArrayBuffer>, index: number, threadId: string): Promise<ImageAttachment | null> {
  try {
    return await imageAttachmentFromFile(new File([picture], `picked-${index + 1}.png`, { type: "image/png" }), undefined, { threadId });
  } catch {
    return null;
  }
}
