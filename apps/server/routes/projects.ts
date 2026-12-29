import { z } from "zod";

import { fitsOnOneLine } from "../../../packages/shared/bot-profile.ts";
import { PROJECT_NAME_MAX } from "../../../packages/shared/projects.ts";
import { PROJECT_CLEARING, SETUP_COMMAND_MAX } from "../../../packages/shared/worktree-clearing.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import type { Projects, ToAdd } from "../projects/projects.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { schemaIssue } from "../schema.ts";
import { clearingRulesSchema } from "../worktrees/rules.ts";
import { PASS, type RouteHandler } from "./table.ts";

const toAdd = z.strictObject({ path: z.string().trim().min(1).max(4_096).optional(), address: z.string().trim().min(1).max(4_096).optional(), into: z.string().trim().min(1).max(4_096).optional(), deviceId: z.string().min(1).optional() });
const change = z.strictObject({
  name: z.string().trim().min(1).max(PROJECT_NAME_MAX).refine(fitsOnOneLine, "is one line").optional(),
  setupCommand: z.string().trim().min(1).max(SETUP_COMMAND_MAX).nullable().optional(),
  clearing: z.enum(PROJECT_CLEARING).nullable().optional(),
  clearingRules: clearingRulesSchema.partial().optional(),
});

function whatToAdd({ path, address, into }: z.infer<typeof toAdd>): ToAdd | undefined {
  if (path && !address && !into) return { path };
  return address && !path ? { address, into } : undefined;
}

export function createProjectRoutes({ projects, thisDevice }: { projects: Pick<Projects, "shown" | "addOn" | "change" | "remove">; thisDevice: string }): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const id = /^\/api\/projects\/([\w-]+)$/.exec(path)?.[1];
    if (path !== "/api/projects" && !id) return PASS;
    if (method === "GET" && path === "/api/projects") return json(res, 200, { projects: projects.shown() });
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only your own app can change projects." });
    if (method === "POST" && path === "/api/projects") {
      const sent = toAdd.safeParse(await readBody(req)), what = sent.success ? whatToAdd(sent.data) : undefined;
      if (!sent.success || !what) return json(res, 400, { error: "Send path, a folder's full path, or address, a repository's address, with into for the folder it is cloned into." });
      try {
        const added = await projects.addOn(sent.data.deviceId ?? thisDevice, what);
        return "error" in added ? json(res, 400, added) : json(res, added.isNew ? 201 : 200, { ...added, projects: projects.shown() });
      } catch (error) {
        if (error instanceof DeviceLinkError) return json(res, error.status, { error: error.message });
        throw error;
      }
    }
    if (id && method === "DELETE") return projects.remove(id) ? json(res, 200, { projects: projects.shown() }) : json(res, 404, { error: "There is no such project." });
    if (id && method === "PATCH") {
      const sent = change.safeParse(await readBody(req));
      if (!sent.success) return json(res, 400, { error: schemaIssue(sent.error, "That is not a change to a project.") });
      return projects.change(id, sent.data) ? json(res, 200, { projects: projects.shown() }) : json(res, 404, { error: "There is no such project." });
    }
    return json(res, 405, { error: "method not allowed" });
  };
}
