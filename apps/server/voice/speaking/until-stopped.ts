export async function untilStopped<T>(work: Promise<T>, stop: AbortSignal): Promise<T> {
  let leave = () => {};
  const stopped = new Promise<never>((_resolve, reject) => {
    leave = () => reject(stop.reason);
    stop.addEventListener("abort", leave, { once: true });
    if (stop.aborted) leave();
  });
  try { return await Promise.race([work, stopped]); }
  finally { stop.removeEventListener("abort", leave); }
}
