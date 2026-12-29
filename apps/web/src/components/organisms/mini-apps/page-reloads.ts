const reloads = new Map<string, () => void>();

export function offerPageReload(messageId: string, reload: () => void): () => void {
  reloads.set(messageId, reload);
  return () => { if (reloads.get(messageId) === reload) reloads.delete(messageId); };
}

export const reloadPage = (messageId: string): void => reloads.get(messageId)?.();
