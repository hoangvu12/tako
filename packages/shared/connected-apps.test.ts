import { describe, expect, it } from "vite-plus/test";

import { accountWithoutPick, workingAccounts, type ConnectedAccount } from "./connected-apps.ts";

const account = (id: string, connectedAt: number, needsReconnect?: true): ConnectedAccount => ({ id, app: "slack", label: id, way: "sign-in", connectedAt, ...(needsReconnect ? { needsReconnect } : {}) });

describe("the account an app uses when a bot has no pick", () => {
  it("is the stored default while it works, else the first one connected that works", () => {
    const working = workingAccounts([account("ran out", 1, true), account("new", 3), account("old", 2)]);
    expect(working.map(({ id }) => id)).toEqual(["old", "new"]);
    expect(accountWithoutPick(working, "new")?.id).toBe("new");
    expect(accountWithoutPick(working, "ran out")?.id).toBe("old");
    expect(accountWithoutPick(working, undefined)?.id).toBe("old");
    expect(accountWithoutPick(workingAccounts([account("ran out", 1, true)]), "ran out")).toBeUndefined();
  });
});
