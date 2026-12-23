import { join } from "node:path";
import { pictureOf } from "../../apps/server/designs/picture.ts";
import { DesignStore } from "../../apps/server/designs/store.ts";
import type { DesignSummary } from "../../packages/shared/design/design.ts";
import { tripsDesign } from "./chat-gallery/design-samples.ts";

const LONGER_SIDE = 640;
const SCREENS_IN_PICTURE = [["today", "trip", "packing"], ["trip"], ["packing", "today"], ["today"]];

export interface KeptDesigns {
  keep(design: { number: number; name: string; updatedAt: number; withoutPicture?: boolean }): DesignSummary;
  clear(): void;
}

export const designId = (number: number) => `dsg_${number.toString(16).padStart(8, "0")}`;

export async function keptDesigns(dataDir: string, botId: string): Promise<KeptDesigns> {
  const store = new DesignStore(join(dataDir, "designs"));
  const sample = tripsDesign(botId);
  const pictures = [];
  for (const screens of SCREENS_IN_PICTURE) pictures.push(await pictureOf(sample, { screens, maxSide: LONGER_SIDE }));
  return {
    keep({ number, name, updatedAt, withoutPicture }) {
      const id = designId(number);
      const design = { ...sample, id, name, updatedAt, createdAt: updatedAt };
      const kept = store.save(botId, Buffer.from(JSON.stringify(design)), { id, name, revision: design.revision, updatedAt, screens: design.screens.length });
      if (withoutPicture) return kept;
      const { bytes, w, h } = pictures[number % pictures.length]!;
      const file = `${id}-${design.revision}.png`;
      store.savePicture(botId, file, bytes);
      return store.setPicture(botId, id, { file, w, h })!;
    },
    clear: () => store.removeBot(botId),
  };
}
