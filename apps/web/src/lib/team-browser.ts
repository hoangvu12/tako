export function withBrowserScope(path: string, scope: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(scope).toString();
  return query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path;
}
