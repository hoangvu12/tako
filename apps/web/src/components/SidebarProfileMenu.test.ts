import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

// the menus as the app ships; the developer row is checked on its own below
vi.stubEnv("VITE_DUSK_DEV_TOOLS", "0");
vi.mock("react-dom", async (importOriginal) => ({ ...await importOriginal<typeof import("react-dom")>(), createPortal: (children: unknown) => children }));

import {
  phoneMenuItems,
  placeMenuItems,
  planUsageSummary,
  profileInitials,
  profileMenuItems,
  resetsIn,
  simplePhoneItems,
  simpleUpdateTop,
  accountLabel,
  toolMenuItems,
  type PlanUsageWindows,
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
import type { SidebarMenuItem } from "./SidebarPopoverMenu";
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

  it("shows the verified email and initials without the configured owner's name or avatar", () => {
    const visible = profileForSession(
      { name: "Owner", email: "owner@example.test", avatarUrl: "/owner.png" },
      { kind: "session", id: "s", label: "Ada's iPad", email: "ada@example.test", scopes: ["client"], expiresAt: 1 },
    );
    expect(profileLabel(visible)).toBe("ada@example.test");
    expect(profileInitials(visible)).toBe("A");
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
  const render = (open: boolean) => {
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {}, location: { href: "http://127.0.0.1/", origin: "http://127.0.0.1" } });
    vi.stubGlobal("document", { body: {} });
    try {
      return renderToStaticMarkup(createElement(PhoneAppDialog, { open, onClose: () => {}, remote: false }));
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it("opens on the code itself: no rows to choose where the phone goes", () => {
    const html = render(true);
    expect(html).toContain("Connect your phone");
    expect(html).not.toContain("data-phone-app-connect");
    expect(html).not.toContain("To the cloud");
    expect(html).not.toContain("data-phone-platform");
  });

  it("is not drawn while closed", () => {
    expect(render(false)).toBe("");
  });
});

describe("profileMenuItems", () => {
  const noop = () => {};
  const build = (patch: Partial<Parameters<typeof profileMenuItems>[0]> = {}) => profileMenuItems({
    phone: [{ key: "phone-app", label: "Get the phone app", onSelect: noop }],
    usage: true,
    update: null,
    onUsage: noop, onSettings: noop, onShortcuts: noop, onAbout: noop,
    ...patch,
  });

  it("lists usage, the phone, shortcuts, about and settings in one group", () => {
    const items = build();
    expect(items.map((item) => item.key)).toEqual(["usage", "phone-app", "shortcuts", "about", "settings"]);
    expect(items.some((item) => item.separatorBefore)).toBe(false);
  });

  it("adds start fresh after about in a developer build, never over the chat", async () => {
    vi.stubEnv("VITE_DUSK_DEV_TOOLS", "");
    try {
      const items = build();
      expect(items.map((item) => item.key)).toEqual(["usage", "phone-app", "shortcuts", "about", "dev-fresh-install", "settings"]);
      expect(items.find((item) => item.key === "dev-fresh-install")!.label).toBe("Dev: start fresh on this computer");
    } finally {
      vi.stubEnv("VITE_DUSK_DEV_TOOLS", "0");
    }
  });

  it("has no usage row on a remote server", () => {
    expect(build({ usage: false }).map((item) => item.key)).toEqual(["phone-app", "shortcuts", "about", "settings"]);
  });

  it("keeps the update entry beside settings", () => {
    const update = { key: "update", label: "check for updates", onSelect: noop };
    expect(build({ update }).map((item) => item.key)).toEqual(["usage", "phone-app", "shortcuts", "about", "settings", "update"]);
  });

  it("opens the Usage page of Settings", () => {
    const onUsage = vi.fn();
    build({ onUsage }).find((item) => item.key === "usage")!.onSelect();
    expect(onUsage).toHaveBeenCalledOnce();
  });
});

describe("Simple mode's account menu", () => {
  const noop = () => {};
  const tools = toolMenuItems({ archived: { count: 2, open: noop } });
  const place = (patch: Partial<Parameters<typeof placeMenuItems>[0]> = {}) => ({
    bridge: { state: async () => ({ local: true, name: "This computer" }), menu: async () => {} },
    current: { local: true, name: "This computer" },
    openMenu: vi.fn(),
    switchable: true,
    ...patch,
  });
  const build = (patch: Partial<Parameters<typeof profileMenuItems>[0]> = {}) => profileMenuItems({
    phone: simplePhoneItems({ connected: false, onGetApp: noop }),
    usage: true,
    update: { key: "update", label: "check for updates", onSelect: noop },
    simple: { tools, places: placeMenuItems(place()) },
    onUsage: noop, onSettings: noop, onShortcuts: noop, onAbout: noop,
    ...patch,
  });
  const groups = (items: SidebarMenuItem[]) => items.reduce<string[][]>((all, item) => {
    if (item.separatorBefore || all.length === 0) all.push([]);
    all[all.length - 1]!.push(item.key);
    return all;
  }, []);

  it("leads with usage, the phone app, shortcuts, about, Settings and the update, then Archived bots, then where this window is and Cloud", () => {
    expect(groups(build())).toEqual([
      ["usage", "phone-app", "shortcuts", "about", "settings", "update"],
      ["archived"],
      ["place"],
    ]);
  });

  it("raises an update that is ready or failed to its own top row with a pill, and lists it only there", () => {
    const update = { key: "update", label: "Restart to update to dusk bot 0.2.0", subtitle: "notes", attention: true, onSelect: noop };
    const items = build({ update, updateTop: { label: "update ready", action: "restart" } });
    expect(groups(items)[0]).toEqual(["update"]);
    expect(items[0]).toMatchObject({ label: "update ready", subtitle: undefined, attention: false });
    expect(renderToStaticMarkup(createElement("div", null, items[0]!.trailing))).toContain(">restart</span>");
    expect(items[1]!.separatorBefore).toBe(true);
    expect(items.filter((item) => item.key === "update")).toHaveLength(1);
  });

  it("raises a newer server and nothing else", () => {
    expect(simpleUpdateTop({ source: "server", phase: "available" })).toEqual({ label: "Update ready", action: "Install" });
    expect(simpleUpdateTop({ source: "server", phase: "reload" })).toEqual({ label: "Update ready", action: "Restart" });
    for (const phase of ["idle", "checking", "up-to-date"] as const) expect(simpleUpdateTop({ source: "server", phase })).toBeNull();
    expect(simpleUpdateTop({ source: "server", phase: "error" })).toBeNull();
    expect(simpleUpdateTop(null)).toBeNull();
  });

  it("gives the usage row a trailing meta and a chevron, with the reset as its second line", () => {
    const usage = build({ usageSummary: { value: "12% used", weekly: true, resets: "resets in 3 days" } })[0]!;
    expect(usage).toMatchObject({ label: "Weekly usage", value: "12% used", subtitle: "resets in 3 days", chevron: true });
    expect(build()[0]).toMatchObject({ label: "Usage", chevron: true });
    expect(build()[0]!.value).toBeUndefined();
  });

  it("keeps Advanced's account menu as it was", () => {
    const items = build({ simple: undefined, usageSummary: { value: "12% used" } });
    expect(items.map((item) => item.key)).toEqual(["usage", "phone-app", "shortcuts", "about", "settings", "update"]);
    expect(items[0]!.chevron).toBeUndefined();
  });

  it("lists Archived bots while there are any, and no Files or Automations page", () => {
    const open = vi.fn();
    const items = toolMenuItems({ archived: { count: 3, open } });
    expect(items.map((item) => [item.key, item.value])).toEqual([["archived", "3"]]);
    items[0]!.onSelect();
    expect(open).toHaveBeenCalledOnce();
    expect(toolMenuItems({ archived: { count: 0, open } }).map((item) => item.key)).toEqual([]);
  });

  it("names the account button after the person and whatever its dot is raised for", () => {
    expect(accountLabel("You", { automationsNeedYou: false, update: null })).toBe("You");
    expect(accountLabel("Ada", { automationsNeedYou: true, update: "Update failed. Try again." })).toBe("Ada · Automations need you · Update failed. Try again.");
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

  it("shows one Get the phone app row, dotted while this computer's phone is connected", () => {
    expect(simplePhoneItems({ connected: true, onGetApp: noop }).map((item) => [item.key, Boolean(item.trailing)])).toEqual([["phone-app", true]]);
    expect(simplePhoneItems({ connected: false, onGetApp: noop })[0]!.trailing).toBeUndefined();
  });
});

describe("the usage meta", () => {
  const now = Date.parse("2026-10-27T12:00:00Z");
  const window = (usedPercent: number | null, resetsAt: string | null = null) => ({ available: usedPercent !== null, usedPercent, resetsAt });
  const provider = (patch: Partial<PlanUsageWindows["providers"][number]> = {}) => ({ ok: true, plan: null, weekly: window(null), fiveHour: window(null), ...patch });

  it("reads the tightest weekly window, then the 5-hour one, with when it resets", () => {
    const report = { providers: [provider({ weekly: window(12, "2026-10-30T12:00:00Z") }), provider({ weekly: window(31.6, "2026-10-28T12:00:00Z") }), provider({ ok: false, weekly: window(90) })] };
    expect(planUsageSummary(report, now)).toEqual({ value: "32% used", weekly: true, resets: "Resets tomorrow" });
    expect(planUsageSummary({ providers: [provider({ fiveHour: window(40, "2026-10-27T15:00:00Z") })] }, now)).toEqual({ value: "40% used", weekly: false, resets: "Resets in 3 hours" });
  });

  it("falls back to a plan's monthly budget when it has no rolling window", () => {
    const report = { providers: [provider({ extra: [{ label: "Monthly spend", usedPercent: 9.3 }, { label: "Other", usedPercent: 80 }] })] };
    expect(planUsageSummary(report, now)).toEqual({ value: "9% used" });
    expect(planUsageSummary({ providers: [provider({ extra: [{ label: "Other", usedPercent: 80 }] })] }, now)).toBeNull();
  });

  it("shows nothing without a percent, not even the plan's name", () => {
    expect(planUsageSummary({ providers: [provider({ plan: "Max" })] }, now)).toBeNull();
    expect(planUsageSummary({ providers: [provider()] }, now)).toBeNull();
    expect(planUsageSummary(null, now)).toBeNull();
  });

  it("says when a reset is days away, and nothing once it has passed", () => {
    expect(resetsIn(now + 3 * 86_400_000, now)).toBe("Resets in 3 days");
    expect(resetsIn(now - 1, now)).toBeUndefined();
    expect(resetsIn(null, now)).toBeUndefined();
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
