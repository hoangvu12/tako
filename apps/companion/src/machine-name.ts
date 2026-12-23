export function machineNameFromConfig(config: unknown): string {
  const name = (config as { computerName?: unknown } | null)?.computerName;
  return typeof name === "string" ? name.trim() : "";
}
