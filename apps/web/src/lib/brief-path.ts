const HOME = /^(?:\/(?:Users|home)\/[^/]+(?=\/)|[a-z]:\\Users\\[^\\]+(?=\\))/iu;

export const separatorOf = (path: string): string => (path.includes("\\") ? "\\" : "/");

export function briefPath(path: string): string {
  const separator = separatorOf(path);
  const [start, ...folders] = (path.endsWith(separator) ? path : path + separator).replace(HOME, "~").split(separator);
  const below = folders.filter(Boolean);
  if (!below.length) return start || separator;
  return [start, ...(below.length > 2 ? ["…", ...below.slice(-2)] : below)].join(separator);
}
