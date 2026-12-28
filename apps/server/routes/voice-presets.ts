import { z } from "zod";

import { partsChangeSchema, presetNameSchema, presetPartsSchema } from "../voice/config.ts";
import { createVoicePresets, type VoicePresetDeps } from "../voice/presets/presets.ts";
import { PASS, type RouteHandler } from "./table.ts";

const PRESET = /^\/api\/voice\/presets\/([\w-]{1,120})$/;
const newPreset = z.strictObject({ name: presetNameSchema, parts: presetPartsSchema });
const change = z.strictObject({ name: presetNameSchema, parts: partsChangeSchema }).partial().refine((body) => Object.keys(body).length > 0);
const choice = z.strictObject({ id: z.string().min(1).nullable() });

export function createVoicePresetRoutes(deps: VoicePresetDeps): RouteHandler {
  const presets = createVoicePresets(deps);
  return async ({ req, res, path, method, json, readBody }) => {
    const sent = async <Body>(schema: z.ZodType<Body>): Promise<Body | null> => schema.safeParse(await readBody(req).catch(() => undefined)).data ?? null;
    const invalid = () => json(res, 400, { error: "That preset is not valid." });
    if (method === "GET" && path === "/api/voice/presets") return json(res, 200, await presets.list());
    if (method === "GET" && path === "/api/voice/parts") return json(res, 200, await presets.parts());
    if (method === "GET" && path === "/api/voice/presets/in-use/voices") return json(res, 200, { inUse: await presets.voicesInUse() });
    if (method === "POST" && path === "/api/voice/presets") {
      const body = await sent(newPreset);
      return body ? json(res, 201, await presets.add(body)) : invalid();
    }
    if (method === "PUT" && path === "/api/voice/presets/in-use") {
      const body = await sent(choice);
      return body ? json(res, 200, await presets.use(body.id)) : invalid();
    }
    const changed = method === "PATCH" ? PRESET.exec(path)?.[1] : undefined;
    if (changed) {
      const body = await sent(change);
      return body ? json(res, 200, await presets.change(changed, body)) : invalid();
    }
    const removed = method === "DELETE" ? PRESET.exec(path)?.[1] : undefined;
    if (removed) return json(res, 200, await presets.remove(removed));
    return PASS;
  };
}
