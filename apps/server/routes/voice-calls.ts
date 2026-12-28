import type { IncomingMessage } from "node:http";
import { z } from "zod";

import type { CallStartRefusal, CallTrouble, CallTurn } from "../../../packages/shared/voice-call.ts";
import { VOICE_LANGUAGE_CODES } from "../../../packages/shared/voice-chat.ts";
import { VOICE_SERVICE_IDS, MODEL_USES, type ElevenLabsAgent, type KeyVerdict, type Voice, type VoiceModels, type VoiceServiceId, type VoiceServiceStatus, type VoiceSettings } from "../../../packages/shared/voice-services.ts";
import type { LiveCallState } from "../../../packages/shared/wire.ts";
import type { CardSealer } from "../card-seal.ts";
import { OWN_ONLY_HEADER } from "../device-bots/serve.ts";
import type { RequestAuth } from "../request-auth.ts";
import { unsealFields } from "../sealed-fields.ts";
import type { CallsElsewhere } from "../voice/calls-elsewhere.ts";
import { hearsSchema, modelPickChangesSchema, pauseSchema, wordsSchema } from "../voice/config.ts";
import type { KeyedCallService } from "../voice/contract.ts";
import { CallBusyError, CallSignedOutError, CallTroubleError } from "../voice/call-errors.ts";
import type { CallController } from "../voice/controller.ts";
import type { DictationService } from "../voice/dictation/contract.ts";
import { modelsOn, shelfOf, troubleIn, type Shelves } from "../voice/models.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

const SERVICE_ANSWER_MS = 10_000;
const MAX_OFFER_BYTES = 64 * 1024;

export type NoTarget = { trouble: "gone" | "home-away" | "not-ready" };
const REFUSED_WITH: Partial<Record<CallTrouble, number>> = { "nothing-set-up": 409, busy: 409, ended: 409, gone: 404, "bot-away": 503, "key-away": 503, "signed-out": 401, "home-away": 503, "not-ready": 503, "app-failed": 400 };

const NO_TARGET = {
  gone: "That bot or chat does not exist.",
  "home-away": "Home can't be reached, so Tako can't tell where that bot is.",
  "not-ready": "Tako does not know yet which bots its other computers have.",
} as const;

export interface VoiceCallRouteDeps extends Shelves {
  calls: Pick<CallController, "start" | "end" | "leftUnheard" | "current" | "deviceRevoked" | "isRevoked">;
  elsewhere: Pick<CallsElsewhere, "start" | "end" | "leftUnheard" | "current" | "phoneRevoked">;
  resolveTarget(botId: string, threadId: string | undefined): Promise<{ botId: string; botName: string; threadId: string } | { on: { id: string; name: string } } | NoTarget>;
  services: readonly KeyedCallService[];
  dictation: readonly DictationService[];
  serviceStatus(admin: boolean): VoiceServiceStatus[];
  ownAgent(id: VoiceServiceId): ElevenLabsAgent | null;
  saveSettings(patch: VoiceSettingsPatch): Promise<VoiceSettings>;
  words(place: { threadId: string; callId: string }): CallTurn[];
  /** Security: a bot's shell reaches this server too, and what was said on a call is for people only. */
  byPerson(auth: RequestAuth, req: IncomingMessage): boolean;
  sealer: CardSealer;
}

const id = z.string().regex(/^[\w-]{1,120}$/);
const verbatimOffer = z.string().min(1).refine((offer) => Buffer.byteLength(offer) <= MAX_OFFER_BYTES);
const startBody = z.object({
  botId: id,
  threadId: id.optional(),
  client: z.enum(["desktop", "web", "ios", "android"]),
  offer: verbatimOffer.optional(),
  callId: id.optional(),
  calledFrom: z.object({ id, name: z.string() }).strict().optional(),
}).strict();
const endBody = z.object({ callId: id, why: z.enum(["hung-up", "signed-out"]).optional() }).strict();
const settingsBody = z.object({
  callService: z.enum([...VOICE_SERVICE_IDS, "local"]),
  dictationHears: hearsSchema.nullable(),
  language: z.enum(VOICE_LANGUAGE_CODES),
  readTypedReplies: z.boolean(),
  idleMinutes: z.number().int().min(1).max(60),
  models: modelPickChangesSchema,
  pause: pauseSchema,
  words: wordsSchema,
}).partial().strict();
export type VoiceSettingsPatch = z.output<typeof settingsBody>;
const checkBody = z.object({ key: z.string().trim().min(1).max(4_096).optional() }).strict();

