import { z } from "zod";
import { POINT_LIMITS } from "../../../packages/shared/app-frame/point.ts";
import type { Design } from "../../../packages/shared/design/design.ts";
import { isDesignPick, PICK_NAME_CHARS, pickOf, type DesignPick } from "../../../packages/shared/design/pick.ts";
import { clean, recordsBlock } from "../records-block.ts";
import type { Message } from "../store.ts";
import type { DesignStore } from "./store.ts";

const nodeId = z.string().regex(/^[\w-]{1,40}$/);
const name = z.string().max(PICK_NAME_CHARS * 2);

export const designPick = z.object({
  designId: z.string().max(40),
  revision: z.number().int().min(0),
  node: nodeId,
  type: z.string().max(40),
  name,
  text: z.string().max(POINT_LIMITS.text * 2),
  screen: z.object({ id: nodeId, name }).strict(),
}).strict();

const NOTE = "While writing this message the person pointed at parts of a Design of yours. To change them, call draw_design with that Design's id and use these node ids in the block.";
const DESCRIBING = "describing what the person pointed at";

const called = (id: string, given: string) => (given ? `${JSON.stringify(given)} (${id})` : id);

const described = ({ node, type, name: given, text, screen }: DesignPick): string =>
  `${node === screen.id ? `Screen ${called(node, given)}` : `${type} ${called(node, given)} in the Screen ${called(screen.id, screen.name)}`}; text: ${text || "(none)"}`;

function noteOn(designId: string, design: Design | null, picks: readonly DesignPick[]): string {
  const now = picks.map(({ node }) => design && pickOf(design, node));
  const records = (source: string) => recordsBlock(`${source}, ${DESCRIBING}`, picks.map((pick, index) => `${index + 1}. ${described(now[index] ?? pick)}`));
  if (!design) return `Design ${designId} was deleted after the person pointed at it. Ask them what they want instead of guessing.\n${records("a deleted Design")}`;
  const seen = [...new Set(picks.map(({ revision }) => `revision ${revision}`))].join(" and ");
  const gone = picks.filter((_, index) => !now[index]).map(({ node }) => node);
  return [
    `Design ${designId} (now revision ${design.revision}); the person was looking at ${seen}.`,
    ...(gone.length ? [`No longer in this Design, deleted after the person pointed at it: ${gone.join(", ")}. Ask them what they mean instead of guessing.`] : []),
    records(`the Design "${clean(design.name, PICK_NAME_CHARS)}"`),
  ].join("\n");
}

export function createPicks(designs: Pick<DesignStore, "design">) {
  return {
    checked(botId: string, pick: DesignPick): DesignPick | null {
      const design = designs.design(botId, pick.designId);
      return design && { ...(pickOf(design, pick.node) ?? pick), revision: pick.revision };
    },
    /** What the person picked in these rows, as it is now. Security invariant: a Design's words reach the model only through recordsBlock. */
    note(botId: string, rows: ReadonlyArray<Pick<Message, "pointed">>): string {
      const picks = rows.flatMap(({ pointed = [] }) => pointed.filter(isDesignPick));
      const notes = [...new Set(picks.map(({ designId }) => designId))]
        .map((id) => noteOn(id, designs.design(botId, id), picks.filter(({ designId }) => designId === id)));
      return notes.length ? `${NOTE}\n${notes.join("\n")}\n\n` : "";
    },
  };
}

export type DesignPicks = ReturnType<typeof createPicks>;
