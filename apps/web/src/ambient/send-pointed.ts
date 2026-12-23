import type { AppState, useStore } from "@/state/store";
import { composeMessage, imageAttachmentFromFile, type ImageAttachment } from "@/lib/composer-attachments";
import { withoutSecretsInAddresses, type ScreenPick } from "../../../../packages/shared/screen-pick";
import type { PointAct } from "./types";

type Dispatch = ReturnType<typeof useStore>["dispatch"];

let sending: Promise<void> = Promise.resolve();

export function sendPointed(act: PointAct, stateNow: () => AppState, dispatch: Dispatch): void {
  const isStillThere = () => stateNow().bots.some(({ id, threadId }) => id === act.botId && threadId === act.threadId);
  sending = sending.then(async () => {
    if (!isStillThere()) return;
    const images = await Promise.all(act.picks.map(({ picture }, index) => uploadedOrNull(picture, index, act.threadId)));
    const pointed = act.picks.map(({ record }, index): ScreenPick => ({ ...withoutSecretsInAddresses(record), picture: images[index]?.name ?? "" }));
    const text = composeMessage(act.text, images.filter((image) => image !== null));
    if (isStillThere()) dispatch({ type: "send", botId: act.botId, threadId: act.threadId, text, sendId: act.sendId, ...(pointed.length ? { pointed } : {}) });
  });
}

async function uploadedOrNull({ type, bytes }: PointAct["picks"][number]["picture"], index: number, threadId: string): Promise<ImageAttachment | null> {
  try {
    return await imageAttachmentFromFile(new File([bytes], `picked-${index + 1}.${type === "image/png" ? "png" : "jpg"}`, { type }), undefined, { threadId });
  } catch {
    return null;
  }
}
