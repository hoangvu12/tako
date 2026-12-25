export function shortPath(p: string, home: string | undefined): string {
  return home && p.startsWith(home) && /^($|[/\\])/.test(p.slice(home.length)) ? `~${p.slice(home.length)}` : p;
}
