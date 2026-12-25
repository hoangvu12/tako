import { describe, expect, it } from "vite-plus/test";
import { applyWorkspaceClientState, collectWorkspaceClientState } from "./workspace-backup-client";

function memory(values: Record<string, string>) {
  const entries = new Map(Object.entries(values));
  return { entries, getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value); }, removeItem: (key: string) => { entries.delete(key); } };
}

describe("full-backup browser state", () => {
  it("exports exact app drafts/preferences, never saved webhook credentials or auth/cache keys", () => {
    const storage = memory({ "tako-drafts": "draft", "tako-webhook-credentials": "private URL", "tako-skin": "daylight", "auth-token": "secret", "tako-connected-apps": "cached accounts", "tako-email-gate": "identity", "tako-pending-workspace-restore": "old" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "tako-drafts": "draft", "tako-skin": "daylight" });
  });

  it("replaces only allowlisted keys and clears old drafts absent from the backup", () => {
    const storage = memory({ "tako-drafts": "old", "tako-draft-attachments": "old attachment", "auth-token": "keep", "tako-webhook-credentials": "destination URL" });
    applyWorkspaceClientState({ "tako-drafts": "restored", "tako-show-threads": "false" }, storage);
    expect(Object.fromEntries(storage.entries)).toEqual({ "tako-drafts": "restored", "tako-show-threads": "false", "auth-token": "keep", "tako-webhook-credentials": "destination URL" });
  });

  it.each(["tako-show-run-card", "tako-send-key", "tako-color-user-bubbles", "tako-chat-width"] as const)("carries %s, and clears it for a backup without it", (key) => {
    const storage = memory({ [key]: "here" });
    expect(collectWorkspaceClientState(storage)).toEqual({ [key]: "here" });
    applyWorkspaceClientState({ [key]: "backed up" }, storage);
    expect(storage.getItem(key)).toBe("backed up");
    applyWorkspaceClientState({}, storage);
    expect(storage.getItem(key)).toBeNull();
  });

  it.each([null, [], { "auth-token": "injected" }, { "tako-webhook-credentials": "source URL" }, { "tako-drafts": 1 }])("rejects invalid client state before clearing anything (%j)", (value) => {
    const storage = memory({ "tako-drafts": "old", "auth-token": "keep" });
    expect(() => applyWorkspaceClientState(value, storage)).toThrow("Invalid backup browser state");
    expect(Object.fromEntries(storage.entries)).toEqual({ "tako-drafts": "old", "auth-token": "keep" });
  });

  it("rolls browser state back if restored values exceed storage quota", () => {
    const storage = memory({ "tako-drafts": "old", "tako-skin": "daylight", "auth-token": "keep" });
    const original = storage.setItem;
    storage.setItem = (key, value) => { if (value === "too large") throw new Error("quota"); original(key, value); };
    expect(() => applyWorkspaceClientState({ "tako-drafts": "too large" }, storage)).toThrow("quota");
    expect(Object.fromEntries(storage.entries)).toEqual({ "tako-drafts": "old", "tako-skin": "daylight", "auth-token": "keep" });
  });
});
