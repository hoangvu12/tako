export function clip(text: string, max: number): string {
  const value = text.trim();
  if (value.length <= max) return value;
  let cut = Math.max(0, max - 1);
  if (cut > 0 && /[\ud800-\udbff]/.test(value[cut - 1]!)) cut -= 1;
  return `${value.slice(0, cut).trimEnd()}…`;
}

export const oneLine = (value: string, max: number): string => clip(value.replace(/\s+/g, " "), max);