const DEVICE_ID = /^[\w-]{1,128}$/;
const VOICES = /^\/api\/voice\/services\/([\w-]+)\/voices$/;
const MODELS = /^\/api\/voice\/services\/([\w-]+)\/models\/(\w+)$/;
const CHECK = /^\/api\/voice\/services\/([\w-]+)\/check$/;
const WORDS = /^\/api\/voice\/call\/([\w-]{1,120})\/words$/;

/** The companion sends its own id for the phone that authenticated, never one the phone chose. */
function companionDevice(req: IncomingMessage): string | undefined {
  if (req.headers["x-tako-companion"] !== "1") return undefined;
  const device = req.headers["x-tako-companion-device"];
  return typeof device === "string" && DEVICE_ID.test(device) ? device : undefined;
}

const asksThisDeviceOnly = (req: IncomingMessage): boolean => req.headers[OWN_ONLY_HEADER] !== undefined;

async function bodyOf(req: IncomingMessage, readBody: RouteContext["readBody"]): Promise<unknown> {
  try { return await readBody(req); }
  catch { return undefined; }
}

async function voicesOf(service: KeyedCallService, key: string): Promise<{ voices: readonly Voice[] } | { trouble: "key" | "network" | "service" }> {
  try { return { voices: await service.voices(key, AbortSignal.timeout(SERVICE_ANSWER_MS)) }; }
  catch (error) { return { trouble: troubleIn(error) }; }
}

