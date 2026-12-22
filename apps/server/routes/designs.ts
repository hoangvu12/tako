import type { ServerResponse } from "node:http";
import type { Design, DesignSummary } from "../../../packages/shared/design/design.ts";
import { DUSK_ACTION_CARD } from "../../../packages/shared/ask-first.ts";
import { redactSecretsInText } from "../../../packages/shared/redact.ts";
import { NOT_ALLOWED, type AskFirstOutcome, type AskFirstRequest } from "../ask-first.ts";
import type { ImageSources } from "../designs/block-media.ts";
import type { createBotExports } from "../designs/export/for-bots.ts";
import { orderIn } from "../designs/export/route.ts";
import type { createOtherBots } from "../designs/other-bots.ts";
import { nested, withNode } from "../designs/parts.ts";
import type { DesignStore } from "../designs/store.ts";
import type { Views } from "../designs/views.ts";
import type { DesignWriter } from "../designs/writer.ts";
import type { json as sendJson } from "../harness/http.ts";
import type { ActionDecision } from "../host/dusk-actions.ts";
import { PASS, type RouteHandler } from "./table.ts";

const DESIGNS_INTERNAL = "/api/internal/designs";
const MASKED_NOTE = "\nSomething in the block read as a secret and was masked before it ran. Never put secrets in a Design.";

export interface DesignRouteDeps {
  store: DesignStore;
  writer: DesignWriter;
  otherBots: ReturnType<typeof createOtherBots>;
  views: Views;
  exportFor: ReturnType<typeof createBotExports>;
  bot(id: string): { name: string } | null;
  otherDeviceOf(botId: string): string | null;
  chat(botId: string, threadId: string): "own" | "room" | null;
  fromOutside(threadId: string): boolean;
  decided(row: ActionDecision): void;
}

export interface DesignInternalContext extends ImageSources {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  threadId: string;
  readBody: () => Promise<Record<string, unknown>>;
  active(): boolean;
  authored(messageId: string): void;
  ask(request: AskFirstRequest): Promise<AskFirstOutcome>;
}

const DELETED = { error: "This Design was deleted." };
const unknownTo = (designId: string | undefined) => `You have no Design with the id ${JSON.stringify(designId)}. Without design, read_design lists yours.`;
const folded = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();
const meantBy = (wanted: string, designs: DesignSummary[]) => {
  const byId = designs.filter(({ id }) => id === wanted);
  return byId.length ? byId : designs.filter(({ name }) => folded(name) === folded(wanted));
};
const farFromHome = (name: string, device: string) =>
  `This thread runs on another device than ${name}'s Designs, which are on ${device}, and can't reach them yet. Put what you have in your result, and leave the drawing to ${name} or a thread on ${device}.`;
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value : undefined);
const counted = (screens: number) => `${screens} ${screens === 1 ? "Screen" : "Screens"}`;

const listLine = ({ id, name, screens, revision, updatedAt }: DesignSummary) =>
  `${id} | ${name} | ${counted(screens)} | revision ${revision} | changed ${new Date(updatedAt).toISOString()}`;

const COLUMNS = "(id | name | Screens | revision | changed):";

const SIZES_KEY = "id, type, name and text, then left,top in its Screen and width x height:";

function nodesIn(design: Design, node: string | undefined): { text: string } | { problem: string } {
  const found = node ? withNode(design, node) : design;
  if (!found) return { problem: `There is no node with the id ${JSON.stringify(node)} in ${JSON.stringify(design.name)}.` };
  const lines = (ids: readonly string[]) => ids.map((id) => JSON.stringify(nested(found, id, Infinity)));
  if (node) return { text: lines([node]).join("\n") };
  const { variables = {}, parts = [], screens } = design;
  return { text: [
    ...(Object.keys(variables).length ? [`variables: ${JSON.stringify(variables)}`] : []),
    ...(parts.length ? ["parts:", ...lines(parts), "canvas:"] : []),
    ...lines(screens),
  ].join("\n") };
}

