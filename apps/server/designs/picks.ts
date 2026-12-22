import { z } from "zod";
import { clipped, numbersOf, POINT_LIMITS } from "../../../packages/shared/app-frame/point.ts";
import type { Design } from "../../../packages/shared/design/design.ts";
import { isDesignPick, PICK_NAME_CHARS, pickOf, type DesignInView, type DesignPick } from "../../../packages/shared/design/pick.ts";
import { plainDesign } from "../../../packages/shared/design/plain.ts";
import { clean, recordsBlock } from "../records-block.ts";
import type { Message } from "../store.ts";
import { revisionThatMade } from "./edit.ts";
import { nested } from "./parts.ts";
import type { DesignStore } from "./store.ts";

const nodeId = z.string().regex(/^[\w-]{1,40}$/);
const name = z.string().max(PICK_NAME_CHARS * 2);

export const pickNumber = z.number().int().min(1);

export const designPick = z.object({
  designId: z.string().max(40),
  revision: z.number().int().min(0),
  node: nodeId,
  type: z.string().max(40),
  name,
  text: z.string().max(POINT_LIMITS.text * 2),
  screen: z.object({ id: nodeId, name }).strict(),
  number: pickNumber.optional(),
}).strict();

const designInView = z.object({ designId: z.string().max(40), revision: z.number().int().min(0), screens: z.array(nodeId) }).strict();

export const SAME_NUMBERS = "The person sees the same numbers on them.";
const NOTE = "While writing this message the person pointed at parts of a Design of yours. To change them, call draw_design with that Design's id and use these node ids in the block.";
const PLACED_NOTE = "A change of a placement, or of a node inside one by its id there, shows in that one place. A change of the Shared part, or of a node by its id in the part, shows in every place of it.";
const DESCRIBING = "describing what the person pointed at";
const IN_VIEW_NOTE = "While writing this message the person had a Design of yours open and pointed at nothing in it. This is only where they were looking: the message may be about something else.";
const PROPERTY_CHARS = 400;
const MESSAGE_CHARS = 60;
const MOST_REMEMBERED = 500;

interface NumberedPick { pick: DesignPick; number: number | null }
type Line = Pick<Message, "pointed" | "sendId" | "text">;

const called = (id: string, given: string) => (given ? `${JSON.stringify(given)} (${id})` : id);

const described = ({ node, type, name: given, text, screen }: DesignPick): string =>
  `${node === screen.id ? `Screen ${called(node, given)}` : `${type} ${called(node, given)} in the Screen ${called(screen.id, screen.name)}`}; text: ${text || "(none)"}`;

function placingOf({ nodes }: Design, id: string): string {
  const path = Object.hasOwn(nodes, id) ? [id] : id.split("-"), inPart = path.pop()!, placement = path.at(-1);
  const partOf = (placed: string) => {
    const part = nodes[nodes[placed]!.part!]!;
    return `a placement of the Shared part ${called(part.id, clipped(part.name, PICK_NAME_CHARS))}`;
  };
  return `${nodes[inPart]!.part ? `; ${partOf(inPart)}` : ""}${placement ? `; inside ${path.join("-")}, ${partOf(placement)}, where it is ${inPart}` : ""}`;
}

function propertiesOf(design: Design, id: string): string {
  const { id: _id, type: _type, name: _name, text: _text, children: _children, ...own } = nested(plainDesign(design), id, 0);
  return `; properties: ${Object.keys(own).length ? clean(JSON.stringify(own), PROPERTY_CHARS) : "(none)"}`;
}

function redrawn(design: Design, pick: DesignPick): DesignPick | null {
  const { nodes } = plainDesign(design), path = pick.node.split("-");
  const allIn = (id: string): string[] => [id, ...(nodes[id]!.children ?? []).flatMap(allIn)];
  const placements = path.map((_, end) => path.slice(0, end).join("-")).reverse();
  const around = [...placements, pick.screen.id].find((id) => Object.hasOwn(nodes, id));
  if (!around) return null;
  const [same, ...others] = allIn(around)
    .filter((id) => nodes[id]!.type === pick.type && clipped(nodes[id]!.name, PICK_NAME_CHARS) === pick.name)
    .map((id) => pickOf(design, id)!)
    .filter(({ text }) => text === pick.text);
  return same && !others.length && revisionThatMade(same.node) > pick.revision ? same : null;
}

