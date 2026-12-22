import type { DesignPictureFile, DesignSummary } from "../../../packages/shared/design/design.ts";
import { oneAtATimePerDesign } from "./in-turn.ts";
import type { pictureOf } from "./picture.ts";
import type { DesignStore } from "./store.ts";

const SIDE_IN_LIST = 320;

export interface ListPictureDeps {
  store: DesignStore;
  pictureOf: typeof pictureOf;
  during(botId: string, work: () => Promise<void>): Promise<void>;
  ready(botId: string, design: DesignSummary): void;
}

export function createListPictures({ store, pictureOf, during, ready }: ListPictureDeps) {
  const inTurn = oneAtATimePerDesign();

  async function draw(botId: string, designId: string): Promise<void> {
    const listed = store.summary(botId, designId);
    if (!listed) return;
    const file = `${designId}-${listed.revision}.png`;
    if (listed.picture?.file === file) return;
    let picture: DesignPictureFile | undefined;
    if (listed.screens) {
      const design = store.design(botId, designId)!;
      const { bytes, w, h } = await pictureOf(design, { screens: design.screens, maxSide: 2 * SIDE_IN_LIST });
      store.savePicture(botId, file, bytes);
      picture = { file, w, h };
    }
    const summary = store.setPicture(botId, designId, picture);
    if (summary) ready(botId, summary);
    else store.dropPicture(botId, file);
  }

  return (botId: string, designId: string): void => {
    during(botId, () => inTurn(designId, () => draw(botId, designId))).catch((error: Error) => console.warn(`designs: no picture of ${designId} for the list: ${error.message}`));
  };
}
