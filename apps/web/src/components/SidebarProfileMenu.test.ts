import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

vi.stubEnv("VITE_TAKO_DEV_TOOLS", "0");
vi.mock("react-dom", async (importOriginal) => ({ ...await importOriginal<typeof import("react-dom")>(), createPortal: (children: unknown) => children }));

import {
  phoneMenuItems,
  placeMenuItems,
  profileInitials,
  profileMenuItems,
  accountLabel,
  profileLabel,
  grokProfileMenuItems,
  ProfileFace,
} from "./SidebarProfileMenu";
import { platformLabel } from "@/lib/app-links";
import { profileForSession } from "@/lib/session";
import {
  connectPhoneEntry,
  type PhonePairingAccess,
  type PhonePairingTarget,
} from "@/lib/phone-pairing";
import { PhoneAppDialog } from "./PhoneAppDialog";
import { InitialsAvatar } from "./Avatar";

describe("profileInitials", () => {
  it("takes the first letter of the first two words", () => {
    expect(profileInitials({ name: "Milind Soni" })).toBe("MS");
    expect(profileInitials({ name: "Ada Byron Lovelace" })).toBe("AB");
  });

  it("falls back to the email, then to a placeholder", () => {
    expect(profileInitials({ email: "you@x.dev" })).toBe("Y");
    expect(profileInitials({})).toBe("?");
    expect(profileInitials(undefined)).toBe("?");
  });

  it("ignores whitespace-only names", () => {
    expect(profileInitials({ name: "   ", email: "you@x.dev" })).toBe("Y");
  });
});

describe("profileLabel", () => {
  it("prefers the name, then the email, then You", () => {
    expect(profileLabel({ name: "Omkar", email: "o@x.dev" })).toBe("Omkar");
    expect(profileLabel({ email: "o@x.dev" })).toBe("o@x.dev");
    expect(profileLabel(undefined)).toBe("You");
  });
});

describe("the sidebar profile for a signed-in visitor", () => {
  it("uses the fallback while the session identity is still loading", () => {
    const visible = profileForSession(
      { name: "Owner", email: "owner@example.test", avatarUrl: "/owner.png" },
      null,
    );
    expect(profileLabel(visible)).toBe("You");
    expect(profileInitials(visible)).toBe("?");
    expect(visible?.avatarUrl).toBeUndefined();
  });
});

describe("platformLabel", () => {
  it("names the platforms we ship, and stays quiet otherwise", () => {
    expect(platformLabel("darwin")).toBe("macOS");
    expect(platformLabel("win32")).toBe("Windows");
    expect(platformLabel("linux")).toBe("Linux");
    expect(platformLabel("freebsd")).toBeNull();
    expect(platformLabel(undefined)).toBeNull();
  });
});

describe("the phone entries", () => {
  const admin: PhonePairingAccess = { session: { kind: "session", id: "s", label: "Mac", scopes: ["admin", "client"], expiresAt: 1 }, pairingCodes: true };
  const chatOnly: PhonePairingAccess = { session: { kind: "session", id: "s", label: "phone", scopes: ["client"], expiresAt: 1 }, pairingCodes: true };
  const items = (target: PhonePairingTarget, access: PhonePairingAccess | null, connected = false) => {
    const onConnect = vi.fn();
    return { list: phoneMenuItems({ entry: connectPhoneEntry(target, access), connected, onConnect }), onConnect };
  };
  const shown = (...args: Parameters<typeof items>) => items(...args).list.map((item) => [item.label, item.subtitle ?? null]);

  it("on this computer: one Connect your phone, never a second line for the cloud", () => {
    expect(shown("computer", null)).toEqual([["Connect your phone", "To this computer"]]);
  });

  it("on another server: to this server, and gone for a session that cannot make a pairing code", () => {
    expect(shown("server", admin)).toEqual([["Connect your phone", "To the bots here"]]);
    expect(shown("server", chatOnly)).toEqual([]);
    expect(shown("server", { ...admin, pairingCodes: false })).toEqual([]);
  });

  it("the line opens the one dialog", () => {
    const { list, onConnect } = items("computer", null);
    list[0]!.onSelect();
    expect(onConnect).toHaveBeenCalledExactlyOnceWith();
  });

  it("shows this computer's live phone on this computer's line only", () => {
    expect(items("computer", null, true).list[0]!.trailing).toBeTruthy();
    expect(items("computer", null, false).list[0]!.trailing).toBeUndefined();
    expect(items("server", admin, true).list[0]!.trailing).toBeUndefined();
  });
});

