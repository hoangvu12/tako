import { describe, expect, it } from "vite-plus/test";

import { readableAddress, resolveAddressBarInput } from "./browser-address";

describe("resolveAddressBarInput", () => {
  it("opens what people type as addresses, with http for a dev server on this machine", () => {
    expect(resolveAddressBarInput("localhost:5173")).toBe("http://localhost:5173/");
    expect(resolveAddressBarInput("127.0.0.1:3000/path")).toBe("http://127.0.0.1:3000/path");
    expect(resolveAddressBarInput("[::1]:3000")).toBe("http://[::1]:3000/");
    expect(resolveAddressBarInput("cnn.com")).toBe("https://cnn.com/");
    expect(resolveAddressBarInput("google.com/maps")).toBe("https://google.com/maps");
    expect(resolveAddressBarInput("my-box.tailnet.ts.net")).toBe("https://my-box.tailnet.ts.net/");
    expect(resolveAddressBarInput("devbox:8080")).toBe("https://devbox:8080/");
    expect(resolveAddressBarInput("192.168.1.5:3000")).toBe("https://192.168.1.5:3000/");
    expect(resolveAddressBarInput(" https://example.com/a b ")).toBe("https://example.com/a%20b");
    expect(resolveAddressBarInput("http://example.com")).toBe("http://example.com/");
  });

  it("opens a web address typed with a slash or two missing", () => {
    expect(resolveAddressBarInput("http:/example.com/a")).toBe("http://example.com/a");
    expect(resolveAddressBarInput("https:example.com")).toBe("https://example.com/");
  });

  it("searches for a single word and for anything that is not an address", () => {
    expect(resolveAddressBarInput("google")).toBe("https://duckduckgo.com/?q=google");
    expect(resolveAddressBarInput("weather")).toBe("https://duckduckgo.com/?q=weather");
    expect(resolveAddressBarInput("how to center a div")).toBe("https://duckduckgo.com/?q=how%20to%20center%20a%20div");
    expect(resolveAddressBarInput("what is cnn.com")).toBe("https://duckduckgo.com/?q=what%20is%20cnn.com");
    expect(resolveAddressBarInput("what is 10:30")).toBe("https://duckduckgo.com/?q=what%20is%2010%3A30");
    expect(resolveAddressBarInput("note: buy milk")).toBe("https://duckduckgo.com/?q=note%3A%20buy%20milk");
  });

  it("opens nothing for empty input or a scheme the panel does not open", () => {
    for (const input of ["", "   ", "ftp://example.com", "mailto:alice@example.com", "data:text/plain,hello", "javascript:alert(1)", "ftp:21", "tel:5551234"]) {
      expect(resolveAddressBarInput(input)).toBeNull();
    }
  });
});

describe("readableAddress", () => {
  it("shows letters of any language, and opens the same page when typed back", () => {
    for (const [address, readable] of [
      ["https://de.wikipedia.org/wiki/K%C3%B6ln", "https://de.wikipedia.org/wiki/K\u00f6ln"],
      ["https://example.com/a%20b%2Fc?q=%E6%9D%B1%E4%BA%AC%20%26", "https://example.com/a%20b%2Fc?q=\u6771\u4eac%20%26"],
      ["https://example.com/%F0%9F%90%99#%D9%85%D8%B5%D8%B1", "https://example.com/\u{1f419}#\u0645\u0635\u0631"],
    ] as const) {
      expect(readableAddress(address)).toBe(readable);
      expect(resolveAddressBarInput(readable)).toBe(address);
    }
  });

  it("keeps in code what is no text, can't be seen, turns the reading direction or poses as the lock", () => {
    for (const address of [
      "https://example.com/?q=%E4%F6",
      "https://example.com/%E2%80%AEgnp.exe",
      "https://example.com/%E2%81%A6%D8%9C",
      "https://example.com/%E2%80%8B%C2%AD%E3%85%A4%E2%A0%80",
      "https://example.com/%C2%A0%E3%80%80",
      "https://example.com/%F0%9F%94%92",
      "https://xn--80ak6aa92e.com/",
    ]) expect(readableAddress(address)).toBe(address);
    expect(readableAddress("https://example.com/%C3%B6%E2%80%AE%C3%B6")).toBe("https://example.com/\u00f6%E2%80%AE\u00f6");
  });
});
