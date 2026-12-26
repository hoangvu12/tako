import { describe, expect, it } from "vite-plus/test";

import { companionEndpointCandidates, MAX_COMPANION_ENDPOINTS } from "../src/endpoints.ts";

describe("companionEndpointCandidates", () => {
  it("puts the tailnet first, followed by LAN and Bonjour routes", () => {
    expect(
      companionEndpointCandidates(
        8810,
        ["100.121.5.6", "192.168.1.42", "10.0.0.7"],
        "macbook.tail1234.ts.net",
        "tako-abcd1234.local",
      ),
    ).toEqual([
      { url: "http://macbook.tail1234.ts.net:8810", kind: "tailnet", priority: 100 },
      { url: "http://192.168.1.42:8810", kind: "lan", priority: 201 },
      { url: "http://10.0.0.7:8810", kind: "lan", priority: 202 },
      { url: "http://tako-abcd1234.local:8810", kind: "bonjour", priority: 300 },
    ]);
  });

  it("leaves the tailnet out without a MagicDNS name", () => {
    expect(
      companionEndpointCandidates(8810, ["192.168.1.42"], null, "tako-abcd1234.local"),
    ).toEqual([
      { url: "http://192.168.1.42:8810", kind: "lan", priority: 200 },
      { url: "http://tako-abcd1234.local:8810", kind: "bonjour", priority: 300 },
    ]);
  });

  it("caps pathological interface lists without losing the Bonjour fallback", () => {
    const addresses = Array.from({ length: 20 }, (_, index) => `192.168.1.${index + 1}`);
    const endpoints = companionEndpointCandidates(
      8810,
      addresses,
      null,
      "tako-abcd1234.local",
    );
    expect(endpoints).toHaveLength(MAX_COMPANION_ENDPOINTS);
    expect(endpoints.at(-1)).toEqual({
      url: "http://tako-abcd1234.local:8810",
      kind: "bonjour",
      priority: 300,
    });
  });
});
