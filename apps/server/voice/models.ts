import type { VoiceModel, VoiceModels } from "../../../packages/shared/voice-services.ts";
import { CallRefused, type ListedModel, type ModelShelf } from "./contract.ts";
import { refusedBy } from "./service-socket.ts";

/** Models that a service lists and that failed a call Tako held with them: when that was seen, and what the service said or did. */
export type SeenFailing = Readonly<Record<string, { seen: string; what: string }>>;

const LIST_BEFORE_START_MS = 3_000;

export const datedShelf = (recommended: VoiceModel, ...others: readonly VoiceModel[]): ModelShelf => ({ recommended, list: async () => [recommended, ...others] });

export async function modelToUse({ recommended, list }: ModelShelf, picked: string | undefined, key: string, signal: AbortSignal): Promise<ListedModel> {
  if (!picked || picked === recommended.id) return recommended;
  try {
    return (await list(key, AbortSignal.any([signal, AbortSignal.timeout(LIST_BEFORE_START_MS)]))).find(({ id }) => id === picked) ?? recommended;
  } catch {
    return { id: picked, name: picked };
  }
}

export const troubleIn = (error: unknown): "key" | "network" | "service" => {
  const why = error instanceof CallRefused ? error.why : "network";
  return why === "refused" ? "key" : why === "network" ? "network" : "service";
};

const onTheWire = ({ id, name, price }: ListedModel): VoiceModel => ({ id, name, ...(price ? { price } : {}) });

export async function modelsOn({ recommended, list }: ModelShelf, picked: string | undefined, key: string, signal: AbortSignal): Promise<VoiceModels> {
  const answer = { recommended: recommended.id, picked: picked ?? null };
  try {
    const others = (await list(key, signal)).filter(({ id }) => id !== recommended.id);
    const dropped = picked !== undefined && picked !== recommended.id && !others.some(({ id }) => id === picked);
    return { ...answer, models: [recommended, ...others].map(onTheWire), inUse: dropped ? recommended.id : picked ?? recommended.id, ...(dropped ? { dropped } : {}) };
  } catch (error) {
    const own = picked && picked !== recommended.id ? [{ id: picked, name: picked }] : [];
    return { ...answer, models: [onTheWire(recommended), ...own], inUse: picked ?? recommended.id, trouble: troubleIn(error) };
  }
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
