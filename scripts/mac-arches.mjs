export const DEFAULT_MAC_ARCHES = ["arm64", "x64"];

/** Which Macs to stage native files for. electron-builder packages both arches
 *  unless the caller opts into a one-arch local stage. An empty override
 *  is never a silent no-op. */
export function resolveMacArches(env = process.env) {
  const raw = env.DUSK_MAC_ARCHES;
  if (raw === undefined) return [...DEFAULT_MAC_ARCHES];
  const arches = raw.split(",").map((arch) => arch.trim()).filter(Boolean);
  if (arches.length === 0) {
    throw new Error(
      "DUSK_MAC_ARCHES is empty; omit the variable to stage arm64 and x64",
    );
  }
  if (env.DUSK_MAC_ARCHES_PARTIAL !== "1") {
    const missing = DEFAULT_MAC_ARCHES.filter((arch) => !arches.includes(arch));
    if (missing.length) {
      throw new Error(
        `DUSK_MAC_ARCHES omits ${missing.join(", ")} but electron-builder packages both arm64 and x64. Set DUSK_MAC_ARCHES_PARTIAL=1 for a one-arch local stage.`,
      );
    }
  }
  return arches;
}