export function createVoiceCallRoutes(deps: VoiceCallRouteDeps): RouteHandler {
  return async ({ req, res, path, url, method, auth, json, readBody }) => {
    const refuse = (refusal: CallStartRefusal & { activeCall?: LiveCallState }) => json(res, REFUSED_WITH[refusal.trouble] ?? 502, refusal);
    if (method === "POST" && path === "/api/voice/call/start") {
      const parsed = startBody.safeParse(await bodyOf(req, readBody));
      if (!parsed.success) return refuse({ error: "The call request was not valid.", trouble: "app-failed" });
      const { client, offer, callId, calledFrom } = parsed.data;
      const device = companionDevice(req);
      const target = await deps.resolveTarget(parsed.data.botId, parsed.data.threadId);
      if ("trouble" in target) return refuse({ error: NO_TARGET[target.trouble], ...target });
      for (const calls of asksThisDeviceOnly(req) ? [deps.calls] : [deps.calls, deps.elsewhere]) {
        const unheard = calls.leftUnheard(auth);
        if (unheard && unheard !== callId) calls.end(unheard);
      }
      const running = asksThisDeviceOnly(req) ? null : "on" in target ? deps.calls.current() : deps.elsewhere.current();
      if (running) return refuse({ error: "A call is already running.", trouble: "busy", activeCall: running });
      if ("on" in target) {
        if (asksThisDeviceOnly(req)) return refuse({ error: "That bot is not on this device.", trouble: "app-failed" });
        if (device && deps.calls.isRevoked(device)) return refuse({ error: "The sign-in that started this call has ended.", trouble: "signed-out" });
      }
      try {
        if ("on" in target) {
          const answer = await deps.elsewhere.start(target.on, auth, device, parsed.data);
          return json(res, answer.status, answer.body);
        }
        const started = await deps.calls.start({ auth, ...(device ? { device } : {}), ...target, client, ...(offer ? { offer } : {}), ...(callId ? { callId } : {}), ...(calledFrom ? { calledFrom } : {}) });
        return json(res, "next" in started ? 200 : 201, started);
      } catch (error) {
        if (error instanceof CallBusyError) return refuse({ error: error.message, trouble: "busy", activeCall: error.call });
        if (error instanceof CallTroubleError) {
          const { message, trouble, service, details } = error;
          return refuse({ error: message, trouble, ...(service ? { service } : {}), ...details });
        }
        if (error instanceof CallSignedOutError) return refuse({ error: error.message, trouble: "signed-out" });
        throw error;
      }
    }

    if (method === "GET" && path === "/api/voice/call") return json(res, 200, { call: deps.calls.current() ?? (asksThisDeviceOnly(req) ? null : deps.elsewhere.current()) });

    if (method === "POST" && path === "/api/voice/call/end") {
      const parsed = endBody.safeParse(await bodyOf(req, readBody));
      if (!parsed.success) return json(res, 400, { error: "The request was not valid." });
      const call = deps.calls.end(parsed.data.callId, parsed.data.why) ?? (asksThisDeviceOnly(req) ? null : deps.elsewhere.end(parsed.data.callId, parsed.data.why));
      return call ? json(res, 200, { call }) : json(res, 404, { error: "That call is not running." });
    }

    const callId = method === "GET" ? WORDS.exec(path)?.[1] : undefined;
    if (callId) {
      const threadId = id.safeParse(url.searchParams.get("threadId"));
      if (!threadId.success) return json(res, 400, { error: "The request was not valid." });
      if (!deps.byPerson(auth, req)) return json(res, 403, { error: "What was said on a call is for people only." });
      return json(res, 200, { turns: deps.words({ threadId: threadId.data, callId }) });
    }

    if (method === "POST" && path === "/api/voice/device-revoked") {
      if (req.headers["x-tako-companion"] !== "1") return json(res, 403, { error: "Only the phone companion can report an unpaired phone." });
      const device = companionDevice(req);
      if (!device) return json(res, 400, { error: "The unpaired phone was not named." });
      return json(res, 200, { call: deps.calls.deviceRevoked(device) ?? deps.elsewhere.phoneRevoked(device) });
    }

    if (method === "PATCH" && path === "/api/voice/settings") {
      const parsed = settingsBody.safeParse(await bodyOf(req, readBody));
      if (!parsed.success) return json(res, 400, { error: "Those voice settings are not valid." });
      if (!Object.keys(parsed.data).length) return json(res, 400, { error: "nothing to save" });
      return json(res, 200, { voice: await deps.saveSettings(parsed.data) });
    }

    if (method === "GET" && path === "/api/voice/services") return json(res, 200, { services: deps.serviceStatus(auth.scopes.includes("admin")) });

    const serviceNamed = (name: string) => deps.services.find((one) => one.id === name);
    const voicesFor = method === "GET" ? VOICES.exec(path)?.[1] : undefined;
    if (voicesFor) {
      const service = serviceNamed(voicesFor);
      if (!service) return json(res, 404, { error: "There is no such call service." });
      const key = deps.key(service.id);
      return key ? json(res, 200, await voicesOf(service, key)) : json(res, 409, { error: "No key is saved for this service.", trouble: "nothing-set-up" });
    }
    const [, modelsFor, useNamed] = method === "GET" ? MODELS.exec(path) ?? [] : [];
    if (modelsFor) {
      const service = serviceNamed(modelsFor), use = MODEL_USES.find((one) => one === useNamed);
      const shelf = use && shelfOf(deps, modelsFor, use);
      if (!service || !use || !shelf) return json(res, 404, { error: "There are no such models to pick from." });
      const setInAgent = use === "hearing" ? null : deps.ownAgent(service.id);
      if (setInAgent) return json(res, 200, { setInAgent } satisfies VoiceModels);
      const key = deps.key(service.id);
      if (!key) return json(res, 409, { error: "No key is saved for this service.", trouble: "nothing-set-up" });
      return json(res, 200, await modelsOn(shelf, deps.picks(service.id)[use], key, AbortSignal.timeout(SERVICE_ANSWER_MS)));
    }
    const checked = method === "POST" ? CHECK.exec(path)?.[1] : undefined;
    if (checked) {
      const service = serviceNamed(checked);
      if (!service) return json(res, 404, { error: "There is no such call service." });
      const body = z.record(z.string(), z.unknown()).safeParse(await bodyOf(req, readBody));
      const opened = await unsealFields(body.data ?? {}, { auth, sealer: deps.sealer, purpose: "key.test", target: ["voice", service.id], fields: ["key"] });
      if (!opened.ok) return json(res, opened.status, opened.body);
      const parsed = checkBody.safeParse(opened.body);
      const key = parsed.success ? parsed.data.key ?? deps.key(service.id) : "";
      if (!key) return json(res, 400, { error: "Paste a key to check." });
      const verdict: KeyVerdict = await service.checkKey(key, AbortSignal.timeout(SERVICE_ANSWER_MS));
      return json(res, 200, verdict);
    }
    return PASS;
  };
}
