import { answerOf } from "@/state/api";
import { sendUpload } from "@/lib/upload-request";
import type { CopyingModelId, OwnVoice, OwnVoicesAndWorks, OwnVoiceWork, Part } from "../../../../../packages/shared/own-voices";
import type { LanguageToReadIn } from "../../../../../packages/shared/own-voice-sentences";
import type { Hears } from "../../../../../packages/shared/voice-presets";
import { snapshotArrays } from "../api";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead } from "./use-read";
import { askVoiceAgain } from "./voice";

const PATH = "/api/voice/own", WORKS = `${PATH}/works`;
const OWN_VOICES: Read<OwnVoicesAndWorks> = {
  path: PATH, due: { on: ["own-voices"] }, alwaysOfThisServer: true, answer: (body) => snapshotArrays(body as OwnVoicesAndWorks, "voices", "works"),
};
const voice = (id: string) => `${PATH}/${encodeURIComponent(id)}`;
const work = (id: string) => `${WORKS}/${encodeURIComponent(id)}`;

export interface Sound { name: string; body: Blob; read?: { sentence: string; language: LanguageToReadIn } }
export interface Yes { name: string; model: CopyingModelId; keepRecording: boolean; dictation?: Hears }

const withWork = (kept: OwnVoicesAndWorks, now: OwnVoiceWork): OwnVoicesAndWorks =>
  ({ ...kept, works: kept.works.some(({ id }) => id === now.id) ? kept.works.map((one) => (one.id === now.id ? now : one)) : [...kept.works, now] });

export const soundOfWork = (id: string, part?: Part): string => `${work(id)}/sound${part ? `?from=${part.from}&to=${part.to}` : ""}`;

export function useOwnVoices(isWanted = true) {
  const { value, askAgain } = useRead(isWanted ? OWN_VOICES : null);
  const { saveForReply } = useChanges(OWN_VOICES, "only this read");
  const ofWork = (id: string, act: string, body: object) =>
    saveForReply<OwnVoiceWork>({ of: id, path: `${work(id)}/${act}`, method: "POST", body, replied: withWork });
  return {
    value,
    async send({ name, body, read }: Sound, to: { model: CopyingModelId } | { work: string }, stop: AbortSignal): Promise<string> {
      const asked = new URLSearchParams({ name });
      if ("model" in to) asked.set("model", to.model);
      if (read) { asked.set("read", read.sentence); asked.set("language", read.language); }
      const path = "work" in to ? `${work(to.work)}/recording` : WORKS;
      const { id } = await answerOf<OwnVoiceWork>(await sendUpload(`${path}?${asked}`, { method: "work" in to ? "PUT" : "POST", headers: { "content-type": body.type || "application/octet-stream" }, body, signal: stop }));
      await askAgain();
      return id;
    },
    make: (id: string, yes: Yes) => ofWork(id, "make", { ...yes, speakerAgreed: true }),
    goOnWith: (id: string, dictation: Hears) => ofWork(id, "dictation", { dictation }),
    makeAgain: (id: string, how: { part?: Part; words?: string } = {}) => ofWork(id, "again", how),
    wordsOf: (id: string, part: Part) => saveForReply<{ words: string }>({ of: `${id}/words`, path: `${work(id)}/words`, method: "POST", body: { part } }).then(({ words }) => words),
    rename: (id: string, name: string) => saveForReply<OwnVoice>({
      of: id, path: voice(id), method: "PATCH", body: { name }, replied: (kept, now) => ({ ...kept, voices: kept.voices.map((one) => (one.id === id ? now : one)) }),
    }).finally(askVoiceAgain),
    remove: (id: string) => saveForReply<unknown>({ of: id, path: voice(id), method: "DELETE", replied: (kept) => ({ ...kept, voices: kept.voices.filter((one) => one.id !== id) }) }).finally(askVoiceAgain),
    end: (id: string) => saveForReply<unknown>({ of: id, path: work(id), method: "DELETE", replied: (kept) => ({ ...kept, works: kept.works.filter((one) => one.id !== id) }) }),
  };
}
