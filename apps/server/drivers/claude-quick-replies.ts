import { randomUUID } from "node:crypto";
import type { SteerAside } from "../contracts.ts";

const CAPABILITY_WAIT_MS = 5_000;

export function claudeQuickReplies(writeControl: (frame: unknown) => Promise<boolean>) {
  const requestId = randomUUID();
  let know!: (supported: boolean) => void;
  const supported = new Promise<boolean>((resolve) => { know = resolve; });
  let asked = false;
  const asides = new Map<string, SteerAside>();
  const drop = () => {
    for (const aside of asides.values()) aside.cancel();
    asides.clear();
  };
  return {
    supported,
    asides,
    drop,
    ask(): void {
      if (asked) return;
      asked = true;
      void writeControl({ type: "control_request", request_id: requestId, request: { subtype: "initialize" } }).then((written) => { if (!written) know(false); });
      setTimeout(() => know(false), CAPABILITY_WAIT_MS).unref?.();
    },
    answers(frame: { type?: unknown; response?: { request_id?: unknown; subtype?: unknown; response?: { capabilities?: unknown } } } | null): boolean {
      if (frame?.type !== "control_response" || frame.response?.request_id !== requestId) return false;
      const capabilities = frame.response.response?.capabilities;
      know(frame.response.subtype === "success" && Array.isArray(capabilities) && capabilities.includes("quick_reply_v1"));
      return true;
    },
    read(uuid: string): void {
      asides.get(uuid)?.cancel();
      asides.delete(uuid);
    },
    close(): void {
      know(false);
      drop();
    },
  };
}
