import { THIS_DEVICE } from "@/lib/device-facts";
import type { PageFrame } from "@/lib/live-events";
import type { DesignSummary } from "../../../../../packages/shared/design/design";
import type { DesignFrame } from "../../../../../packages/shared/design/live";
import { designPath, designsPath } from "../../../../../packages/shared/design/routes";
import { ApiError, snapshotArrays } from "../api";
import { sendTo } from "./changes";
import { takeFrame, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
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

export function useDesignsAhead(botId: string): void {
  useDesigns(botId);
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
