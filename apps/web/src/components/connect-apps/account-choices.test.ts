import { describe, expect, it } from "vite-plus/test";

import type { ConnectedAccount } from "../../../../../packages/shared/connected-apps";
import { defaultAccount } from "./account-choices";

const account = (id: string, connectedAt: number, needsReconnect?: true): ConnectedAccount => ({ id, app: "slack", label: id, way: "sign-in", connectedAt, ...(needsReconnect ? { needsReconnect } : {}) });

describe("the account an app uses when a bot has no pick", () => {
  it("is the stored default while it works, else the first one connected that works", () => {
    const three = [account("gone", 1, true), account("new", 3), account("old", 2)];
    expect(defaultAccount(three, "new")?.id).toBe("new");
    expect(defaultAccount(three, "gone")?.id).toBe("old");
    expect(defaultAccount(three, undefined)?.id).toBe("old");
    expect(defaultAccount([account("gone", 1, true)], "gone")).toBeUndefined();
  });
});
