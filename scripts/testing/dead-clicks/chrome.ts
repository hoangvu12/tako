import { join } from "node:path";
import { NO_SCROLLBARS, openChromeTab } from "../chat-gallery/cdp.ts";

export interface ChromeTab {
  evaluate<T = unknown>(expression: string): Promise<T>;
  navigate(url: string, ready: string, timeoutMs?: number): Promise<void>;
  viewport(width: number, height: number): Promise<void>;
  dialogs: string[];
  close(): Promise<void>;
}

export async function openChrome(binary: string, home: string): Promise<ChromeTab> {
  const tab = await openChromeTab(binary, join(home, "dead-clicks-chrome"), home, [NO_SCROLLBARS]);
  const { request, evaluate } = tab;
  const dialogs: string[] = [];
  tab.on((method, params) => {
    if (method !== "Page.javascriptDialogOpening") return;
    dialogs.push(String(params.message).slice(0, 120));
    // a native dialog blocks the page until answered (Chrome DevTools Protocol); cancel it, as a person backing out would
    void request("Page.handleJavaScriptDialog", { accept: false }).catch(() => undefined);
  });
  // a reload must not leave the run on a native "leave site?" prompt
  await request("Page.addScriptToEvaluateOnNewDocument", { source: "window.onbeforeunload = null; addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true);" });
  await request("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  return {
    evaluate,
    dialogs,
    async viewport(width, height) { await request("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }); },
    async navigate(url, ready, timeoutMs = 60_000) {
      await request("Page.navigate", { url });
      const until = Date.now() + timeoutMs;
      while (!(await evaluate(`Boolean(document.querySelector(${JSON.stringify(ready)}))`).catch(() => false))) {
        if (Date.now() > until) {
          const shown = await evaluate(`(document.body?.innerText ?? "").replace(/\\s+/g, " ").slice(0, 300)`).catch((error: Error) => `unreadable: ${error.message}`);
          throw new Error(`${url} never showed ${ready}; the page showed: ${shown || "nothing"}`);
        }
        await new Promise((done) => setTimeout(done, 200));
      }
      await evaluate("document.fonts.ready.then(() => new Promise((done) => setTimeout(done, 300)))");
    },
    close: tab.close,
  };
}
