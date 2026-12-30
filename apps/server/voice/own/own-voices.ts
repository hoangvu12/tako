import { existsSync } from "node:fs";
import path from "node:path";

import { COPYING_MODEL_IDS, type CopyingModelId, type OwnVoice, type OwnVoiceCard, type OwnVoiceFromElsewhere, type OwnVoiceMissing, type OwnVoicesAndWorks, type OwnVoiceWork, type Part } from "../../../../packages/shared/own-voices.ts";
import type { VoiceListId, VoicesInUse } from "../../../../packages/shared/wire.ts";
import { voicePrintsOf } from "../../local-voice/likeness.ts";
import { NEUTTS_VOICE_MAKER, POKKA, POKKA_MINI, type LocalShelf } from "../../local-voice/shelf.ts";
import { CallRefused } from "../contract.ts";
import { baseLanguage } from "../languages.ts";
import type { VoicePresetsHere } from "../presets/presets.ts";
import type { PipedVoice } from "../speaking/piped-voice.ts";
import { createAskedByBots, type AskedByBotsDeps, type BotInChat } from "./asked-by-bots.ts";
import { createBestCopy } from "./best-copy.ts";
import { dictationForCopying, type DictationDeps } from "./dictation.ts";
import { voicesOfOtherComputers, type OtherComputersParts } from "./other-computers.ts";
import { toReadIn } from "./sentences.ts";
import { canCopy, createOwnVoiceFiles, isOwnVoice, type Copy, type OwnVoiceFilesParts, type SavedVoice } from "./voices.ts";
import { createOwnVoiceWorks, WorkRefused, type OwnVoiceWorks } from "./works.ts";
import { writeDown } from "./write-down.ts";

type BotVoices = Partial<Record<VoiceListId, string>>;
interface BotThatSpeaks { id: string; name: string; voices?: BotVoices }

export interface OwnVoicesDeps {
  dir: string;
  shelf: Pick<LocalShelf, "file" | "bytesLeft" | "download" | "cancel" | "list" | "runsHere" | "isReady">;
  dictation: Omit<DictationDeps, "shelf">;
  onComputer(): readonly PipedVoice[];
  presets(): Pick<VoicePresetsHere, "speaksWith" | "hearingToDownloadForFirstCalls" | "speakOnThisComputerWith" | "voicesInUse">;
  link: OtherComputersParts["link"];
  bots(): readonly BotThatSpeaks[];
  saveVoices(botId: string, voices: BotVoices): void;
  chats: Omit<AskedByBotsDeps, "voice"> & {
    botIn(threadId: string): string | undefined;
    language(threadId: string): string;
    files(threadId: string): readonly { path: string; name: string }[];
  };
  changed(): void;
  log(line: string): void;
}

export class ChangedSince extends Error {}
export interface CopyAskedByBot { attachment?: string; name?: string; model?: CopyingModelId; forBot?: string }

export interface NowSpeaksWith { botId: string; name: string; voice: string }

const copies = (list: VoiceListId): list is CopyingModelId => COPYING_MODEL_IDS.some((id) => id === list);

export function voicesAfter(before: BotVoices | undefined, picked: BotVoices): BotVoices {
  const { own, ...rest } = { ...before, ...picked };
  return own && (picked.own || !COPYING_MODEL_IDS.some((id) => picked[id])) ? { ...rest, own } : rest;
}

