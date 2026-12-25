export const DEFAULT_MAC_ARCHES = ["arm64", "x64"];

export function resolveMacArches(env = process.env) {
  const raw = env.TAKO_MAC_ARCHES;
  if (raw === undefined) return [...DEFAULT_MAC_ARCHES];
  const arches = raw.split(",").map((arch) => arch.trim()).filter(Boolean);
  if (arches.length === 0) {
    throw new Error(
      "TAKO_MAC_ARCHES is empty; omit the variable to stage arm64 and x64",
    );
  }
  if (env.TAKO_MAC_ARCHES_PARTIAL !== "1") {
    const missing = DEFAULT_MAC_ARCHES.filter((arch) => !arches.includes(arch));
    if (missing.length) {
      throw new Error(
        `TAKO_MAC_ARCHES omits ${missing.join(", ")} but electron-builder packages both arm64 and x64. Set TAKO_MAC_ARCHES_PARTIAL=1 for a one-arch local stage.`,
      );
    }
  }
  return arches;
}
