const slowHost = process.platform === "win32";
const filesShareCpu = Number(process.env.DUSK_VITEST_WORKERS) > 1;
export const HOST_TIMEOUT_FACTOR = slowHost || filesShareCpu ? 2 : 1;

export function hostTimeout(ms: number): number {
  return ms * HOST_TIMEOUT_FACTOR;
}
