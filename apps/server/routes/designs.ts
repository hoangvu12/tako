import type { ServerResponse } from "node:http";
import type { Design, DesignSummary } from "../../../packages/shared/design/design.ts";
import { redactSecretsInText } from "../../../packages/shared/redact.ts";
import type { createDraw } from "../designs/draw.ts";
import { nested } from "../designs/edit.ts";
import type { DesignStore } from "../designs/store.ts";
import type { json as sendJson } from "../harness/http.ts";
import { PASS, type RouteHandler } from "./table.ts";

const DESIGNS_INTERNAL = "/api/internal/designs";
const MASKED_NOTE = "\nSomething in the block read as a secret and was masked before it ran. Never put secrets in a Design.";

export interface DesignRouteDeps {
  store: DesignStore;
  draw: ReturnType<typeof createDraw>;
  bot(id: string): unknown;
  chat(botId: string, threadId: string): "own" | "room" | null;
  fromOutside(threadId: string): boolean;
}

export interface DesignInternalContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  threadId: string;
  readBody: () => Promise<Record<string, unknown>>;
  active(): boolean;
  authored(messageId: string): void;
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value : undefined);
const counted = (screens: number) => `${screens} ${screens === 1 ? "Screen" : "Screens"}`;

const listLine = ({ id, name, screens, revision, updatedAt }: DesignSummary) =>
  `${id} | ${name} | ${counted(screens)} | revision ${revision} | changed ${new Date(updatedAt).toISOString()}`;

function readOut(design: Design, node: string | undefined): { text: string } | { error: string } {
  if (node && !Object.hasOwn(design.nodes, node)) return { error: `There is no node with the id ${JSON.stringify(node)} in ${JSON.stringify(design.name)}.` };
  const parts = node ? [node] : design.screens;
  return { text: `${JSON.stringify(design.name)} (${design.id}), revision ${design.revision}, ${counted(design.screens.length)}\n${parts.map((id) => JSON.stringify(nested(design, id, Infinity))).join("\n")}` };
}

export function createDesignRoutes({ store, draw, bot, chat, fromOutside }: DesignRouteDeps) {
  const internal = async (ctx: DesignInternalContext): Promise<typeof PASS | void> => {
    if (ctx.method !== "POST" || ctx.path !== DESIGNS_INTERNAL) return PASS;
    const refuse = (status: number, error: string) => ctx.json(ctx.res, status, { error });
    const body = await ctx.readBody();
    const where = chat(ctx.botId, ctx.threadId);
    if (!where) return refuse(403, "source conversation does not belong to sender");
    if (fromOutside(ctx.threadId)) return refuse(403, "Designs aren't available for work that came in from outside. Answer in text.");
    const designId = text(body.design);

    if (body.action === "read") {
      if (!designId) {
        const all = store.list(ctx.botId);
        return ctx.json(ctx.res, 200, { text: all.length ? `Newest first (id | name | Screens | revision | changed):\n${all.map(listLine).join("\n")}` : "You have no Designs yet." });
      }
      const design = store.design(ctx.botId, designId);
      if (!design) return refuse(404, `You have no Design with the id ${JSON.stringify(designId)}. Without design, read_design lists yours.`);
      const read = readOut(design, text(body.node));
      return "error" in read ? refuse(404, read.error) : ctx.json(ctx.res, 200, read);
    }

    if (where === "room") return refuse(409, "Drawing doesn't work in a room. Offer to do it in your own chat with the person.");
    const written = text(body.code);
    if (!written) return refuse(400, "code is the block of JavaScript to run.");
    const code = redactSecretsInText(written);
    const name = text(body.name);
    const drawn = await draw({ botId: ctx.botId, threadId: ctx.threadId, designId, name: name && redactSecretsInText(name), code, active: ctx.active });
    if (!drawn.ok) return refuse(drawn.status, drawn.error);
    if (drawn.card?.added) ctx.authored(drawn.card.messageId);
    const what = `${JSON.stringify(drawn.name)} (${drawn.id}) ${drawn.card ? "is now at" : "wasn't changed and is still at"} revision ${drawn.revision}.`;
    return ctx.json(ctx.res, 200, { text: `${what}${drawn.said && `\n${drawn.said}`}${code === written ? "" : MASKED_NOTE}` });
  };

  const routes: RouteHandler = async ({ res, path, method, json }) => {
    const match = /^\/api\/bots\/([\w-]+)\/designs(?:\/pictures\/([\w.-]+)|\/(\w+))?$/.exec(path);
    if (!match || method !== "GET") return PASS;
    const [, botId, file, designId] = match as unknown as [string, string, string | undefined, string | undefined];
    if (!bot(botId)) return json(res, 404, { error: "No such bot." });
    if (file) {
      const picture = await store.picture(botId, file);
      if (!picture) return json(res, 404, { error: "This picture is gone." });
      res.writeHead(200, { "content-type": "image/png", "content-length": String(picture.length), "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" });
      return void res.end(picture);
    }
    if (!designId) return json(res, 200, { designs: store.list(botId) });
    const design = store.design(botId, designId);
    return design ? json(res, 200, design) : json(res, 404, { error: "This Design was deleted." });
  };

  return { internal, routes };
}
