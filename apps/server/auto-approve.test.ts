import { describe, expect, it, vi } from "vite-plus/test";

import englishCatalog from "../web/src/locales/en.json" with { type: "json" };

import {
  HELD_NOTE,
  approvalHeldNote,
  approvalHeldReason,
  autoVerdict,
  deliverFullAccessApproval,
} from "./auto-approve.ts";

describe("Full access delivery", () => {
  it.each(["allowed-once", "rejected", "unavailable"] as const)("preserves %s without interrupting or inventing an approval", async outcome => {
    const adapter = { respondToRequest: vi.fn().mockResolvedValue(outcome), interruptTurn: vi.fn() };
    expect(await deliverFullAccessApproval(adapter, "thread", "request", "turn")).toBe(outcome);
    expect(adapter.respondToRequest).toHaveBeenCalledWith("thread", "request", { behavior: "allow" });
    expect(adapter.interruptTurn).not.toHaveBeenCalled();
  });
  it("reports transport failure and interrupts only the failed turn", async () => {
    const adapter = { respondToRequest: vi.fn().mockRejectedValue(new Error("connection lost")), interruptTurn: vi.fn().mockResolvedValue(undefined) };
    expect(await deliverFullAccessApproval(adapter, "thread", "request", "original-turn", () => true)).toBe("failed");
    expect(adapter.interruptTurn).toHaveBeenCalledWith("thread", "original-turn");
    adapter.interruptTurn.mockClear();
    expect(await deliverFullAccessApproval(adapter, "thread", "request")).toBe("failed");
    expect(adapter.interruptTurn).not.toHaveBeenCalled();
    expect(await deliverFullAccessApproval(adapter, "thread", "request", "old-turn", () => false)).toBe("failed");
    expect(adapter.interruptTurn).not.toHaveBeenCalled();
    expect(await deliverFullAccessApproval(undefined, "thread", "request")).toBe("failed");
  });
});

describe("autoVerdict", () => {
  it("leaves a send the person declined before to them, also at Full access", () => {
    for (const mode of ["supervised", "auto", "read-only", "full"] as const) {
      expect(autoVerdict(mode, "message_person", { needsCardAfterDecline: true }).approve, mode).toBeNull();
    }
  });
  it("answers only for Full access, and then answers everything", () => {
    expect(autoVerdict("full", "Bash")).toEqual({ approve: "approved Bash (full access)", source: "full-access" });
    expect(autoVerdict("full", "Bash", { requiresExplicitApproval: true })).toEqual({
      approve: "approved Bash (full access)",
      source: "full-access",
    });
  });

  it("hands an Auto request to the second AI", () => {
    for (const tool of ["Bash", "WebFetch", "WebSearch", "mcp__linear__delete_issue"]) {
      expect(autoVerdict("auto", tool), tool).toEqual({ approve: null, source: "second-ai" });
    }
  });

  it("answers nothing for a Read-only bot but a read", () => {
    expect(autoVerdict("read-only", "Bash")).toEqual({ approve: null, source: "read-only-bot" });
    expect(autoVerdict("read-only", "mcp__linear__list_issues")).toEqual({ approve: null, source: "read-only-bot" });
    expect(autoVerdict("read-only", "mcp__notion__notion-search", { readOnly: true }).source).toBe("read-only");
    expect(autoVerdict("read-only", "Read", { ownFilesRead: true }).source).toBe("own-files");
  });

  it("never judges the action itself: Supervised cards everything the provider asks about", () => {
    for (const summary of ["wc -l notes.md", "rm -rf build", "cat ~/.ssh/id_rsa"]) {
      expect(autoVerdict("supervised", summary)).toEqual({ approve: null, source: "no-grant" });
    }
  });

  it("holds a sandbox widening for the person, and on Auto for the second AI", () => {
    expect(autoVerdict("supervised", "shell", { requiresExplicitApproval: true }))
      .toEqual({ approve: null, source: "explicit-approval-block" });
    expect(autoVerdict("auto", "shell", { requiresExplicitApproval: true })).toEqual({ approve: null, source: "second-ai" });
  });

  it("leaves an added server's own question to the person in every mode but Full access", () => {
    for (const mode of ["supervised", "auto"] as const) {
      expect(autoVerdict(mode, "mcp__linear", { serverAsksPerson: true }), mode).toEqual({ approve: null, source: "explicit-approval-block" });
    }
  });

  it("answers a bot's plain read of its own files in every mode, but never a sandbox widening or a question", () => {
    for (const mode of ["supervised", "auto"] as const) {
      expect(autoVerdict(mode, "Bash", { ownFilesRead: true }), mode).toEqual({ approve: "approved Bash (its own files)", source: "own-files" });
    }
    expect(autoVerdict("supervised", "Read", { ownFilesRead: true })).toEqual({ approve: "approved Read (its own files)", source: "own-files" });
    expect(autoVerdict("supervised", "Bash", { ownFilesRead: true, requiresExplicitApproval: true })).toEqual({ approve: null, source: "explicit-approval-block" });
    expect(autoVerdict("supervised", "AskUserQuestion", { ownFilesRead: true })).toEqual({ approve: null, source: "no-grant" });
    expect(autoVerdict("full", "Read", { ownFilesRead: true }).source).toBe("full-access");
    expect(autoVerdict("supervised", "Bash", { ownFilesRead: false })).toEqual({ approve: null, source: "no-grant" });
  });
});

describe("held notes", () => {
  it("explains a send and a sandbox change, and nothing else", () => {
    expect(approvalHeldNote({ source: "outbound-guard", permission: true })).toBe("approval.held.outbound");
    expect(approvalHeldNote({ source: "explicit-approval-block", permission: true })).toBe("approval.held.limits");
    expect(approvalHeldNote({ source: "second-ai", permission: true })).toBeUndefined();
    expect(approvalHeldNote({ source: "no-grant", permission: true })).toBeUndefined();
    expect(approvalHeldNote({ source: undefined, permission: true })).toBeUndefined();
    expect(approvalHeldNote({ source: "outbound-guard", permission: false })).toBeUndefined();
    expect(approvalHeldReason({ source: "outbound-guard", permission: true }))
      .toBe("This sends something on your behalf, so it asks you first.");
  });

  // Both ways: the client translates every note by key, and a catalog note the server no longer sends describes behaviour that has gone.
  it("the catalog's held notes are exactly the ones the server sends", () => {
    const catalog = Object.fromEntries(Object.entries(englishCatalog).filter(([key]) => key.startsWith("approval.held.")));
    expect(catalog).toEqual(HELD_NOTE);
  });
});

describe("tools that ask a person", () => {
  // The backstop for a question arriving typed as a permission: approving runs the tool with no answers, and the model is
  // told "The user did not answer the questions."
  const modes = ["supervised", "auto", "read-only", "full"] as const;

  it("never answers AskUserQuestion for the person, even under Full access", () => {
    for (const mode of modes) {
      expect(autoVerdict(mode, "AskUserQuestion"), mode).toEqual({ approve: null, source: "no-grant" });
    }
  });

  it("never answers ask_user, bare or MCP-prefixed", () => {
    for (const mode of modes) {
      expect(autoVerdict(mode, "ask_user").approve, mode).toBeNull();
      expect(autoVerdict(mode, "mcp__tako__ask_user").approve, mode).toBeNull();
    }
  });
});
