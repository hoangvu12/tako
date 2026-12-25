import { describe, expect, it } from "vite-plus/test";
import { MOBILE_LINK_VERSION, mobileLinkUrl, mobileLinkVersionOf, mobileOpenLink, parseMobileOpenLink, parseMobilePairingLink, pairingQrLink, type MobileLinkPayload } from "./mobile-link.ts";
import { phonePairingLink } from "./pairing-link.ts";

const token = `dusk_pair_${"a".repeat(43)}`;
const payload: MobileLinkPayload = {
  v: MOBILE_LINK_VERSION,
  workspace: { name: "My VPS", environmentId: "env_1", kind: "vps" },
  grant: { id: "g1", secret: "s3cret", expiresAt: 1_900_000_000_000 },
  via: [{ kind: "https", url: "https://vps.example.com" }],
};

describe("mobile pairing link adapter", () => {
  it("reads a v2 link into the phone's view", () => {
    expect(parseMobilePairingLink(mobileLinkUrl(payload))).toMatchObject({
      v: 2, transport: "https", origin: "https://vps.example.com", credential: "s3cret", name: "My VPS", environmentId: "env_1",
      grantId: "g1", workspaceKind: "vps",
    });
  });

  it("drops a relay route a link still lists, and refuses one with no other route", () => {
    const relay = { kind: "relay", base: "https://relay.example", channel: "abcdefghij", token: "tok_1", key: "k".repeat(43) };
    const both = mobileLinkUrl({ ...payload, via: [relay, ...payload.via] } as unknown as MobileLinkPayload);
    expect(parseMobilePairingLink(both)?.via).toEqual(payload.via);
    expect(parseMobilePairingLink(mobileLinkUrl({ ...payload, via: [relay] } as unknown as MobileLinkPayload))).toBeNull();
  });

  it("still reads an older server or companion link", () => {
    expect(parseMobilePairingLink(phonePairingLink({ address: "https://vps.example.com", token, name: "Old" })!)).toMatchObject({ v: 1, transport: "https", origin: "https://vps.example.com", credential: token });
    expect(parseMobilePairingLink(phonePairingLink({ address: "192.168.1.4", port: 8810, token, code: "123456" })!)).toMatchObject({ transport: "companion", origin: "http://192.168.1.4:8810", code: "123456" });
  });

  it("refuses malformed links", () => {
    expect(parseMobilePairingLink("duskbot://pair?token=short&address=https://a.b")).toBeNull();
    expect(parseMobilePairingLink(`duskbot://pair?token=${token}`)).toBeNull();
    expect(parseMobilePairingLink("duskbot://pair?m=notjson")).toBeNull();
  });

  it("says a link from a newer app apart from a broken one, so the phone asks to be updated", () => {
    // A reader handed a version newer than it knows must refuse, and must be able to say why.
    const newer = { ...payload, v: MOBILE_LINK_VERSION + 1 } as unknown as MobileLinkPayload;
    expect(mobileLinkVersionOf(mobileLinkUrl(newer))).toBe(MOBILE_LINK_VERSION + 1);
    expect(mobileLinkVersionOf(mobileLinkUrl(payload))).toBe(MOBILE_LINK_VERSION);
    expect(mobileLinkVersionOf("duskbot://pair?m=notjson")).toBeNull();
  });

  it("the desktop's one qr: the duskbot:// link any dusk bot app opens from the camera", () => {
    expect(pairingQrLink(mobileLinkUrl(payload))).toBe(mobileLinkUrl(payload));
    expect(parseMobilePairingLink(`${mobileLinkUrl(payload)}&c=ABCDEFGHJKLM`), "an older desktop's qr with a typed code still pairs").toEqual(parseMobilePairingLink(mobileLinkUrl(payload)));
  });

  it("round-trips an open link", () => {
    const target = { environmentId: "env_1", botId: "nova", threadId: "t-1", view: "computer" as const };
    expect(parseMobileOpenLink(mobileOpenLink(target))).toEqual(target);
    expect(parseMobileOpenLink("duskbot://open?view=nope&bot=a b")).toEqual({});
  });
});
