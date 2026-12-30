import { expect, it, vi } from "vite-plus/test";

import { probeWithTheOneKindOfScript } from "./routine-script-carry-over.ts";

it.each([
  "return event.title;",
  "const app = event.app;\nreturn app;",
  "const app = (name) => name;\nreturn app(event.title);",
])("leaves an event's script that calls no app as it was saved: %s", (code) => {
  expect(probeWithTheOneKindOfScript({ kind: "event", code })).toEqual({ kind: "event", code });
});

it.each(["app(", "app ("])("gives an event's script that calls an app the way to call it: %s", async (call) => {
  const { code } = probeWithTheOneKindOfScript({ kind: "event", code: `return ${call}"gmail", "search", {});` }) as { code: string };
  const called = vi.fn(async () => "found");
  expect(await new Function("tako", code)(called)).toBe("found");
  expect(called).toHaveBeenCalledWith("run_app_action", { app: "gmail", action: "search", input: {} });
});
