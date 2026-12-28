import { THIS_DEVICE } from "@/lib/device-facts";
import type { PageFrame } from "@/lib/live-events";
import type { Design, DesignSummary } from "../../../../../packages/shared/design/design";
import { designAfter, type DesignFrame } from "../../../../../packages/shared/design/live";
import { designPath, designsPath } from "../../../../../packages/shared/design/routes";
import { ApiError, snapshotArrays } from "../api";
import type { Bot } from "../store";
import { sendTo } from "./changes";
import { takeFrame, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useReadAhead } from "./read-ahead";
import { useRead, type Shown } from "./use-read";

const isDesignFrame = (frame: PageFrame): frame is DesignFrame => frame.kind === "design.changed" || frame.kind === "design.deleted";

function listAfter(designs: DesignSummary[], frame: DesignFrame): DesignSummary[] {
  if (frame.kind === "design.deleted") return designs.filter(({ id }) => id !== frame.designId);
  const known = designs.find(({ id }) => id === frame.design.id);
  if (known && known.revision > frame.design.revision) return designs;
  return [frame.design, ...designs.filter((design) => design !== known)].sort((a, b) => b.updatedAt - a.updatedAt);
}

const listOf = (botId: string): Read<DesignSummary[]> => ({
  path: designsPath(botId),
  due: { on: ["design.changed", "design.deleted"] },
  answer: (body) => snapshotArrays(body as { designs: DesignSummary[] }, "designs").designs,
  follows: {
    isAbout: (frame) => isDesignFrame(frame) && frame.botId === botId,
    after: (designs, frame) => isDesignFrame(frame) ? listAfter(designs, frame) : designs,
  },
  alwaysOfThisServer: true,
});

export const useDesigns = (botId: string): Shown<DesignSummary[]> => useRead(listOf(botId));

export function useDesignsAhead(bot: Pick<Bot, "id" | "device">): void {
  useReadAhead(bot, listOf(bot.id));
}

interface KeptDesign { design: Design; isDeleted: boolean }

function designIn(body: unknown): Design {
  const design = snapshotArrays(body as Design, "screens");
  if (typeof design.nodes !== "object" || design.nodes === null) throw new Error("Invalid snapshot: nodes is missing");
  return design;
}

const designOf = (botId: string, designId: string): Read<KeptDesign> => ({
  path: designPath(botId, designId),
  due: { on: ["design.changed", "design.deleted"] },
  answer: (body) => ({ design: designIn(body), isDeleted: false }),
  follows: {
    isAbout: (frame) => isDesignFrame(frame) && (frame.kind === "design.deleted" ? frame.designId : frame.design.id) === designId,
    after: (kept, frame) => {
      if (frame.kind === "design.deleted") return { ...kept, isDeleted: true };
      if (frame.kind !== "design.changed") return kept;
      const design = designAfter(kept.design, frame);
      return design && (design === kept.design ? kept : { ...kept, design });
    },
  },
  alwaysOfThisServer: true,
});

export function useDesign(botId: string, designId: string): Omit<Shown<Design>, "isNewest"> & { isGone: boolean } {
  const { value, failed, whyFailed, askAgain } = useRead(designOf(botId, designId));
  return { value: value && value.design, failed, whyFailed, askAgain, isGone: value?.isDeleted === true || (whyFailed instanceof ApiError && whyFailed.status === 404) };
}

export interface DesignSaves {
  rename(designId: string, name: string): Promise<void>;
  remove(designId: string): Promise<void>;
}

export function useDesignSaves(botId: string): DesignSaves {
  const answers = useKeptAnswers();
  return {
    async rename(designId, name) {
      const design = await sendTo<DesignSummary>(THIS_DEVICE, { path: designPath(botId, designId), method: "PATCH", body: { name } });
      void takeFrame(answers, { kind: "design.changed", botId, design });
    },
    async remove(designId) {
      await sendTo(THIS_DEVICE, { path: designPath(botId, designId), method: "DELETE" }).catch((error: unknown) => {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      });
      void takeFrame(answers, { kind: "design.deleted", botId, designId });
    },
  };
}
