export function outsideDriven(threadId: string, records: {
  marked(threadId: string): boolean;
  webhookRun(threadId: string): boolean;
  webhookPosted(threadId: string): boolean;
}): boolean {
  return records.marked(threadId) || records.webhookRun(threadId) || records.webhookPosted(threadId);
}
