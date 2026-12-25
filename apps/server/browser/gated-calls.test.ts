import { describe, expect, it, vi } from "vite-plus/test";

import { attachesToChrome } from "../browser-runtime.ts";
import type { ListenerOwnership } from "./egress/ownership.ts";
import type { EgressHost } from "./egress/policy.ts";
import { REDDIT_REFUSAL } from "./egress/reddit.ts";
import { BrowserEgress, OwnListeners } from "./egress/registry.ts";
import { gatedAgentRpc } from "./gated-calls.ts";

const SPEC = { command: "agent-browser", args: ["mcp"], env: {} };
const ATTACHED = { ...SPEC, env: { AGENT_BROWSER_CDP: "http://127.0.0.1:9333" } };

/** As apps/server/host/browser.ts wires it. */
function onHost(host: EgressHost) {
  const egress = new BrowserEgress();
  egress.configure({ host, config: () => ({}), ownership: { botOwned: async () => false } as unknown as ListenerOwnership, listeners: new OwnListeners(host, { env: {}, streamPorts: () => [], devToolsPorts: () => [] }) });
  const agentRpc = vi.fn(async () => "answer");
  return { agentRpc, call: gatedAgentRpc({ agentRpc }, { refusal: (spec, params) => (attachesToChrome(spec.env) ? null : egress.callRefusal(params)) }) };
}

const OPENS_REDDIT = [
  { name: "agent_browser_open", arguments: { url: "https://www.reddit.com/r/test/" } },
  { name: "agent_browser_navigate", arguments: { url: "old.reddit.com/r/test" } },
  { name: "agent_browser_tabs", arguments: { action: "new", url: "https://i.redd.it/a.png" } },
  { name: "agent_browser_tab_new", arguments: { url: "https://www.reddit.com/" } },
];

describe("a bot's calls to its browser", () => {
  it("are told why a cloud browser doesn't open Reddit, without reaching it", async () => {
    const { agentRpc, call } = onHost("cloud");
    for (const opens of OPENS_REDDIT) {
      await expect(call("s", SPEC, "tools/call", opens), opens.name).resolves.toEqual({ isError: true, content: [{ type: "text", text: REDDIT_REFUSAL }] });
    }
    expect(agentRpc).not.toHaveBeenCalled();
    await expect(call("s", SPEC, "tools/call", { name: "agent_browser_open", arguments: { url: "https://example.com/" } })).resolves.toBe("answer");
    await expect(call("s", SPEC, "tools/list", {})).resolves.toBe("answer");
  });

  it("open Reddit on the desktop, on a self-hosted server and in the person's own Chrome", async () => {
    for (const host of ["desktop", "server"] as const) {
      const { call } = onHost(host);
      for (const opens of OPENS_REDDIT) await expect(call("s", SPEC, "tools/call", opens)).resolves.toBe("answer");
    }
    await expect(onHost("cloud").call("s", ATTACHED, "tools/call", OPENS_REDDIT[0])).resolves.toBe("answer");
  });
});
