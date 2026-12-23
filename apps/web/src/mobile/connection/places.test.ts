import { describe, expect, it } from "vite-plus/test";
import type { MobileConnectionRecord } from "../../../../../packages/shared/mobile-link";
import { linkedPlaces } from "./places";

const record = (id: string, label: string, origin?: string): MobileConnectionRecord => ({ id, environmentId: `env-${id}`, label, transport: "https", origin, sessionRef: `token.${id}`, capabilities: {} as MobileConnectionRecord["capabilities"], addedAt: 1, lastUsedAt: 1 });

describe("places", () => {
  it("says the live state of the place the phone is on, and nothing about the others", () => {
    const records = [record("mac", "Studio Mac"), record("vps", "Server")];
    expect(linkedPlaces({ records, activeId: "mac", connected: false }).map((place) => place.status)).toEqual(["offline", null]);
    expect(linkedPlaces({ records, activeId: "mac", connected: true }).map((place) => [place.name, place.status, place.active])).toEqual([
      ["Studio Mac", "online", true], ["Server", null, false],
    ]);
  });
});