export function createOwnVoices({ dir, shelf, dictation: dictationParts, onComputer, presets, link, bots, saveVoices, chats, changed, log }: OwnVoicesDeps) {
  const dictation = dictationForCopying({ ...dictationParts, shelf });

  const toDownload = (model: string, whatFor: string) =>
    new CallRefused("service", whatFor, { need: { kind: "download", model, bytes: shelf.bytesLeft([model]), downloads: [model] } });

  function heardForAnotherModel(language: string) {
    const isHere = (id: string | undefined) => !id || shelf.bytesLeft([id]) === 0, inUse = dictation.inUse();
    if (inUse && dictation.knows(inUse, language) && isHere(dictation.download(inUse, language))) return inUse;
    const here = dictation.offers(language).filter(({ from }) => from === "local"), ready = here.find(({ bytesLeft }) => bytesLeft === 0) ?? here[0];
    if (!ready) throw new CallRefused("service", "no dictation on this computer knows the language of the recording");
    const file = dictation.download(ready, language)!;
    if (!isHere(file)) throw toDownload(file, "the words of the recording are not written down yet");
    return ready;
  }

  const makesFiles: Omit<OwnVoiceFilesParts, "dir"> = {
    log,
    neuttsVoiceMaker() {
      if (shelf.bytesLeft([NEUTTS_VOICE_MAKER.id])) throw toDownload(NEUTTS_VOICE_MAKER.id, "the part of NeuTTS that copies a voice is not here");
      return shelf.file(NEUTTS_VOICE_MAKER.files[0]!.path);
    },
    writeDown: async (samples, language, signal) => writeDown(samples, dictation.writesDown(heardForAnotherModel(language), language), signal),
  };
  const filesIn = (folder: string) => createOwnVoiceFiles({ ...makesFiles, dir: folder }), voices = filesIn(path.join(dir, "voices"));
  const elsewhere = voicesOfOtherComputers({ dir: path.join(dir, "from-other-computers"), link, here: voices, filesIn });

  const usedBy = (id: string) => bots().filter((bot) => bot.voices?.own === id);
  const onTheWire = (voice: SavedVoice): OwnVoice => ({
    id: voice.id, name: voice.name, madeWith: voice.madeWith, madeAt: voice.madeAt, worksWith: voices.worksWith(voice), usedBy: usedBy(voice.id).map(({ id: botId, name }) => ({ botId, name })),
    recording: voice.recording && { name: voice.recording.name, seconds: voice.recording.seconds },
  });

  const speaking = (model: CopyingModelId) => onComputer().find((one) => one.model.id === model)!;
  const bestFirst = createBestCopy({
    log,
    say: (model, voice, said, signal) => speaking(model).sayWith(voice, said, signal),
    prints: (sounds, rate, signal) => voicePrintsOf(shelf, sounds, rate, signal),
    toSay(model, language) {
      const { sentence: text, language: written } = toReadIn(speaking(model).model.languages.includes(baseLanguage(language)) ? language : "en");
      return { text, language: written };
    },
    writesDownHere(language) {
      const here = dictation.offers(language).find(({ from, bytesLeft }) => from === "local" && bytesLeft === 0);
      return here && ((sound, signal) => writeDown(sound, dictation.writesDown(here, language), signal));
    },
  });

  const asked = createAskedByBots({ ...chats, voice: voices.get });
  const works: OwnVoiceWorks = createOwnVoiceWorks({
    dir: path.join(dir, "works"), voices, shelf, dictation, onTheWire, bots: asked, changed, log,
    bestFirst, copy: (model, fields, signal) => speaking(model).copy(fields, signal),
    calls: {
      speakWithInstead() {
        const speaks = presets().speaksWith();
        return speaks && !copies(speaks.list) ? speaks.name : undefined;
      },
      canSpeakWith(voice) {
        const speaks = presets().speaksWith();
        return voices.worksWith(voice).some((model) => model === speaks?.list);
      },
      hearingToDownload: () => presets().hearingToDownloadForFirstCalls(),
      speakWith: (model) => presets().speakOnThisComputerWith(model),
    },
  });

  const list = (): OwnVoice[] => voices.list().map(onTheWire);
  let toldFromElsewhere: string | undefined;
  async function pickedFromElsewhere(speaks: VoiceListId): Promise<OwnVoiceFromElsewhere[]> {
    const ids = new Set(bots().flatMap(({ voices: picked }) => picked?.own && !voices.get(picked.own) ? [picked.own] : []));
    const answer = await Promise.all([...ids].map(async (id): Promise<OwnVoiceFromElsewhere> => {
      const files = await elsewhere.find(id), voice = files?.get(id);
      return voice ? { id, name: voice.name, canSpeak: files!.worksWith(voice).some((model) => model === speaks) } : { id, missing: elsewhere.whyMissing(id) };
    }));
    toldFromElsewhere = JSON.stringify(answer);
    return answer;
  }
  const found = (id: string): SavedVoice => {
    const voice = voices.get(id);
    if (!voice) throw new WorkRefused(404, "There is no such voice.");
    return voice;
  };

  function resultAt(threadId: string, messageId: string): Extract<OwnVoiceCard, { show: "result" }> {
    const card = chats.cardAt(threadId, messageId);
    if (card?.show !== "result") throw new WorkRefused(404, "There is no such card in this chat.");
    return card;
  }

  function modelFor(language: string, wanted: CopyingModelId | undefined): CopyingModelId {
    if (wanted && !shelf.runsHere(wanted)) throw new WorkRefused(409, "That model can't run on this computer.");
    if (wanted && !canCopy(wanted, language)) throw new WorkRefused(409, "That model can't copy a voice in the language of the recording.");
    const onCalls = presets().speaksWith()?.list;
    if (wanted) return wanted;
    if (onCalls && copies(onCalls) && canCopy(onCalls, language)) return onCalls;
    const onlyPokkaKnows = [POKKA, POKKA_MINI].map(({ languages }) => languages.includes(baseLanguage(language)));
    return onlyPokkaKnows[0] && !onlyPokkaKnows[1] ? "pokka" : "pokka-mini";
  }

  function botHere(id: string): { botId: string; name: string } {
    const bot = bots().find((one) => one.id === id);
    if (!bot) throw new WorkRefused(404, "There is no such bot on this computer.");
    return { botId: bot.id, name: bot.name };
  }

  function soundIn(threadId: string, attachment: string): { path: string; name: string } {
    const file = chats.files(threadId).findLast((one) => [one.path, one.name, path.basename(one.path)].includes(attachment));
    if (!file || !existsSync(file.path)) throw new WorkRefused(404, "There is no such file in this chat. Give its path or name as the chat has it, or leave it out so that the person can record on the card.");
    return file;
  }

  return {
    works,
    botIn: chats.botIn,
    askToCopy: ({ attachment, name, model, forBot }: CopyAskedByBot, by: BotInChat) => works.ask({
      by, name, forBot: botHere(forBot ?? by.botId), read: toReadIn(chats.language(by.threadId)), modelFor: (language) => modelFor(language, model),
      ...(attachment ? { sound: soundIn(by.threadId, attachment) } : {}),
    }),
    show(id: string, forBot: string | undefined, by: BotInChat): void {
      const { name } = found(id);
      asked.show(by, { show: "result", voice: id, name, forBot: botHere(forBot ?? by.botId) });
    },
    toSpeakWith: {
      language: async (id: string) => (await elsewhere.find(id))?.get(id)?.language,
      async forModel(id: string, model: CopyingModelId, copy: Copy, signal: AbortSignal) {
        const files = await elsewhere.find(id), voice = files?.get(id);
        return voice && files!.worksWith(voice).includes(model) ? files!.forModel(id, model, copy, signal) : undefined;
      },
    },
    saidIn: async (id: string): Promise<string | undefined> => (await elsewhere.find(id))?.saidIn(id),
    async modelsFor(id: string): Promise<readonly CopyingModelId[] | OwnVoiceMissing | undefined> {
      if (!isOwnVoice(id)) return undefined;
      const files = await elsewhere.find(id), voice = files?.get(id);
      return voice ? [voice.madeWith, ...files!.worksWith(voice)] : elsewhere.whyMissing(id);
    },
    async changedOn(deviceId: string): Promise<void> {
      await elsewhere.changedOn(deviceId);
      const before = toldFromElsewhere, speaks = presets().speaksWith();
      if (before === undefined || !speaks) return;
      await pickedFromElsewhere(speaks.list);
      if (toldFromElsewhere !== before) changed();
    },
    start(keysRead: Promise<void>): void {
      voices.afterARestart();
      elsewhere.start();
      works.start(keysRead);
    },
    all: (): OwnVoicesAndWorks => ({ voices: list(), works: works.list() }),
    async offeredFor(speaks: VoiceListId): Promise<Omit<NonNullable<VoicesInUse["own"]>, "model">> {
      const fromElsewhere = await pickedFromElsewhere(speaks), offered = copies(speaks) ? { voices: list().filter(({ worksWith }) => worksWith.includes(speaks)), canSpeak: true } : { voices: list(), canSpeak: false };
      return { ...offered, ...(fromElsewhere.length ? { fromElsewhere } : {}) };
    },
    spokenWith(picked: BotVoices | undefined, speaks: VoiceListId): string {
      const own = picked?.own, files = own && elsewhere.holderOf(own), voice = files && files.get(own);
      const canSpeak = voice ? files.worksWith(voice).some((model) => model === speaks) : own && copies(speaks) && elsewhere.mayBeThere(own);
      return own && canSpeak ? own : picked?.[speaks] ?? "";
    },
    workOf(id: string): OwnVoiceWork {
      const voice = found(id), open = works.openFor(voice);
      if (!open && !voice.recording) throw new WorkRefused(404, "The recording of this voice wasn't kept.");
      return works.get(open ?? works.fromVoice(voice));
    },
    recordAgain(threadId: string, messageId: string): Promise<OwnVoiceWork> {
      const { voice: id, forBot } = resultAt(threadId, messageId), { name, madeWith } = found(id);
      return works.ask({ by: { botId: chats.botIn(threadId)!, threadId }, forBot, name, inPlaceOf: id, read: toReadIn(chats.language(threadId)), modelFor: (language) => modelFor(language, canCopy(madeWith, language) ? madeWith : undefined) });
    },
    useOnCard(threadId: string, messageId: string, undo: boolean): OwnVoiceCard {
      const card = resultAt(threadId, messageId), bot = bots().find(({ id }) => id === card.forBot.botId);
      if (!bot) throw new WorkRefused(404, "There is no such bot on this computer.");
      const isUsedFromHere = card.used && !card.used.undone && bot.voices?.own === card.voice;
      if (undo && !isUsedFromHere) throw new ChangedSince("The voice was changed since.");
      const before = isUsedFromHere ? card.used?.before : bot.voices?.own, now = undo ? before && voices.get(before)?.id : found(card.voice).id;
      saveVoices(bot.id, voicesAfter(bot.voices, { own: now ?? "" }));
      const used: OwnVoiceCard = { ...card, used: { ...(before ? { before } : {}), ...(undo ? { undone: true } : {}) } };
      chats.change(threadId, messageId, used);
      return used;
    },
    rename(id: string, name: string): OwnVoice {
      found(id);
      const renamed = onTheWire(voices.rename(id, name)!);
      changed();
      return renamed;
    },
    again(id: string, change: { part?: Part; words?: string }, by?: BotInChat) {
      const voice = found(id);
      if (!voice.recording) throw new WorkRefused(409, "The recording of this voice wasn't kept.");
      return works.again(works.openFor(voice) ?? works.fromVoice(voice), change, by);
    },
    async remove(id: string): Promise<NowSpeaksWith[]> {
      found(id);
      const spoken = usedBy(id);
      for (const work of works.ofVoice(id)) await works.remove(work);
      voices.remove(id);
      for (const bot of spoken) saveVoices(bot.id, voicesAfter(bot.voices, { own: "" }));
      changed();
      const inUse = spoken.length ? await presets().voicesInUse() : null;
      if (!inUse) return [];
      const { list: speaks, voices: readyMade, usual } = inUse, nameOf = (voice: string | null | undefined) => readyMade.find((one) => one.id === voice)?.name;
      return spoken.map(({ id: botId, name, voices: picked }) => ({ botId, name, voice: nameOf(picked?.[speaks]) ?? nameOf(usual) ?? "" }));
    },
  };
}

export type OwnVoices = ReturnType<typeof createOwnVoices>;