describe("the Connect your phone dialog", () => {
  const render = () => {
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {}, location: { href: "http://127.0.0.1/", origin: "http://127.0.0.1" } });
    vi.stubGlobal("document", { body: {} });
    try {
      return renderToStaticMarkup(createElement(PhoneAppDialog, { onClose: () => {} }));
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it("opens on the code itself", () => {
    const html = render();
    expect(html).toContain("Connect your phone");
  });
});

describe("profileMenuItems", () => {
  const noop = () => {};
  const build = (patch: Partial<Parameters<typeof profileMenuItems>[0]> = {}) => profileMenuItems({
    phone: [{ key: "phone-app", label: "Get the phone app", onSelect: noop }],
    update: { key: "update", label: "check for updates", onSelect: noop },
    onUsage: noop, onSettings: noop, onShortcuts: noop, onAbout: noop,
    ...patch,
  });

  it("lists usage, the phone, shortcuts, about, settings and the update in one group", () => {
    const items = build();
    expect(items.map((item) => item.key)).toEqual(["usage", "phone-app", "shortcuts", "about", "settings", "update"]);
    expect(items.some((item) => item.separatorBefore)).toBe(false);
  });

  it("adds start fresh after about in a developer build, never over the chat", async () => {
    vi.stubEnv("VITE_TAKO_DEV_TOOLS", "");
    try {
      const items = build();
      expect(items.map((item) => item.key)).toEqual(["usage", "phone-app", "shortcuts", "about", "dev-fresh-install", "settings", "update"]);
      expect(items.find((item) => item.key === "dev-fresh-install")!.label).toBe("Dev: start fresh on this computer");
    } finally {
      vi.stubEnv("VITE_TAKO_DEV_TOOLS", "0");
    }
  });

  it("opens the Usage page of Settings", () => {
    const onUsage = vi.fn();
    build({ onUsage }).find((item) => item.key === "usage")!.onSelect();
    expect(onUsage).toHaveBeenCalledOnce();
  });
});

describe("Simple mode's account menu", () => {
  const place = (patch: Partial<Parameters<typeof placeMenuItems>[0]> = {}) => ({
    bridge: { state: async () => ({ local: true, name: "This computer" }), menu: async () => {} },
    current: { local: true, name: "This computer" },
    openMenu: vi.fn(),
    switchable: true,
    ...patch,
  });
  it("names the account button after the person and whatever its dot is raised for", () => {
    expect(accountLabel("You", { automationsNeedYou: false })).toBe("You");
    expect(accountLabel("Ada", { automationsNeedYou: true })).toBe("Ada · Automations need you");
  });

  it("draws a person instead of a question mark for someone with no name, at the trigger's own size", () => {
    const glyph = createElement("svg", { "data-glyph": "" });
    const nameless = renderToStaticMarkup(createElement(InitialsAvatar, { initials: profileInitials({}), size: 36, fallback: glyph, fontSize: 14 }));
    expect(nameless).toContain("data-glyph");
    expect(nameless).not.toContain("?");
    expect(nameless).toContain("font-size:14px");
    expect(renderToStaticMarkup(createElement(InitialsAvatar, { initials: "AL", size: 50 }))).toContain("font-size:19px");
    expect(renderToStaticMarkup(createElement(ProfileFace, { face: null, initials: profileInitials({}), size: 26 }))).not.toContain(">?<");
    expect(renderToStaticMarkup(createElement(ProfileFace, { face: null, initials: "AL", size: 26 }))).toContain(">AL<");
  });

  it("ticks the current place, which opens the same native list as the top row's place button; no second switch to…", () => {
    const here = place();
    const items = placeMenuItems(here);
    expect(items.map((item) => [item.key, item.label])).toEqual([["place", "This computer"]]);
    expect(items[0]!.trailing).toBeTruthy();
    items[0]!.onSelect();
    expect(here.openMenu).toHaveBeenCalledTimes(1);
  });

  it("offers no place row when the window's place can't be switched", () => {
    expect(placeMenuItems(place({ switchable: false }))).toEqual([]);
  });
});

