import type { Bot, InstanceInfo } from "@/state/store";

export const DESKTOP = {
  ready: true,
  capabilities: {
    host: { platform: "darwin", label: "Host", session: "unknown", packaged: true, homeDir: "/Users/me" },
    windowChrome: "native",
    dictation: { available: false, engine: "none", onDevice: false },
  },
};

export const engine = {
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription",
  snapshot: { state: "available", version: "1", authenticated: true },
  models: { default: "m", options: [{ id: "m", label: "M" }] },
  capabilities: { computerMcp: true, browserMcp: true },
} as InstanceInfo;

export const makeBot = (patch: Partial<Bot> = {}): Bot => ({
  id: "scout", threadId: "thread", name: "Scout", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: "claude", model: "m" },
  tasks: [{ threadId: "thread", title: "Thread", createdAt: 1 }],
  ...patch,
}) as unknown as Bot;

export const PINNED_TO_CLOUD: Bot["tasks"] = [{ threadId: "thread", title: "Thread", createdAt: 1, surface: "cloud" }];
