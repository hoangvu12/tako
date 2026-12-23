/** What the phone calls this computer: its name in Settings › Computer › Devices, read from the harness's /api/config. */
export function machineNameFromConfig(config: unknown): string {
  const name = (config as { computerName?: unknown } | null)?.computerName;
  return typeof name === "string" ? name.trim() : "";
}