describe("grok's profile menu", () => {
  const base = { onGetApp: vi.fn(), onShortcuts: vi.fn(), onAbout: vi.fn(), onSettings: vi.fn(), places: [] };

  it("leads with the automation the avatar's red dot is for, so the dot always has somewhere to go", () => {
    const onNeedsYou = vi.fn();
    const items = grokProfileMenuItems({ ...base, onNeedsYou });
    expect(items[0]).toMatchObject({ key: "needs-you", label: "Automations need you", attention: true, attentionTone: "danger" });
    expect(items[1]).toMatchObject({ key: "mobile", separatorBefore: true });
    items[0]!.onSelect();
    expect(onNeedsYou).toHaveBeenCalledOnce();
  });

  it("has no phone row while the phone app is hidden, and still sets the needs-you row apart", () => {
    const items = grokProfileMenuItems({ ...base, onGetApp: undefined, onNeedsYou: vi.fn() });
    expect(items.map((item) => item.key)).toEqual(["needs-you", "shortcuts", "about", "settings"]);
    expect(items[1]).toMatchObject({ key: "shortcuts", separatorBefore: true });
  });

  it("ends with Settings, then the place this window is in, which opens the list of places", () => {
    const openMenu = vi.fn();
    const places = placeMenuItems({ current: { local: true, name: "This computer" }, openMenu, switchable: true });
    const items = grokProfileMenuItems({ ...base, places });
    expect(items.map((item) => item.label).slice(-2)).toEqual(["Settings", "This computer"]);
    expect(items.at(-1)).toMatchObject({ separatorBefore: true });
    items.at(-1)!.onSelect();
    expect(openMenu).toHaveBeenCalledOnce();
  });

  it("keeps grok's own rows alone while nothing needs the person", () => {
    const items = grokProfileMenuItems(base);
    expect(items.map((item) => item.key)).toEqual(["mobile", "shortcuts", "about", "settings"]);
    expect(items.some((item) => item.separatorBefore)).toBe(false);
  });
});

describe("personFace", () => {
  it("draws the face this place kept for the same person, else a photo, else a head from the address or name; nothing for nobody", async () => {
    const { personFace } = await import("./SidebarProfileMenu");
    const kept = { id: "acc_1", email: "ada@example.test", avatarUrl: "https://lh3.googleusercontent.com/a/ada" };
    expect(personFace({ name: "Ada", accountFace: kept })).toEqual({ id: "acc_1", avatarUrl: kept.avatarUrl });
    expect(personFace({ email: "ADA@example.test", accountFace: { ...kept, avatar: "g:abc123" } })).toEqual({ id: "acc_1", avatarUrl: kept.avatarUrl, avatar: "g:abc123" });
    expect(personFace({ email: "bob@example.test", accountFace: kept })).toEqual({ id: "bob@example.test" });
    expect(personFace({ name: "Bob", avatarUrl: "/bob.png" })).toEqual({ id: "Bob", avatarUrl: "/bob.png", avatar: "photo" });
    expect(personFace({})).toBeNull();
    expect(personFace(undefined)).toBeNull();
  });

  it("shows the person's own photo over a kept one unless they picked a drawing", async () => {
    const { personFace } = await import("./SidebarProfileMenu");
    const { userAvatarFace } = await import("../../../../packages/shared/user-avatar");
    const own = { email: "ada@example.test", avatarUrl: "https://photos.example.test/own.png" };
    const kept = { id: "acc_1", email: "ada@example.test", avatarUrl: "https://photos.example.test/google.png" };
    expect(userAvatarFace(personFace({ ...own, accountFace: kept })!)).toEqual({ kind: "photo", url: own.avatarUrl });
    expect(userAvatarFace(personFace({ email: own.email, accountFace: kept })!)).toEqual({ kind: "photo", url: kept.avatarUrl });
    expect(userAvatarFace(personFace({ ...own, accountFace: { ...kept, avatar: "g:abc123" } })!)).toEqual({ kind: "drawn", seed: "abc123" });
  });
});
