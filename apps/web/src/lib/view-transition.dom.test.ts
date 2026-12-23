// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { withViewTransition } from "@/components/onboarding/view-transition";

function skippedTransition(update: () => void, name: string, message: string): ViewTransition {
  update();
  const reason = new DOMException(message, name);
  const ready = Promise.reject(reason);
  const finished = Promise.reject(reason);
  const updateCallbackDone = Promise.reject(reason);
  return { ready, finished, updateCallbackDone, skipTransition: () => {}, types: new Set() } as unknown as ViewTransition;
}

async function unhandledDuring(run: () => void): Promise<unknown[]> {
  const seen: unknown[] = [];
  const listener = (reason: unknown) => seen.push(reason);
  process.on("unhandledRejection", listener);
  try {
    run();
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    process.off("unhandledRejection", listener);
  }
  return seen;
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (document as { startViewTransition?: unknown }).startViewTransition;
});

describe("a skipped or aborted view transition", () => {
  it("still applies the change and leaves no unhandled rejection (AbortError, InvalidStateError)", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    for (const [name, message] of [["AbortError", "Transition was skipped"], ["InvalidStateError", "Transition was aborted because of invalid state"]]) {
      (document as { startViewTransition?: unknown }).startViewTransition = (update: () => void) => skippedTransition(update, name, message);
      let applied = false;
      const seen = await unhandledDuring(() => { withViewTransition(() => { applied = true; }); });
      expect(applied).toBe(true);
      expect(seen).toEqual([]);
    }
  });
});