export function createDesignRoutes({ store, writer, otherBots, views, exportFor, bot, otherDeviceOf, chat, fromOutside, decided }: DesignRouteDeps) {
  const internal = async (ctx: DesignInternalContext): Promise<typeof PASS | void> => {
    if (ctx.method !== "POST" || ctx.path !== DESIGNS_INTERNAL) return PASS;
    const refuse = (status: number, error: string) => ctx.json(ctx.res, status, { error });
    const body = await ctx.readBody();
    const device = otherDeviceOf(ctx.botId);
    if (device) return refuse(409, farFromHome(bot(ctx.botId)!.name, device));
    const where = chat(ctx.botId, ctx.threadId);
    if (!where) return refuse(403, "source conversation does not belong to sender");
    if (fromOutside(ctx.threadId)) return refuse(403, "Designs aren't available for work that came in from outside. Answer in text.");
    const designId = text(body.design);

    if (body.action === "read" || body.action === "export") {
      const order = body.action === "export" ? orderIn(body) : undefined;
      if (order && "problem" in order) return refuse(400, order.problem);
      if (order && !designId) return refuse(400, "design is the id or name of the Design to export. read_design lists them.");
      const asked = text(body.bot);
      const whose = asked ? await otherBots.readable(ctx.botId, asked) : { id: ctx.botId };
      if ("error" in whose) return refuse(403, whose.error);
      const owner = "name" in whose && whose.id !== ctx.botId ? whose.name : null;
      const has = owner ? `${owner} has` : "You have";
      const all = store.list(whose.id);
      if (!designId) return ctx.json(ctx.res, 200, { text: all.length ? `${owner ? `Designs of ${owner}, newest` : "Newest"} first ${COLUMNS}\n${all.map(listLine).join("\n")}` : `${has} no Designs yet.` });
      const [meant, ...others] = meantBy(designId, all);
      if (!meant) return refuse(404, `${has} no Design with the id or name ${JSON.stringify(designId)}. Without design, read_design lists ${owner ? "them" : "yours"}.`);
      if (others.length) return refuse(409, `${has} ${others.length + 1} Designs named ${JSON.stringify(meant.name)}. Read the one you mean by its id ${COLUMNS}\n${[meant, ...others].map(listLine).join("\n")}`);
      const about = `${JSON.stringify(meant.name)} (${meant.id})${owner ? ` of ${owner}` : ""}, revision ${meant.revision}, ${counted(meant.screens)}`;
      if (order) {
        const made = await exportFor(ctx, store.design(whose.id, meant.id)!, order);
        return "problem" in made ? refuse(409, made.problem) : ctx.json(ctx.res, 200, { text: `Exported ${about}:\n${made.text}` });
      }
      const node = text(body.node);
      if (body.show === "picture") {
        const seen = await views.pictures(ctx, store.bytes(whose.id, meant.id)!, [node ?? null]);
        return ctx.json(ctx.res, 200, { text: `${about}\n${seen.text}`, images: seen.images });
      }
      const read = body.show === "sizes" ? await views.sizes(store.bytes(whose.id, meant.id)!, node) : nodesIn(store.design(whose.id, meant.id)!, node);
      if ("problem" in read) return refuse(404, read.problem);
      return ctx.json(ctx.res, 200, { text: `${about}${body.show === "sizes" ? `; ${SIZES_KEY}` : ""}\n${read.text}` });
    }

    if (where === "room") return refuse(409, "Drawing doesn't work in a room. Offer to do it in your own chat with the person.");

    if (body.action === "delete") {
      const design = store.summary(ctx.botId, designId ?? "");
      if (!design) return refuse(404, unknownTo(designId));
      const which = `${JSON.stringify(design.name)}, ${counted(design.screens)}`;
      const asked = await ctx.ask({ tool: DUSK_ACTION_CARD, subject: "Delete a Design", change: which });
      if (asked === "deny") return refuse(403, NOT_ALLOWED);
      if (!await writer.remove(ctx.botId, design.id)) return refuse(404, unknownTo(designId));
      decided({ threadId: ctx.threadId, botId: ctx.botId, botName: bot(ctx.botId)!.name, tool: "delete_design", summary: `Delete a Design: ${which}`, asked });
      return ctx.json(ctx.res, 200, { text: `${JSON.stringify(design.name)} is deleted. Its cards in the chat keep their pictures.` });
    }

    const written = text(body.code);
    if (!written) return refuse(400, "code is the block of JavaScript to run.");
    const code = redactSecretsInText(written);
    const name = text(body.name);
    const copyId = text(body.copy);
    if (copyId && designId) return refuse(400, "Give design to go on with one of your Designs, or copy to start a new one from a copy, not both.");
    const copyOf = copyId ? otherBots.toCopy(ctx.botId, copyId) : undefined;
    if (copyId && !copyOf) return refuse(404, `There is no Design with the id ${JSON.stringify(copyId)} to copy. read_design lists yours, and with bot another bot's.`);
    const drawn = await writer.draw({ botId: ctx.botId, threadId: ctx.threadId, designId, copyOf, name: name && redactSecretsInText(name), code, sources: ctx, active: ctx.active });
    if (!drawn.ok) return refuse(drawn.status, `${drawn.error}${code === written ? "" : MASKED_NOTE}`);
    if (drawn.card?.addedHere) ctx.authored(drawn.card.messageId);
    const what = `${JSON.stringify(drawn.name)} (${drawn.id}) ${drawn.card ? "is now at" : "wasn't changed and is still at"} revision ${drawn.revision}.`;
    const seen = await views.afterBlock(ctx, drawn);
    return ctx.json(ctx.res, 200, { text: `${what}${drawn.said && `\n${drawn.said}`}${code === written ? "" : MASKED_NOTE}${seen.text}`, images: seen.images });
  };

  const routes: RouteHandler = async ({ req, res, path, method, json, readBody }) => {
    const match = /^\/api\/bots\/([\w-]+)\/designs(?:\/pictures\/([\w.-]+)|\/(\w+))?$/.exec(path);
    if (!match) return PASS;
    const [, botId, file, designId] = match as unknown as [string, string, string | undefined, string | undefined];
    if (!bot(botId)) return json(res, 404, { error: "No such bot." });
    if (designId && method === "PATCH") {
      const { name } = await readBody(req) as { name?: unknown };
      const renamed = await writer.rename(botId, designId, text(name) ?? "");
      return renamed.ok ? json(res, 200, renamed.design) : json(res, renamed.status, { error: renamed.error });
    }
    if (designId && method === "DELETE") return await writer.remove(botId, designId) ? json(res, 200, { ok: true }) : json(res, 404, DELETED);
    if (method !== "GET") return PASS;
    if (file) {
      const picture = await store.picture(botId, file);
      if (!picture) return json(res, 404, { error: "This picture is gone." });
      res.writeHead(200, { "content-type": "image/png", "content-length": String(picture.length), "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" });
      return void res.end(picture);
    }
    if (!designId) return json(res, 200, { designs: store.list(botId) });
    const design = store.design(botId, designId);
    return design ? json(res, 200, design) : json(res, 404, DELETED);
  };

  return { internal, routes };
}
