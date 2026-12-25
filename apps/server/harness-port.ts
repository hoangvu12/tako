export function harnessPort(): number {
  return Number(process.env.TAKO_PORT || 8799);
}
