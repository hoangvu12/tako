export function nameOrder(names: readonly string[], locale: string): string[] {
  return [...names].sort((a, b) => a.localeCompare(b, locale));
}
