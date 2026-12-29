const WITH_SCHEME = /^(?:https?|ssh|git):\/\//iu;
const SCP_STYLE = /^(?:[^@/:\\\s]+@)?([^/:\\\s]+):(?!\/\/)(.+)$/u;
const WITHOUT_SCHEME = /^(?:[a-z0-9-]+\.)+[a-z]{2,}\/.+$/iu;
const WINDOWS_PATH = /^[a-z]:/iu;

function hostAndPath(url: string): [host: string, path: string] | null {
  const web = WITH_SCHEME.test(url) ? url : WITHOUT_SCHEME.test(url) ? `https://${url}` : undefined;
  if (web) {
    if (!URL.canParse(web)) return null;
    const { hostname, pathname } = new URL(web);
    return [hostname, pathname];
  }
  const [, host, path] = (WINDOWS_PATH.test(url) ? null : SCP_STYLE.exec(url)) ?? [];
  return host && path ? [host, path] : null;
}

const pathOf = (path: string): string => path.replace(/^\/+|\/+$/gu, "").replace(/\.git$/iu, "");

export function repoAddress(url: string): string | undefined {
  const parts = hostAndPath(url.trim());
  const path = parts && pathOf(parts[1]);
  return parts && path?.includes("/") ? `${parts[0]}/${path}`.toLowerCase() : undefined;
}

export function repoName(url: string): string {
  const parts = hostAndPath(url.trim());
  return pathOf(parts?.[1] ?? url).split("/").at(-1)!;
}

export function cloneUrlOf(url: string): string {
  const text = url.trim();
  if (!WITH_SCHEME.test(text) && !WITHOUT_SCHEME.test(text)) return text;
  const parsed = new URL(WITH_SCHEME.test(text) ? text : `https://${text}`);
  if (parsed.protocol === "ssh:") return text;
  parsed.username = "";
  parsed.password = "";
  parsed.search = "";
  parsed.hash = "";
  return parsed.href;
}