function noteOnPicks(designId: string, design: Design | null, picks: readonly NumberedPick[]): string {
  const found = picks.map(({ pick, number }) => {
    const still = design && pickOf(design, pick.node), again = design && !still ? redrawn(design, pick) : null;
    return { was: pick, number, now: still || again, again };
  });
  const lines = found.map(({ was, number, now }) => `${number ? `${number}. ` : ""}${described(now ?? was)}${now ? `${placingOf(design!, now.node)}${propertiesOf(design!, now.node)}` : ""}`);
  const records = (source: string) => recordsBlock(`${source}, ${DESCRIBING}`, lines);
  if (!design) return `Design ${designId} was deleted after the person pointed at it. Ask them what they want instead of guessing.\n${records("a deleted Design")}`;
  const seen = [...new Set(picks.map(({ pick }) => `revision ${pick.revision}`))].join(" and ");
  const moved = found.flatMap(({ was, again }) => (again ? [`${was.node} is now ${again.node}`] : []));
  const gone = found.flatMap(({ was, now }) => (now ? [] : [was.node]));
  const isPlaced = found.some(({ now }) => now && placingOf(design, now.node));
  return [
    `Design ${designId} (now revision ${design.revision}); the person was looking at ${seen}.`,
    ...(moved.length ? [`Redrawn under a new id after the person pointed at it: ${moved.join(", ")}.`] : []),
    ...(gone.length ? [`No longer in this Design, deleted after the person pointed at it: ${gone.join(", ")}. Ask them what they mean instead of guessing.`] : []),
    ...(isPlaced ? [PLACED_NOTE] : []),
    records(`the Design "${clean(design.name, PICK_NAME_CHARS)}"`),
  ].join("\n");
}

function noteOnView({ designId, revision, screens }: DesignInView, design: Design | null): string {
  const inView = screens.filter((id) => design?.screens.includes(id));
  if (!design || !inView.length) return "";
  const names = inView.map((id) => called(id, clipped(design.nodes[id]!.name, PICK_NAME_CHARS)));
  return `${IN_VIEW_NOTE}\n${recordsBlock(`the Design "${clean(design.name, PICK_NAME_CHARS)}", describing what was in view`, [
    `Design ${designId} (now revision ${design.revision}), seen at revision ${revision}; Screens in view, from left to right and the top row first: ${names.join(", ")}`,
  ])}`;
}

export function createPicks(designs: Pick<DesignStore, "design">) {
  const inViewBySend = new Map<string, DesignInView>();

  function noteOnLine(botId: string, { pointed = [], sendId = "" }: Line): string {
    const numbers = numbersOf(pointed);
    const picks = pointed.flatMap((pick, index): NumberedPick[] => (isDesignPick(pick) ? [{ pick, number: numbers[index]! }] : []));
    const notes = [...new Set(picks.map(({ pick }) => pick.designId))]
      .map((id) => noteOnPicks(id, designs.design(botId, id), picks.filter(({ pick }) => pick.designId === id)));
    if (notes.length) return [numbers[0] ? `${NOTE} ${SAME_NUMBERS}` : NOTE, ...notes].join("\n");
    const inView = inViewBySend.get(sendId);
    return inView ? noteOnView(inView, designs.design(botId, inView.designId)) : "";
  }

  return {
    checked(botId: string, pick: DesignPick): DesignPick | null {
      const design = designs.design(botId, pick.designId);
      return design && { ...pick, ...pickOf(design, pick.node), revision: pick.revision };
    },
    rememberInView(sendId: string, value: unknown): void {
      const { data } = designInView.safeParse(value);
      if (!data) return;
      inViewBySend.set(sendId, data);
      if (inViewBySend.size > MOST_REMEMBERED) inViewBySend.delete(inViewBySend.keys().next().value!);
    },
    /** What the person pointed at or had in view with these lines, as it is now. Security invariant: a Design's words reach the model only through recordsBlock. */
    note(botId: string, lines: readonly Line[]): string {
      return lines.map((line) => {
        const note = noteOnLine(botId, line);
        const which = note && lines.length > 1 ? `With their message ${JSON.stringify(clean(line.text ?? "", MESSAGE_CHARS))}:\n` : "";
        return note && `${which}${note}\n\n`;
      }).join("");
    },
  };
}

export type DesignPicks = ReturnType<typeof createPicks>;
