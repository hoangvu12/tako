import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

import type { OwnVoiceMissing } from "../../../../packages/shared/own-voices.ts";
import type { DeviceLink } from "../../device-link/link.ts";
import { linkRoute } from "../../device-link/route.ts";
import { isOwnVoice, savedVoiceSchema, type OwnVoiceFiles } from "./voices.ts";

const ANSWERS_WITHIN_MS = 10_000, CHANGES_SETTLE_MS = 2_000;

const voiceThere = linkRoute("own-voice", z.object({ id: z.string(), have: z.number().optional() }), z.discriminatedUnion("state", [
  z.object({ state: z.literal("none") }), z.object({ state: z.literal("same") }), z.object({ state: z.literal("newer"), voice: savedVoiceSchema, sound: z.base64() }),
]));

export interface OtherComputersParts {
  dir: string;
  link(): Pick<DeviceLink, "devices" | "call" | "handle">;
  here: OwnVoiceFiles;
  filesIn(dir: string): OwnVoiceFiles;
}

export function voicesOfOtherComputers({ dir, link, here, filesIn }: OtherComputersParts) {
  const brought = new Map<string, OwnVoiceFiles>(), looking = new Map<string, Promise<void>>(), lastAsked = new Map<string, Promise<boolean>>(), saidNone = new Map<string, Set<string>>(), checks = new Map<string, NodeJS.Timeout>();

  const from = (deviceId: string): OwnVoiceFiles => {
    const known = brought.get(deviceId) ?? filesIn(path.join(dir, deviceId));
    brought.set(deviceId, known);
    return known;
  };
  const holderOf = (id: string): OwnVoiceFiles | undefined => [here, ...brought.values()].find((files) => files.get(id));
  const others = () => link().devices().filter(({ self }) => !self);
  const hasSaidNone = (id: string, deviceId: string): boolean => saidNone.get(deviceId)?.has(id) ?? false;
  const stillToAsk = (id: string) => others().filter((device) => device.online && !hasSaidNone(id, device.id));

  async function ask(id: string, deviceId: string): Promise<boolean> {
    const files = from(deviceId), answer = await link().call(deviceId, voiceThere, { id, have: files.get(id)?.madeAt }, { timeoutMs: ANSWERS_WITHIN_MS });
    if (answer.state === "none") {
      files.remove(id);
      saidNone.set(deviceId, (saidNone.get(deviceId) ?? new Set()).add(id));
    }
    if (answer.state === "newer") await files.takeIn(answer.voice, Buffer.from(answer.sound, "base64"));
    return answer.state !== "none";
  }

  function hasIt(id: string, deviceId: string): Promise<boolean> {
    const key = `${deviceId}/${id}`, before = lastAsked.get(key) ?? Promise.resolve(), asked = before.catch(() => {}).then(() => ask(id, deviceId));
    lastAsked.set(key, asked);
    return asked;
  }

  async function lookFor(id: string): Promise<void> {
    const answers = stillToAsk(id).map((device) => hasIt(id, device.id));
    await Promise.any(answers.map(async (answer) => await answer || Promise.reject(new Error("not there")))).catch(() => {});
  }

  return {
    start(): void {
      link().handle(voiceThere, async ({ id, have }): Promise<z.input<typeof voiceThere.output>> => {
        const voice = here.get(id);
        if (!voice) return { state: "none" };
        if (voice.madeAt === have) return { state: "same" };
        const taken = await here.toTakeAlong(voice);
        return { state: "newer", voice: taken.voice, sound: taken.sound.toString("base64") };
      });
      if (existsSync(dir)) for (const deviceId of readdirSync(dir)) from(deviceId).afterARestart();
    },
    holderOf,
    mayBeThere: (id: string): boolean => stillToAsk(id).length > 0,
    whyMissing: (id: string): OwnVoiceMissing => others().every((device) => hasSaidNone(id, device.id)) ? "own-voice-gone" : "own-voice-away",
    async find(id: string): Promise<OwnVoiceFiles | undefined> {
      if (isOwnVoice(id) && !holderOf(id)) {
        const search = looking.get(id) ?? lookFor(id).finally(() => looking.delete(id));
        looking.set(id, search);
        await search;
      }
      return holderOf(id);
    },
    async changedOn(deviceId: string): Promise<void> {
      saidNone.delete(deviceId);
      if (checks.has(deviceId) || !brought.has(deviceId)) return;
      await new Promise<void>((settled) => { checks.set(deviceId, setTimeout(settled, CHANGES_SETTLE_MS).unref()); });
      checks.delete(deviceId);
      await Promise.allSettled(from(deviceId).list().map(({ id }) => hasIt(id, deviceId)));
    },
  };
}
