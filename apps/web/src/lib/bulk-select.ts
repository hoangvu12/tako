export type DeleteRefusal = { threadId: string; reason: "not-found" | "busy" };
export type DeleteResponse = { deleted: string[]; refused: DeleteRefusal[] };

export const BULK_DELETE_CHUNK = 200;

export const isIdle = (row: { busy?: boolean; activity?: string }): boolean =>
  row.activity !== "working" && !row.busy;

export function chunkIds(ids: readonly string[]): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += BULK_DELETE_CHUNK) chunks.push(ids.slice(i, i + BULK_DELETE_CHUNK));
  return chunks;
}

export function summarizeDelete(responses: readonly DeleteResponse[]): { deleted: number; busy: number; missing: number } {
  const summary = { deleted: 0, busy: 0, missing: 0 };
  for (const response of responses) {
    summary.deleted += response.deleted.length;
    for (const refusal of response.refused) {
      if (refusal.reason === "busy") summary.busy++; else summary.missing++;
    }
  }
  return summary;
}
