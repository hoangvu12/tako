import { describe, expect, it } from "vite-plus/test";
import { pairingBlock } from "../../../server/cli-pairing";
import { RELEASES_PAGE } from "../../../../packages/shared/release-notes";
import { onlyServerLocalLink, pairingLink, pastedPairingLink, serverInstallCommand } from "./place-setup";

describe("installing a server of one's own", () => {
  it("installs the server package of this app's own release from the fork's GitHub releases", () => {
    expect(RELEASES_PAGE).toMatch(/^https:\/\/github\.com\/hoangvu12\//);
    expect(serverInstallCommand("0.2.49-nightly.202612190342")).toBe(
      `npm install -g ${RELEASES_PAGE}/download/v0.2.49-nightly.202612190342/duskbot-0.2.49-nightly.202612190342.tgz`,
    );
  });
});

describe("connecting by address", () => {
  it("makes main's pairing link from an address and a code", () => {
    expect(pairingLink("bots.example.com", "abcd 2345 efgh")).toEqual({ link: "https://bots.example.com/pair#code=ABCD-2345-EFGH" });
    expect(pairingLink("https://box.tail1234.ts.net/", "")).toEqual({ link: "https://box.tail1234.ts.net" });
    expect(pairingLink("http://127.0.0.1:8790", "ABCD-2345-EFGH")).toEqual({ link: "http://127.0.0.1:8790/pair#code=ABCD-2345-EFGH" });
    // an SSH tunnel typed without its scheme is plain http, not https
    expect(pairingLink("127.0.0.1:8790", "ABCD-2345-EFGH")).toEqual({ link: "http://127.0.0.1:8790/pair#code=ABCD-2345-EFGH" });
    expect(pairingLink("localhost:8790", "")).toEqual({ link: "http://localhost:8790" });
    expect(pairingLink("box.tail1234.ts.net", "")).toEqual({ link: "https://box.tail1234.ts.net" });
    expect(pairingLink("abcd.trycloudflare.com", "")).toEqual({ link: "https://abcd.trycloudflare.com" });
    expect(pairingLink("https://c-12.example.net/pair#code=ABCD-2345-EFGH", "")).toEqual({ link: "https://c-12.example.net/pair#code=ABCD-2345-EFGH" });
  });

  it("refuses what main could not open, naming the field", () => {
    expect(pairingLink("", "")).toEqual({ error: "address" });
    expect(pairingLink("http://10.0.0.5:8799", "")).toEqual({ error: "address" });
    expect(pairingLink("https://intranet", "")).toEqual({ error: "address" });
    expect(pairingLink("https://a.example.com?x=1", "")).toEqual({ error: "address" });
    expect(pairingLink("https://a.example.com", "nope")).toEqual({ error: "code" });
    expect(pairingLink("http://10.0.0.5/pair#code=ABCD-2345-EFGH", "")).toEqual({ error: "address" });
    expect(pairingLink("https://a.example.com/pair#code=nope", "")).toEqual({ error: "address" });
  });

  it("takes the public link out of everything `duskbot pair` printed, pasted as it is", () => {
    const printed = pairingBlock({
      code: "ABCD-2345-EFGH", url: "https://bots.example.com/pair#code=ABCD-2345-EFGH",
      localUrl: "http://127.0.0.1:8799/pair#code=ABCD-2345-EFGH", expiresAt: Date.now() + 60_000,
    });
    expect(pairingLink(printed, "")).toEqual({ link: "https://bots.example.com/pair#code=ABCD-2345-EFGH" });
    // a one-line field drops the line breaks of a paste
    expect(pairingLink(printed.replace(/\n/g, ""), "")).toEqual({ link: "https://bots.example.com/pair#code=ABCD-2345-EFGH" });
    expect(pastedPairingLink("open or scan:  https://bots.example.com/pair#code=abcd2345efgh")).toBe("https://bots.example.com/pair#code=ABCD-2345-EFGH");
  });

  // QA A3: on a server with no address `duskbot pair` prints only its own loopback link; opened on another computer it
  // reached that computer's own server
  it("refuses what a server with no address printed, saying why, instead of opening this app's own server", () => {
    const printed = pairingBlock({ code: "ABCD-2345-EFGH", url: null, localUrl: "http://127.0.0.1:8799/pair#code=ABCD-2345-EFGH", expiresAt: Date.now() + 60_000, hint: "set DUSK_PUBLIC_URL" });
    expect(onlyServerLocalLink(printed)).toBe(true);
    expect(pairingLink(printed, "")).toEqual({ error: "serverLocal" });
    expect(pairingLink(printed.replace(/\n/g, ""), "")).toEqual({ error: "serverLocal" });
    // with a public link too, the public one wins as before; an SSH tunnel's link typed alone still opens
    const both = pairingBlock({ code: "ABCD-2345-EFGH", url: "https://bots.example.com/pair#code=ABCD-2345-EFGH", localUrl: "http://127.0.0.1:8799/pair#code=ABCD-2345-EFGH", expiresAt: Date.now() + 60_000 });
    expect(onlyServerLocalLink(both)).toBe(false);
    expect(pairingLink("http://127.0.0.1:8790/pair#code=ABCD-2345-EFGH", "")).toEqual({ link: "http://127.0.0.1:8790/pair#code=ABCD-2345-EFGH" });
  });

  it("falls back to a loopback link only when nothing else was pasted", () => {
    expect(pastedPairingLink("http://127.0.0.1:8790/pair#code=ABCD-2345-EFGH")).toBe("http://127.0.0.1:8790/pair#code=ABCD-2345-EFGH");
    expect(pastedPairingLink("https://bots.example.com")).toBeNull();
    expect(pastedPairingLink("pairing code:  ABCD-2345-EFGH")).toBeNull();
  });
});
