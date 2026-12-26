export interface Frame { at: number; kind: string; threadId?: string; data: any }

export function listen(base: string, onFrame: (frame: Frame) => void): { close(): void } {
  const controller = new AbortController();
  let closed = false;
  const run = async () => {
    while (!closed) {
      try {
        const res = await fetch(`${base}/api/events?screens=off`, { headers: { origin: base, accept: "text/event-stream" }, signal: controller.signal });
        const reader = res.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let cut: number;
          while ((cut = buffer.indexOf("\n\n")) >= 0) {
            const chunk = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            const data = chunk.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
            if (!data) continue;
            const parsed = JSON.parse(data);
            onFrame({ at: Date.now(), kind: parsed.kind, threadId: parsed.threadId ?? parsed.event?.threadId, data: parsed });
          }
        }
      } catch (error) {
        if (!closed) console.error("the event stream dropped, connecting again:", error);
      }
      if (!closed) await new Promise((r) => setTimeout(r, 500));
    }
  };
  void run();
  return { close() { closed = true; controller.abort(); } };
}
