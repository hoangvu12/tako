import { describe, expect, it } from "vite-plus/test";
import { SEND_HOLD_MS } from "./bubble-entrance";
import { SEND_FLIGHT_MS, SEND_LANDED_MS, sendEase } from "@/hooks/use-arrival-flow";

describe("what a send holds back", () => {
  it("holds live frames until the words reach their place, one frame past, not through the spring's last points", () => {
    expect(SEND_LANDED_MS).toBe(406);
    expect(sendEase(SEND_LANDED_MS / SEND_FLIGHT_MS)).toBeGreaterThanOrEqual(1);
    expect(sendEase((SEND_LANDED_MS - 2) / SEND_FLIGHT_MS)).toBeLessThan(1);
    expect(SEND_HOLD_MS).toBe(438);
    expect(SEND_HOLD_MS, "well under the 942ms the full spring held").toBeLessThan(SEND_FLIGHT_MS);
  });
});
