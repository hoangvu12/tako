export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function soulPatchFor(value: string, limit: number): { soul: string } | null {
  return utf8Bytes(value) > limit ? null : { soul: value };
}
