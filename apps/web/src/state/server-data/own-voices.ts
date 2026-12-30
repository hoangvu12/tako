import { answerOf } from "@/state/api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { pathOnDevice } from "@/lib/on-device";
import { sendUpload } from "@/lib/upload-request";
import type { CopyingModelId, OwnVoice, OwnVoiceCard, OwnVoicesAndWorks, OwnVoiceWork, Part } from "../../../../../packages/shared/own-voices";
import type { LanguageToReadIn } from "../../../../../packages/shared/own-voice-sentences";
import type { Hears } from "../../../../../packages/shared/voice-presets";
import { snapshotArrays } from "../api";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useAskedDevice, useRead } from "./use-read";
import { askVoiceAgain, useOfferedParts } from "./voice";

const PATH = "/api/voice/own", WORKS = `${PATH}/works`;
const OF_THE_BOTS_COMPUTER: Read<OwnVoicesAndWorks> = {
  path: PATH, due: { on: ["own-voices"] }, answer: (body) => snapshotArrays(body as OwnVoicesAndWorks, "voices", "works"),
};
const OF_THIS_SERVER: Read<OwnVoicesAndWorks> = { ...OF_THE_BOTS_COMPUTER, alwaysOfThisServer: true };
const voice = (id: string) => `${PATH}/${encodeURIComponent(id)}`;
const work = (id: string) => `${WORKS}/${encodeURIComponent(id)}`;

export interface Sound { name: string; body: Blob; read?: { sentence: string; language: LanguageToReadIn } }
export interface Yes { name: string; model: CopyingModelId; keepRecording: boolean; dictation?: Hears }

const withWork = (kept: OwnVoicesAndWorks, now: OwnVoiceWork): OwnVoicesAndWorks =>
  ({ ...kept, works: kept.works.some(({ id }) => id === now.id) ? kept.works.map((one) => (one.id === now.id ? now : one)) : [...kept.works, now] });

const workOfVoice = (id: string): Read<OwnVoiceWork> => ({ path: `${voice(id)}/work`, due: { on: ["own-voices"] }, answer: (body) => body as OwnVoiceWork });
export const useWorkOfVoice = (id: string | null) => useRead(id === null ? null : workOfVoice(id));

export interface CardPlace { threadId: string; messageId: string }

export type SoundOf = (work: string, part?: Part) => string;

export function useOwnVoices({ isWanted = true, onBotsComputer = false } = {}) {
  const read = onBotsComputer ? OF_THE_BOTS_COMPUTER : OF_THIS_SERVER, device = useAskedDevice(read);
  const { value, isNewest, failed, askAgain } = useRead(isWanted ? read : null);
  const { saveForReply } = useChanges(read, "only this read");
  const onItsDevice = (path: string) => (device === THIS_DEVICE ? path : pathOnDevice(path, device));
  const soundOf: SoundOf = (id, part) => onItsDevice(`${work(id)}/sound${part ? `?from=${part.from}&to=${part.to}` : ""}`);
  const ofWork = (id: string, act: string, body: object) =>
    saveForReply<OwnVoiceWork>({ of: id, path: `${work(id)}/${act}`, method: "POST", body, replied: withWork });
  return {
    value, isNewest, failed, askAgain, soundOf,
    async send({ name, body, read: sentence }: Sound, to: { model: CopyingModelId } | { work: string }, stop?: AbortSignal): Promise<string> {
      const asked = new URLSearchParams({ name });
      if ("model" in to) asked.set("model", to.model);
      if (sentence) { asked.set("read", sentence.sentence); asked.set("language", sentence.language); }
      const path = "work" in to ? `${work(to.work)}/recording` : WORKS;
      const { id } = await answerOf<OwnVoiceWork>(await sendUpload(onItsDevice(`${path}?${asked}`), { method: "work" in to ? "PUT" : "POST", headers: { "content-type": body.type || "application/octet-stream" }, body, signal: stop }));
      await askAgain();
      return id;
    },
    make: (id: string, yes: Yes) => ofWork(id, "make", { ...yes, speakerAgreed: true }),
    goOnWith: (id: string, dictation: Hears) => ofWork(id, "dictation", { dictation }),
    makeAgain: (id: string, how: { part?: Part; words?: string } = {}) => ofWork(id, "again", how),
    wordsOf: (id: string, part: Part) => saveForReply<{ words: string }>({ of: `${id}/words`, path: `${work(id)}/words`, method: "POST", body: { part } }).then(({ words }) => words),
    onCard: ({ threadId, messageId }: CardPlace) => {
      const change = (act: "use" | "record-again", body: object = {}) =>
        saveForReply<{ card?: OwnVoiceCard }>({ of: messageId, path: `/api/threads/${encodeURIComponent(threadId)}/own-voice/${encodeURIComponent(messageId)}/${act}`, method: "POST", body, onDevice: THIS_DEVICE });
      return { use: () => change("use"), undo: () => change("use", { undo: true }), recordAgain: () => change("record-again") };
    },
    rename: (id: string, name: string) => saveForReply<OwnVoice>({
      of: id, path: voice(id), method: "PATCH", body: { name }, replied: (kept, now) => ({ ...kept, voices: kept.voices.map((one) => (one.id === id ? now : one)) }),
    }).finally(askVoiceAgain),
    remove: (id: string) => saveForReply<unknown>({ of: id, path: voice(id), method: "DELETE", replied: (kept) => ({ ...kept, voices: kept.voices.filter((one) => one.id !== id) }) }).finally(askVoiceAgain),
    end: (id: string) => saveForReply<unknown>({ of: id, path: work(id), method: "DELETE", replied: (kept) => ({ ...kept, works: kept.works.filter((one) => one.id !== id) }) }),
  };
}

export function useOwnVoicesInSettings(): { value: OwnVoicesAndWorks | null; isArriving: boolean } {
  const parts = useOfferedParts();
  const aModelCopiesVoices = parts.value?.speaks.some(({ models }) => models.some(({ onComputer }) => onComputer?.copiesVoices)) ?? false;
  const { value, failed } = useOwnVoices({ isWanted: aModelCopiesVoices });
  return { value, isArriving: parts.value ? aModelCopiesVoices && !value && !failed : !parts.failed };
}
