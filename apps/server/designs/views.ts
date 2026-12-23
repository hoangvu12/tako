import type { McpImage } from "../drivers/agents-call.ts";
import type { NodeOrWholeDesign } from "./block.ts";
import { createPainter } from "./painter.ts";
import { paint } from "./picture.ts";
import type { View, ViewJob, ViewReply } from "./view-jobs.ts";
import type { Drawn } from "./writer.ts";

const MOST_PICTURES = 4;

export interface Caller { botId: string; threadId: string }
interface Viewed { text: string; images: McpImage[] }

export interface ViewsDeps {
  dir: string;
  fileUnlessSeen(caller: Caller, png: Uint8Array): string | null;
}

const paintForWarnings = createPainter();

const warningLines = (warnings: readonly string[]) => (warnings.length ? `\nWarnings:\n${warnings.map((warning) => `- ${warning}`).join("\n")}` : "");

export function createViews({ dir, fileUnlessSeen }: ViewsDeps) {
  const viewOf = <Kind extends View["kind"]>(view: View & { kind: Kind }, stored: Uint8Array, painter = paint) =>
    painter<ViewReply<Kind>>({ view, stored, dir } satisfies ViewJob);

  async function pictures(caller: Caller, stored: Uint8Array, asked: readonly NodeOrWholeDesign[]): Promise<Viewed> {
    const images: McpImage[] = [], lines: string[] = [];
    for (const [at, node] of asked.entries()) {
      if (images.length >= MOST_PICTURES) {
        lines.push(`At most ${MOST_PICTURES} pictures come with one answer, so ${asked.length - at} more weren't taken.`);
        break;
      }
      try {
        const reply = await viewOf({ kind: "picture", node: node ?? undefined }, stored);
        if ("problem" in reply) {
          lines.push(`No picture: ${reply.problem}`);
          continue;
        }
        for (const { png, shows } of reply.pictures) {
          const file = fileUnlessSeen(caller, png);
          images.push({ type: "image", mimeType: "image/png", data: Buffer.from(png).toString("base64") });
          lines.push(`Picture ${images.length}: ${shows}${file ? ` If you can't see it, open ${file}` : ""}`);
        }
        if (reply.note) lines.push(reply.note);
      } catch (error) {
        lines.push(`No picture of ${node ?? "the whole Design"}: ${(error as Error).message}`);
      }
    }
    return { text: lines.join("\n"), images };
  }

  async function warningsAfter({ stored, touched }: Drawn): Promise<string> {
    if (!touched.length) return "";
    try {
      return warningLines((await viewOf({ kind: "check", screens: touched }, stored, paintForWarnings)).warnings);
    } catch (error) {
      return `\nThe Screens weren't checked for warnings: ${(error as Error).message}`;
    }
  }

  return {
    pictures,
    async afterBlock(caller: Caller, drawn: Drawn): Promise<Viewed> {
      const [warnings, { text, images }] = await Promise.all([warningsAfter(drawn), pictures(caller, drawn.stored, drawn.pictures)]);
      return { text: `${warnings}${text && `\n${text}`}`, images };
    },
    async sizes(stored: Uint8Array, node?: string): Promise<{ text: string } | { problem: string }> {
      const reply = await viewOf({ kind: "sizes", node }, stored);
      return "problem" in reply ? reply : { text: `${reply.sizes}${warningLines(reply.warnings)}` };
    },
  };
}

export type Views = ReturnType<typeof createViews>;
