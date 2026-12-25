export function shortPath(p: string, home: string | undefined): string {
  return home && p.startsWith(home) ? `~${p.slice(home.length)}` : p;
}
