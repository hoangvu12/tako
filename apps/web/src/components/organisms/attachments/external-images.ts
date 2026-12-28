import { useSyncExternalStore } from "react";

export function isExternalImageSource(src: string): boolean {
  const value = src.trim();
  // The URL parser drops embedded ASCII tab/LF/CR and treats backslashes as slashes for special schemes.
  const networkSpelling = value.replace(/[\t\n\r]/g, "").replace(/\\/g, "/");
  // Chromium turns `https:host/x` and `https:/host/x` into network requests.
  return networkSpelling.startsWith("//") || /^https?:/i.test(networkSpelling);
}

const approvedExternal = new Set<string>();

const approvalListeners = new Set<() => void>();

export function approveExternalImages(sources: readonly string[]): void {
  for (const source of sources) approvedExternal.add(source);
  for (const listener of approvalListeners) listener();
}

export function useExternalApproval(): (source: string) => boolean {
  const size = () => approvedExternal.size;
  useSyncExternalStore((changed) => {
    approvalListeners.add(changed);
    return () => approvalListeners.delete(changed);
  }, size, size);
  return (source) => approvedExternal.has(source);
}

export function needsExternalApproval(src: string, filePath: string | undefined, approved: (source: string) => boolean): boolean {
  return !filePath && isExternalImageSource(src) && !approved(src);
}
