export async function waitForLocalVmReady<T extends { ready: boolean; container: string; problem: string | null }>(
  initial: T,
  read: () => Promise<T>,
  timeoutMs = 60_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let status = initial;
  while (!status.ready && status.container === "running" && Date.now() < deadline) {
    await new Promise<void>((resolve) => { window.setTimeout(resolve, 2_000); });
    status = await read();
  }
  return status;
}
