/** CapacitorHttp 8.6 sends every request but GET, HEAD, OPTIONS and TRACE through URLSession without its AbortSignal, with a 600 s timeout. */
export function honorAbort(send: typeof fetch): typeof fetch {
  return (input, init) => {
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    if (!signal) return send(input, init);
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise<Response>((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      send(input, init).then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
  };
}

export function installNativeAbort(): void {
  window.fetch = honorAbort(window.fetch.bind(window));
}
