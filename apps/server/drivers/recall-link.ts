type Hit = Record<string, unknown>;

export function recallLink(hit: Hit): string {
  if (hit.current || typeof hit.task !== "string" || !hit.task || typeof hit.threadId !== "string") return "";
  return ` · link [#${hit.task.replace(/[[\]\\]/g, "\\$&")}](tako://thread/${encodeURIComponent(hit.threadId)})`;
}
