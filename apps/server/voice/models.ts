import { MODEL_USES, type ModelUse, type VoiceModel, type VoiceModels } from "../../../packages/shared/voice-services.ts";
import { CallRefused, type KeyedCallService, type ListedModel, type ModelShelf, type Picks, type VoiceServiceId } from "./contract.ts";
import type { DictationService } from "./dictation/contract.ts";
import { refusedBy } from "./service-socket.ts";

/** Models that a service lists and that failed a call Tako held with them: when that was seen, and what the service said or did. */
export type ListedButFailsCalls = Readonly<Record<string, { seenOn: string; whatHappened: string }>>;

const LIST_ANSWER_MS = 10_000;

export interface DatedShelf extends ModelShelf { models: readonly ListedModel[] }

export function datedShelf(recommended: ListedModel, ...others: readonly ListedModel[]): DatedShelf {
  const models = [recommended, ...others];
  return { recommended, models, read: async () => models, lastReadOrAsIs: (id) => models.find((model) => model.id === id) };
}

export function liveShelf(recommended: ListedModel, list: (key: string, signal: AbortSignal) => Promise<readonly ListedModel[]>, failing: ListedButFailsCalls = {}): ModelShelf {
  let last: { key: string; models: readonly ListedModel[] } | null = null;
  return {
    recommended,
    read: async (key, signal) => {
      const models = (await list(key, signal)).filter(({ id }) => !Object.hasOwn(failing, id));
      last = { key, models };
      return models;
    },
    lastReadOrAsIs: (id, key) => {
      if (Object.hasOwn(failing, id)) return undefined;
      return last?.key === key ? last.models.find((model) => model.id === id) : { id, name: id };
    },
  };
}

const readBeside = (shelf: ModelShelf, key: string): void => void shelf.read(key, AbortSignal.timeout(LIST_ANSWER_MS)).catch(() => {});

const found = (shelf: ModelShelf, picked: string | undefined, key: string): ListedModel =>
  (picked && picked !== shelf.recommended.id && shelf.lastReadOrAsIs(picked, key)) || shelf.recommended;

export function modelToUse(shelf: ModelShelf, picked: string | undefined, key: string): ListedModel {
  if (picked) readBeside(shelf, key);
  return found(shelf, picked, key);
}

export interface Shelves {
  services: readonly Pick<KeyedCallService, "id" | "models">[];
  dictation: readonly Pick<DictationService, "id" | "models">[];
  key(id: VoiceServiceId): string;
  picks(id: VoiceServiceId): Picks;
}

export const shelfOf = ({ services, dictation }: Pick<Shelves, "services" | "dictation">, id: string, use: ModelUse): ModelShelf | undefined =>
  use === "hearing" ? dictation.find((one) => one.id === id)?.models : services.find((one) => one.id === id)?.models[use];

export function readPickedLists(shelves: Shelves): void {
  for (const { id } of shelves.services) {
    const key = shelves.key(id), picks = shelves.picks(id);
    for (const use of MODEL_USES) {
      const shelf = picks[use] && shelfOf(shelves, id, use);
      if (key && shelf) readBeside(shelf, key);
    }
  }
}

export const troubleIn = (error: unknown): "key" | "network" | "service" => {
  const why = error instanceof CallRefused ? error.why : "network";
  return why === "refused" ? "key" : why === "network" ? "network" : "service";
};

const onTheWire = ({ id, name, price }: ListedModel): VoiceModel => ({ id, name, ...(price ? { price } : {}) });

export async function modelsOn(shelf: ModelShelf, picked: string | undefined, key: string, signal: AbortSignal): Promise<VoiceModels> {
  const read = await shelf.read(key, signal).then((models) => ({ models }), (error: unknown) => ({ trouble: troubleIn(error) }));
  const { recommended } = shelf, inUse = found(shelf, picked, key);
  const others = ("models" in read ? read.models : [inUse]).filter(({ id }) => id !== recommended.id);
  return {
    recommended: recommended.id, picked: picked ?? null, models: [recommended, ...others].map(onTheWire), inUse: inUse.id,
    ...(picked && inUse.id !== picked ? { dropped: true } : {}),
    ...("trouble" in read ? { trouble: read.trouble } : {}),
  };
}

export async function everyPage<Page>(first: string, headers: Record<string, string>, signal: AbortSignal, next: (page: Page) => string | undefined): Promise<Page[]> {
  const pages: Page[] = [];
  let url: string | undefined = first;
  while (url) {
    const response: Response = await fetch(url, { headers, redirect: "error", signal }).catch(() => { throw new CallRefused("network", "no answer"); });
    if (!response.ok) {
      const said = await response.text().catch(() => "");
      // Google answers a wrong key with 400 and says so in the text.
      const wrongKey = response.status === 400 && /api.?key/i.test(said);
      throw new CallRefused(wrongKey ? "refused" : refusedBy(response.status), `HTTP ${response.status}`);
    }
    const page = await response.json().catch(() => { throw new CallRefused("service", "unreadable answer"); }) as Page;
    pages.push(page);
    url = next(page);
  }
  return pages;
}
