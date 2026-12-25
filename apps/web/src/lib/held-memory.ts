import { api } from "@/state/store";

const CHUNKS_PER_REQUEST = 10;

export async function holdMemory(botId: string, from: string, chunks: readonly string[]): Promise<void> {
  for (let at = 0; at < chunks.length; at += CHUNKS_PER_REQUEST) {
    await api(`/api/bots/${encodeURIComponent(botId)}/library/held`, { method: "POST", body: JSON.stringify({ from, chunks: chunks.slice(at, at + CHUNKS_PER_REQUEST) }) });
  }
}
