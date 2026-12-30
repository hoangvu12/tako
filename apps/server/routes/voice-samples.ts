import { z } from "zod";

import type { OwnVoiceMissing } from "../../../packages/shared/own-voices.ts";
import { CallRefused } from "../voice/contract.ts";
import { troubleIn } from "../voice/models.ts";
import { canSaySample, createVoiceSamples, type SaysSamples } from "../voice/samples/samples.ts";
import { PASS, type RouteHandler } from "./table.ts";

const asked = z.strictObject({ voice: z.string().min(1).max(200) });

const MISSING: Readonly<Record<OwnVoiceMissing, string>> = {
  "own-voice-away": "The computer this voice was made on can't be reached.",
  "own-voice-gone": "This voice was deleted.",
};

const IN_A_CHAT = /^\/api\/threads\/([\w-]+)\/voice-sample$/;

export function createVoiceSampleRoute({ keptIn, says, saysHere, hasThread }: {
  keptIn(voice: string): string | Promise<string>;
  says(): SaysSamples | undefined;
  saysHere(voice: string): Promise<SaysSamples | OwnVoiceMissing | undefined>;
  hasThread(threadId: string): boolean;
}): RouteHandler {
  const sampleOf = createVoiceSamples(keptIn);
  return async ({ req, res, path, method, json, readBody }) => {
    const threadId = IN_A_CHAT.exec(path)?.[1];
    if (method !== "POST" || (!threadId && path !== "/api/voice/samples")) return PASS;
    if (threadId && !hasThread(threadId)) return json(res, 404, { error: "There is no such chat." });
    const body = asked.safeParse(await readBody(req).catch(() => undefined)).data;
    if (!body) return json(res, 400, { error: "Name a voice." });
    const speaker = threadId ? await saysHere(body.voice) : says();
    if (typeof speaker === "string") return json(res, 409, { error: MISSING[speaker], code: speaker });
    if (!speaker && threadId) return json(res, 409, { error: "The voice's files are not on this computer." });
    if (!speaker) return json(res, 409, { error: "No service that can say it is set up.", trouble: "key" });
    if (!canSaySample(speaker.part, body.voice)) return json(res, 404, { error: "That voice can't say a sentence outside a call." });
    const left = new AbortController();
    res.once("close", () => left.abort());
    try {
      const sound = await sampleOf(speaker, body.voice, left.signal);
      res.writeHead(200, { "content-type": "audio/wav", "content-length": String(sound.byteLength), "cache-control": "no-store" });
      res.end(sound);
    } catch (error) {
      if (left.signal.aborted) return;
      if (!(error instanceof CallRefused)) throw error;
      console.warn(`voice: ${speaker.part.id} did not say a sample: ${error.message}`);
      json(res, 502, { error: "The voice could not be played.", trouble: troubleIn(error) });
    }
  };
}
