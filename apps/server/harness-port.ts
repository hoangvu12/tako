/** The port this server's HTTP API listens on. */
export function harnessPort(env: NodeJS.ProcessEnv = process.env): number {
  return Number(env.TAKO_PORT || 8799);
}
