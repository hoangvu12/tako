// Phones paired with this workspace (shared/mobile-link.ts): short-lived grants, the devices they opened, and push
// registrations.
//
// Security: a device is its workspace session (server/sessions.ts, hashed token, revocable); every request it makes is
// authorized by that session exactly as any remote client's.
import { createPublicKey, diffieHellman, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { z } from "zod";

import {
  MOBILE_GRANT_TTL_MS,
  MOBILE_LINK_VERSION,
  MOBILE_PLATFORMS,
  NOT_PAIRED,
  PUSH_SERVICES,
  mobileLinkUrl,
  mobileTransports,
  type MobileDevice,
  type MobileLinkPayload,
  type MobilePairingResponse,
  type MobileRedeemResponse,
  type MobileRoutesResponse,
  type MobileTransport,
  type PushTestResponse,
} from "../../shared/mobile-link.ts";
import type { CompanionEndpoint } from "../../shared/pairing-link.ts";
import { DESKTOP_PRESENCE_LEASE_MS, NOTIFY_GRACE_MS, type NotificationLogEntry, type NotifyPhoneState } from "../../shared/notification.ts";
import { personKey } from "../person-key.ts";
import { labelFromUserAgent, ownerOrAdmin, requestSource, type RequestAuth } from "../request-auth.ts";
import { cloudPowerNow } from "../cloud-power.ts";
import type { Scope, SessionRegistry } from "../sessions.ts";
import { createDesktopHolds, type HeldPush } from "./desktop-holds.ts";
import { createDesktopPresence, createPhonePresence } from "./presence.ts";
import { createPushSender, READ_KIND, type PushMessage, type PushSender } from "./push.ts";
import { pushDigest, reportPushedTo, type NotifyPhonesOptions } from "./pushed-to.ts";
import { createTurnActivities, sealToPhone } from "./turn-activity.ts";
import { PUSH_PREVIEW_SEAL, type TurnActivityAttributes, type TurnActivityEvent } from "../../shared/phone-activity.ts";

const B64URL_KEY = /^[A-Za-z0-9_-]{43}$/;
const ORIGIN_CHECK_MS = 4_000;
const MAX_DEVICES = 24;
/** a push the service could not take is tried again after these */
const PUSH_RETRY_MS = [10_000, 60_000, 300_000];
export const PUSH_GRACE_MS = NOTIFY_GRACE_MS;
/** while the person is at a desktop, a phone open in the foreground waits this much longer: the desktop holds its banner
 * the grace out first, then says whether it showed it */
export const DESKTOP_ACK_MS = 2_000;
const OWNER = "owner";
const DESKTOP_CLIENT = /^[\w-]{8,64}$/;
const NOTIFICATION_ID = /^[\w-]{1,128}$/;
/** the reads of one moment ("mark all read", a chat with several notifications) give each iPhone one new count */
export const BADGE_SYNC_MS = 1_000;

const INSTALL_ID = /^[A-Za-z0-9-]{16,64}$/;
const deviceSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().min(1),
  name: z.string().max(80),
  platform: z.enum(MOBILE_PLATFORMS),
  app: z.string().max(40).optional(),
  install: z.string().regex(INSTALL_ID).optional(),
  createdAt: z.number(),
  push: z.object({
    service: z.enum(PUSH_SERVICES), token: z.string().min(8).max(4096), environment: z.enum(["sandbox", "production"]).optional(),
    /** X25519, base64url: each push's preview line is sealed to it */
    previewKey: z.string().regex(B64URL_KEY).optional(),
    /** FCM: the app draws its own notifications from data-only pushes */
    draws: z.boolean().optional(),
    updatedAt: z.number(),
  }).nullable(),
  /** the iPhone's Live Activity push-to-start token */
  activityStart: z.object({ token: z.string().min(8).max(4096), environment: z.enum(["sandbox", "production"]).optional(), updatedAt: z.number() }).nullable().optional(),
});
type DeviceRecord = z.infer<typeof deviceSchema>;
const fileSchema = z.object({ v: z.literal(1), devices: z.array(deviceSchema) });

export interface MobileLinkDeps {
  dataDir: string;
  sessions: Pick<SessionRegistry, "openPairing" | "exchange" | "list" | "isLive" | "revoke" | "onSessionRevoked" | "holdForPairedDevice">;
  workspace(): { name: string; environmentId: string | null; kind: "mac" | "server" };
  /** this server's own https origin when it has one */
  publicOrigin(): string | null;
  /** why phones may not pair here at all (a hosted or team workspace has its own sign-in), else null */
  refusal(): string | null;
  /** the Mac companion's addresses now, null when the desktop does not say (a server has none) */
  companion?: () => Promise<CompanionEndpoint[] | null>;
  push?: PushSender;
  /** whether the person already read this notification (on any device) */
  isRead?: (notificationId: string) => boolean;
  /** the notifications not read yet, for the app icon's count */
  unreadCount?: () => number;
  /** what phones were shown and what waits on a desktop, kept across restarts */
  pushLog?: PhonePushLog;
  /** A dusk cloud: its phones sign in with the account instead of pairing, so a phone's own bearer session may ask for
   * its routes. */
  adoptSessions?: boolean;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (line: string) => void;
}

export interface ShownThread { botId: string; botName: string; ids: string[] }

export interface PhonePushLog {
  load(): {
    shown: Array<ShownThread & { deviceId: string; threadId: string }>;
    held: Array<HeldPush & { deviceId: string }>;
  };
  setShown(deviceId: string, threadId: string, shown: ShownThread | null): void;
  setHeld(deviceId: string, notificationId: string, held: HeldPush | null): void;
  forgetDevice(deviceId: string): void;
}

/** Whose a session is: by its email, else a paired phone or desktop with admin scope is the owner's. Another session
 * is its own person, so it never quiets the owner's devices nor they its. */
export function sessionPerson(session: { id: string; email?: string | null; scopes: readonly string[] }): string {
  return session.email ? personKey({ id: session.id, email: session.email }) : session.scopes.includes("admin") ? OWNER : `session:${session.id}`;
}

let activePhones: ((threadId: string, adminOnly: boolean) => Record<string, NotifyPhoneState>) | null = null;

/** the `phones` field of a notify frame, by the person token each desktop learns from PUT /api/mobile/desktop; a
 * notification for one teammate on a Team Cloud is not the phones' */
export function phoneFrame(notification: Pick<NotificationLogEntry, "threadId" | "forPerson">, options: { adminOnly?: boolean } = {}): { phones?: Record<string, NotifyPhoneState> } {
  const phones = notification.forPerson ? {} : activePhones?.(notification.threadId, options.adminOnly === true) ?? {};
  return Object.keys(phones).length ? { phones } : {};
}

let activeNotify: ((notification: NotificationLogEntry, options: NotifyPhonesOptions) => void) | null = null;
let activeRead: ((ids: readonly string[]) => void) | null = null;
let activeTurnActivity: ((threadId: string, event: TurnActivityEvent, context: { attributes?: TurnActivityAttributes; reply?: string }) => void) | null = null;

/** a turn's progress, for the Live Activities phones show for its thread; a no-op until a workspace link exists */
export function turnActivityToPhones(threadId: string, event: TurnActivityEvent, context: { attributes?: TurnActivityAttributes; reply?: string } = {}): void {
  activeTurnActivity?.(threadId, event, context);
}

/** the event stream's `notify` frames, fanned out to registered phones; a no-op until a workspace link exists */
export function notifyPhones(notification: unknown, options: NotifyPhonesOptions = {}): void {
  const entry = notification as NotificationLogEntry | null;
  if (activeNotify && entry && typeof entry.id === "string" && typeof entry.threadId === "string") activeNotify(entry, options);
}

/** the event stream's `notifications.read` frames: a notification read anywhere never pushes after that */
export function readOnPhones(ids: unknown): void {
  if (activeRead && Array.isArray(ids)) activeRead(ids.filter((id): id is string => typeof id === "string"));
}

type Json = (res: import("node:http").ServerResponse, status: number, body: unknown) => void;
type ReadBody = (req: IncomingMessage, limit?: number) => Promise<unknown>;

export function createMobileLink(deps: MobileLinkDeps) {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.warn(line));
  const push = deps.push ?? createPushSender(process.env);
  const file = join(deps.dataDir, "mobile-devices.json");
  let devices: DeviceRecord[] = load();
  for (const device of devices) deps.sessions.holdForPairedDevice(device.sessionId);
  const pushed = new Set<string>();
  const presence = createPhonePresence({ now });
  /** pushes waiting out their grace, one per phone and conversation: a newer notification there replaces the older */
  const waiting = new Map<string, { timer: ReturnType<typeof setTimeout>; id: string }>();
  /** not read on any device, and the phone is not open on that conversation */
  const stillNews = (device: DeviceRecord, message: PushMessage) => !deps.isRead?.(message.id) && !presence.viewing(device.id, message.threadId);

  const desktops = createDesktopPresence({ now });
  const keep = (what: string, write: (log: PhonePushLog) => void) => {
    if (!deps.pushLog) return;
    try { write(deps.pushLog); } catch (error) { log(`mobile: could not keep ${what} (${(error as Error).message})`); }
  };
  /** the person a phone belongs to, null once its session is gone */
  const devicePerson = (device: DeviceRecord): string | null => {
    const session = deps.sessions.list().find((one) => one.id === device.sessionId);
    return session ? sessionPerson(session) : null;
  };
  /** the random token each person's desktops find their phones by in a notify frame; never their identity */
  const personTokens = new Map<string, string>();
  const tokenOf = (person: string) => {
    let token = personTokens.get(person);
    if (!token) { token = randomBytes(12).toString("base64url"); personTokens.set(person, token); }
    return token;
  };
  const holds = createDesktopHolds<DeviceRecord>({
    now, desktops, person: (device) => devicePerson(device),
    deliverable: (device, message) => devices.includes(device) && Boolean(device.push) && stillNews(device, message),
    deliver: (device, message, preview) => { void deliver(device, message, preview); },
    keep: (deviceId, notificationId, held) => keep("a held push", (pushLog) => pushLog.setHeld(deviceId, notificationId, held)),
  });

  function later(device: DeviceRecord, message: PushMessage, preview: string, wait = PUSH_GRACE_MS) {
    const key = `${device.id}\n${message.threadId}`;
    clearTimeout(waiting.get(key)?.timer);
    const timer = setTimeout(() => {
      if (waiting.get(key)?.timer === timer) waiting.delete(key);
      if (!devices.includes(device) || !device.push || !stillNews(device, message)) return;
      if (holds.shouldHold(device, message)) holds.hold(device, message, preview);
      else void deliver(device, message, preview);
    }, wait);
    timer.unref?.();
    waiting.set(key, { timer, id: message.id });
  }
  /** a phone showing this conversation that then goes quiet without saying it went away was likely suspended before it
   * could, and never saw this: it gets the push. One that checks in again was open and showed it. */
  function unlessCheckedIn(device: DeviceRecord, message: PushMessage, preview: string) {
    const at = now();
    const timer = setTimeout(() => {
      if (!devices.includes(device) || !device.push || presence.reportedSince(device.id, at) || deps.isRead?.(message.id)) return;
      void deliver(device, message, preview);
    }, Math.max(0, presence.overdueIn(device.id)));
    timer.unref?.();
  }
  /** a phone whose notifications a read can take away: an iPhone, or an Android app that draws its own */
  const withdraws = (registration: DeviceRecord["push"]) => Boolean(registration && (registration.draws || registration.service === "apns"));
  /** what each phone that can take a notification away was sent and still shows, per conversation */
  const shown = new Map<string, Map<string, ShownThread>>();
  function setShown(deviceId: string, threadId: string, thread: ShownThread | null) {
    const threads = shown.get(deviceId) ?? new Map<string, ShownThread>();
    shown.set(deviceId, threads);
    threads.delete(threadId);
    if (thread) threads.set(threadId, thread);
    keep("what a phone shows", (pushLog) => pushLog.setShown(deviceId, threadId, thread));
    if (threads.size > 100) setShown(deviceId, threads.keys().next().value!, null);
  }
  function remember(device: DeviceRecord, message: PushMessage) {
    const thread = shown.get(device.id)?.get(message.threadId) ?? { ids: [], botId: message.botId, botName: message.botName };
    setShown(device.id, message.threadId, { ...thread, ids: [...thread.ids.filter((id) => id !== message.id), message.id].slice(-20) });
  }
  /** a conversation read anywhere clears its notification on every phone that was shown it, even with the app closed: a
   * `read` push naming the newest line it got (data only on Android, a background push on an iPhone) */
  function clearElsewhere(done: ReadonlySet<string>) {
    for (const device of devices) {
      const threads = shown.get(device.id);
      const registration = device.push;
      if (!threads || !registration || !withdraws(registration)) continue;
      for (const [threadId, thread] of Array.from(threads.entries())) {
        const left = thread.ids.filter((id) => !done.has(id));
        if (left.length === thread.ids.length) continue;
        setShown(device.id, threadId, left.length ? { ...thread, ids: left } : null);
        if (left.length) continue;
        // an iPhone's count goes in its own badge push (syncBadges): Apple wants none in a background push
        const badge = registration.service === "apns" ? undefined : deps.unreadCount?.();
        void push.send({
          service: registration.service, token: registration.token,
          ...(registration.environment ? { environment: registration.environment } : {}), ...(registration.draws ? { draws: true } : {}),
        }, {
          id: thread.ids[thread.ids.length - 1], ids: thread.ids, kind: READ_KIND, title: "", botId: thread.botId, botName: thread.botName, threadId,
          ...(badge !== undefined ? { badge } : {}),
        }).catch(() => "failed" as const);
      }
    }
  }
  /** the count each iPhone's icon shows, as last sent to it; an iPhone changes its icon only when a push says so */
  const iconShows = new Map<string, number>();
  let badgeSync: ReturnType<typeof setTimeout> | null = null;
  function syncBadges() {
    if (badgeSync || !push.sendBadge) return;
    badgeSync = setTimeout(() => {
      badgeSync = null;
      const count = deps.unreadCount?.();
      if (count === undefined) return;
      for (const device of devices) {
        const registration = device.push;
        if (registration?.service !== "apns" || iconShows.get(device.id) === count) continue;
        void push.sendBadge!({ service: "apns", token: registration.token, ...(registration.environment ? { environment: registration.environment } : {}) }, count)
          .catch(() => "failed" as const)
          .then((outcome) => {
            if (outcome === "sent") iconShows.set(device.id, count);
            if (outcome === "gone" && device.push === registration) { device.push = null; persist(); }
          });
      }
    }, BADGE_SYNC_MS);
    badgeSync.unref?.();
  }
  function read(ids: readonly string[]) {
    const done = new Set(ids);
    for (const [key, one] of waiting) if (done.has(one.id)) { clearTimeout(one.timer); waiting.delete(key); }
    holds.read(done);
    for (const id of done) desktops.forget(id);
    clearElsewhere(done);
    syncBadges();
  }
  const activities = createTurnActivities({
    now,
    send: (target, message) => push.sendActivity?.({ service: "apns", ...target }, message) ?? Promise.resolve("skipped"),
    startTargets: () => {
      const live = new Set(deps.sessions.list().map((session) => session.id));
      return devices.flatMap((device) => device.activityStart && live.has(device.sessionId) && presence.away(device.id)
        ? [{ deviceId: device.id, token: device.activityStart.token, ...(device.activityStart.environment ? { environment: device.activityStart.environment } : {}) }]
        : []);
    },
  });

  /** what goes to this phone: the preview sealed to its own key, and the app icon's count as it stands now */
  function forPhone(registration: NonNullable<DeviceRecord["push"]>, message: PushMessage, preview: string): PushMessage {
    let sealed: string | undefined;
    if (registration.previewKey && preview) {
      try { sealed = sealToPhone(registration.previewKey, preview, PUSH_PREVIEW_SEAL); } catch { sealed = undefined; }
    }
    const badge = deps.unreadCount?.();
    const environmentId = deps.workspace().environmentId;
    return { ...message, ...(environmentId ? { environmentId } : {}), ...(sealed ? { sealed } : {}), ...(badge !== undefined ? { badge } : {}) };
  }

  /** sends now; a push the service could not take goes again at 10 s, 60 s and 5 min while it is still news to the phone */
  function deliver(device: DeviceRecord, message: PushMessage, preview: string, attempt = 0): Promise<void> {
    const registration = device.push;
    if (!registration) return Promise.resolve();
    const shown = forPhone(registration, message, preview);
    return push.send({
      service: registration.service, token: registration.token,
      ...(registration.environment ? { environment: registration.environment } : {}), ...(registration.draws ? { draws: true } : {}),
    }, shown)
      .catch(() => "failed" as const)
      .then((outcome) => {
        if (outcome === "sent" && registration.service === "apns" && shown.badge !== undefined) iconShows.set(device.id, shown.badge);
        if (outcome === "gone" && device.push === registration) { device.push = null; persist(); }
        if (outcome === "sent" && withdraws(registration)) remember(device, message);
        const wait = PUSH_RETRY_MS[attempt];
        if (outcome !== "failed" || wait === undefined) return;
        const timer = setTimeout(() => {
          if (device.push !== registration || !devices.includes(device) || !stillNews(device, message)) return;
          void deliver(device, message, preview, attempt + 1);
        }, wait);
        timer.unref?.();
      });
  }

  function load(): DeviceRecord[] {
    try {
      const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
      if (parsed.success) return parsed.data.devices;
      log("mobile: mobile-devices.json is not readable; starting with no phones");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") log(`mobile: could not read phones (${(error as Error).message})`);
    }
    return [];
  }
  function persist() {
    mkdirSync(deps.dataDir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ v: 1, devices }), { mode: 0o600 });
    renameSync(tmp, file);
  }

  function forgetDevice(id: string) {
    presence.forget(id);
    activities.forgetDevice(id);
    shown.delete(id);
    holds.forgetDevice(id);
    keep("a removed phone", (pushLog) => pushLog.forgetDevice(id));
  }
  /** devices whose session ended some other way (expiry, the session list in settings) go with it */
  function prune(): boolean {
    const live = devices.filter((device) => deps.sessions.isLive(device.sessionId));
    if (live.length === devices.length) return false;
    for (const device of devices) if (!live.includes(device)) forgetDevice(device.id);
    devices = live;
    persist();
    return true;
  }
  deps.sessions.onSessionRevoked((sessionId) => {
    if (!devices.some((device) => device.sessionId === sessionId)) return;
    for (const device of devices) if (device.sessionId === sessionId) forgetDevice(device.id);
    devices = devices.filter((device) => device.sessionId !== sessionId);
    persist();
  });

  function publicDevice(device: DeviceRecord): MobileDevice | null {
    const session = deps.sessions.list().find((one) => one.id === device.sessionId);
    if (!session) return null;
    return { id: device.id, name: device.name, platform: device.platform, createdAt: device.createdAt, lastSeenAt: session.lastSeenAt, expiresAt: session.expiresAt, push: device.push?.service ?? null };
  }

  function workspace(): MobileLinkPayload["workspace"] {
    const own = deps.workspace();
    return { name: own.name.slice(0, 80), environmentId: own.environmentId, kind: own.kind };
  }

  function httpsRoutes(): MobileTransport[] {
    const origin = deps.publicOrigin();
    return origin ? mobileTransports([{ kind: "https", url: origin }]) : [];
  }

  /** an origin the caller names goes in a code only when it serves this very workspace, so a typo or someone else's
   * server never gets a phone's pairing secret */
  async function servesThisWorkspace(value: unknown): Promise<string | null> {
    if (typeof value !== "string" || value.length > 2048) return null;
    let origin: string;
    try {
      const url = new URL(value.trim());
      if (url.protocol !== "https:" || url.username || url.password || (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) return null;
      origin = url.origin;
    } catch { return null; }
    const own = deps.workspace().environmentId;
    if (!own) return null;
    try {
      const response = await (deps.fetch ?? fetch)(`${origin}/.well-known/duskbot/environment`, { redirect: "error", signal: AbortSignal.timeout(ORIGIN_CHECK_MS) });
      const descriptor = await response.json().catch(() => null) as { environmentId?: unknown } | null;
      return response.ok && descriptor?.environmentId === own ? origin : null;
    } catch { return null; }
  }

  async function routes(): Promise<MobileRoutesResponse> {
    const companion = deps.companion ? await deps.companion().catch(() => null) : null;
    const isHttps = (route: MobileTransport): route is MobileRoutesResponse["https"][number] => route.kind === "https";
    const isCompanion = (route: MobileTransport): route is NonNullable<MobileRoutesResponse["companion"]>[number] => route.kind === "companion";
    return {
      https: httpsRoutes().filter(isHttps),
      companion: companion ? mobileTransports(companion.slice(0, 16).map((one) => ({ ...one, kind: "companion", net: one.kind }))).filter(isCompanion) : null,
    };
  }

  async function pairing(auth: RequestAuth, body: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
    if (!ownerOrAdmin(auth) || (auth.kind === "loopback" && auth.companionDevice)) return { status: 403, body: { error: "Only the owner or an admin can pair a phone." } };
    const refusal = deps.refusal();
    if (refusal) return { status: 403, body: { error: refusal, code: "sign_in_instead" } };
    prune();
    if (devices.length >= MAX_DEVICES) return { status: 409, body: { error: `This workspace already has ${MAX_DEVICES} phones. Remove one first.` } };
    const allowed: Scope[] = auth.kind === "loopback" ? ["admin", "client"] : auth.scopes.filter((scope): scope is Scope => scope === "admin" || scope === "client");
    const asked = Array.isArray(body.scopes) ? body.scopes.filter((scope): scope is Scope => scope === "admin" || scope === "client") : allowed;
    const scopes = asked.filter((scope) => allowed.includes(scope));
    if (!scopes.length) return { status: 400, body: { error: "scopes must be admin and/or client" } };
    if (!scopes.includes("client")) scopes.push("client");
    const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 60) : "Phone";
    const companion = Array.isArray(body.companion) ? body.companion.slice(0, 16).map((one) => ({ ...(one as object), kind: "companion", net: (one as { kind?: unknown })?.kind })) : [];
    const named = body.origin === undefined ? null : await servesThisWorkspace(body.origin);
    if (body.origin !== undefined && !named) return { status: 409, body: { error: "That address does not answer as this workspace over HTTPS, so a phone could not use it.", code: "origin_unverified" } };

    const via = mobileTransports([...(named ? [{ kind: "https", url: named }] : []), ...httpsRoutes(), ...companion]);
    if (!via.length) return { status: 409, body: { error: "A phone cannot reach this workspace yet: turn on phone access or give it a public address first.", code: "unreachable" } };
    const opened = deps.sessions.openPairing({ scopes, label, ttlMs: MOBILE_GRANT_TTL_MS });
    const payload: MobileLinkPayload = { v: MOBILE_LINK_VERSION, workspace: workspace(), grant: { id: opened.id, secret: opened.credential, expiresAt: opened.expiresAt, issuedAt: now() }, via };
    const answer: MobilePairingResponse = { payload, link: mobileLinkUrl(payload), expiresAt: opened.expiresAt };
    return { status: 200, body: answer };
  }

  async function redeem(req: IncomingMessage, body: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
    const refusal = deps.refusal();
    if (refusal) return { status: 403, body: { error: refusal, code: "sign_in_instead" } };
    const secret = typeof body.secret === "string" ? body.secret.slice(0, 200) : "";
    const attemptId = typeof body.attemptId === "string" ? body.attemptId : undefined;
    const device = body.device as Record<string, unknown> | undefined;
    const name = typeof device?.name === "string" ? device.name.slice(0, 80) : "";
    const platform = MOBILE_PLATFORMS.find((one) => one === device?.platform) ?? "other";
    const app = typeof device?.app === "string" ? device.app.replace(/[^\w .+-]/g, "").slice(0, 40) : undefined;
    const install = typeof device?.install === "string" && INSTALL_ID.test(device.install) ? device.install : undefined;
    if (!secret) return { status: 400, body: { error: "secret is required" } };
    const exchanged = deps.sessions.exchange({ code: secret, label: name, attemptId, source: requestSource(req), fallbackLabel: labelFromUserAgent(req.headers["user-agent"]) });
    // a wrong secret here is an expired or already used grant (the phone only has what the desktop made): 410 reads as
    // expired on every app version, where 401 read as "refused"
    if (!exchanged.ok) return exchanged.status === 401 ? { status: 410, body: { error: exchanged.error, code: "expired" } } : { status: exchanged.status, body: { error: exchanged.error } };
    deps.sessions.holdForPairedDevice(exchanged.session.id);
    // a retried attempt gets the device it already opened
    let record = devices.find((one) => one.sessionId === exchanged.session.id);
    if (!record) {
      record = { id: randomUUID(), sessionId: exchanged.session.id, name: exchanged.session.label, platform, ...(app ? { app } : {}), ...(install ? { install } : {}), createdAt: now(), push: null };
      devices.push(record);
      const kept = record;
      if (install) for (const replaced of devices.filter((one) => one !== kept && one.install === install)) revoke(replaced.id);
    }
    persist();
    const answer: MobileRedeemResponse = { token: exchanged.token, device: publicDevice(record)!, workspace: workspace(), scopes: exchanged.session.scopes };
    return { status: 200, body: answer };
  }

  function revoke(id: string): boolean {
    const device = devices.find((one) => one.id === id);
    if (!device) return false;
    forgetDevice(id);
    devices = devices.filter((one) => one.id !== id);
    persist();
    deps.sessions.revoke(device.sessionId);
    return true;
  }

  /** A session signed in with a link (the old `duskbot pair` invite, a dusk cloud's sign-in) is not a phone yet, so it
   * could never get a push. It may make itself one: only its own native bearer session, never a browser's cookie, a
   * person's email sign-in, a team member's or a move-in's, whose notifications are not the workspace's to fan out. */
  function adoptSelf(auth: RequestAuth, body: Record<string, unknown>): { status: number; body: unknown } {
    const own = deviceOf(auth);
    if (own) return { status: 200, body: { device: publicDevice(own) } };
    if (auth.kind !== "session" || auth.via !== "bearer") return { status: 403, body: { error: "Only the phone app's own sign-in can become a paired phone.", code: "not_adoptable" } };
    const session = auth.session;
    if (!deps.adoptSessions && (deps.refusal() || session.email || session.owner || session.membershipAuthority || session.cookieOnly || session.moveIn)) {
      return { status: 403, body: { error: "This sign-in cannot become a paired phone. Pair the phone from the computer instead.", code: "not_adoptable" } };
    }
    prune();
    if (devices.length >= MAX_DEVICES) return { status: 409, body: { error: `This workspace already has ${MAX_DEVICES} phones. Remove one first.` } };
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : session.label.slice(0, 80);
    const platform = MOBILE_PLATFORMS.find((one) => one === body.platform) ?? "other";
    const app = typeof body.app === "string" ? body.app.replace(/[^\w .+-]/g, "").slice(0, 40) : undefined;
    const install = typeof body.install === "string" && INSTALL_ID.test(body.install) ? body.install : undefined;
    const record: DeviceRecord = { id: randomUUID(), sessionId: session.id, name, platform, ...(app ? { app } : {}), ...(install ? { install } : {}), createdAt: now(), push: null };
    devices.push(record);
    deps.sessions.holdForPairedDevice(session.id);
    if (install) for (const replaced of devices.filter((one) => one !== record && one.install === install)) revoke(replaced.id);
    persist();
    log(`mobile: a signed-in phone (${platform}) became a paired phone`);
    return { status: 200, body: { device: publicDevice(record) } };
  }

  /** one push to each phone asked for, sent now (no grace, no retries) so the answer says what the push service did */
  async function testPush(targets: DeviceRecord[]): Promise<PushTestResponse> {
    const results = await Promise.all(targets.map(async (device) => {
      const registration = device.push;
      const base = { id: device.id, name: device.name, platform: device.platform, service: registration?.service ?? null };
      if (!registration) return { ...base, outcome: "unregistered" as const };
      const message: PushMessage = { id: `push-test-${randomUUID()}`, kind: "test", title: "Test notification", botId: "dusk", botName: "dusk bot", threadId: "push-test" };
      const outcome = await push.send({ service: registration.service, token: registration.token, ...(registration.environment ? { environment: registration.environment } : {}) }, message).catch(() => "failed" as const);
      if (outcome === "gone" && device.push === registration) { device.push = null; persist(); }
      return { ...base, outcome: outcome === "refused" ? "failed" as const : outcome };
    }));
    return { results };
  }

  function pushTargets(adminOnly: boolean) {
    const sessions = new Map(deps.sessions.list().map((session) => [session.id, session]));
    return devices.flatMap((device) => {
      const session = sessions.get(device.sessionId);
      return device.push && session && (!adminOnly || session.scopes.includes("admin")) ? [{ device, push: device.push, session }] : [];
    });
  }

  async function notify(notification: NotificationLogEntry, options: NotifyPhonesOptions = {}) {
    if (options.person || notification.forPerson || pushed.has(notification.id)) return;
    pushed.add(notification.id);
    if (pushed.size > 500) pushed.delete(pushed.values().next().value!);
    const elsewhere = new Set(options.relayedPushedTo);
    const targets = pushTargets(options.adminOnly === true).filter((target) => !elsewhere.has(pushDigest(target.push)));
    if (!targets.length) return;
    const message = pushMessageOf(notification);
    const preview = pushPreview(notification);
    await Promise.all(targets.map(({ device, session }) => {
      if (presence.viewing(device.id, message.threadId)) return unlessCheckedIn(device, message, preview);
      // the person's desktop holds its banner the grace out while this phone is open, then says whether it showed it
      const desktopWaits = answering(device) && desktops.anyHere(sessionPerson(session));
      later(device, message, preview, PUSH_GRACE_MS + (desktopWaits ? DESKTOP_ACK_MS : 0));
    }));
  }

  /** open in the foreground, checked in on time, and reachable by push: only such a phone may quiet a desktop's banner,
   * since one that went quiet or cannot be pushed would leave nothing to notify the person */
  const answering = (device: DeviceRecord) => Boolean(device.push) && !presence.away(device.id) && presence.overdueIn(device.id) > 0;

  /** where each person's phones are for this conversation, by their desktops' token: one open on it, else one open in
   * the foreground on another */
  function phones(threadId: string, adminOnly: boolean): Record<string, NotifyPhoneState> {
    const out: Record<string, NotifyPhoneState> = {};
    const sessions = new Map(deps.sessions.list().map((session) => [session.id, session]));
    for (const device of devices) {
      const session = sessions.get(device.sessionId);
      if (!session || (adminOnly && !session.scopes.includes("admin")) || !answering(device)) continue;
      const token = tokenOf(sessionPerson(session));
      if (presence.viewing(device.id, threadId)) out[token] = "viewing";
      else out[token] ??= "open";
    }
    return out;
  }

  /** the desktop's person, or null for what is not a person's desktop: a phone, a companion phone, a service */
  function desktopPerson(auth: RequestAuth): string | null {
    if (deviceOf(auth)) return null;
    if (auth.kind === "loopback") return auth.trust === "service" || auth.companionDevice ? null : OWNER;
    return auth.kind === "session" ? sessionPerson({ ...auth.session, scopes: auth.scopes }) : null;
  }

  /** PUT /api/mobile/desktop: the person is or is not at a desktop, and what it just put in front of them */
  function desktopReport(auth: RequestAuth, body: Record<string, unknown>): { status: number; body: unknown } {
    const person = desktopPerson(auth);
    if (!person) return { status: 403, body: { error: "Only a person's desktop says where they are." } };
    const client = typeof body.client === "string" && DESKTOP_CLIENT.test(body.client) ? body.client : null;
    if (!client || typeof body.here !== "boolean") return { status: 400, body: { error: "client and here are required" } };
    if (body.shown !== undefined && (!Array.isArray(body.shown) || body.shown.length > 200 || !body.shown.every((id) => typeof id === "string" && NOTIFICATION_ID.test(id)))) {
      return { status: 400, body: { error: "shown must be a list of notification ids" } };
    }
    desktops.report(client, person, body.here);
    if (body.shown?.length) desktops.saw(client, body.shown as string[]);
    holds.release();
    return { status: 200, body: { ok: true, person: tokenOf(person) } };
  }

  /** after a restart: what each phone still shows, so a read takes it away, and pushes that waited on a desktop, which go
   * unless a desktop that showed them says the person is still there within its lease */
  function restore() {
    if (!deps.pushLog) return;
    let saved: ReturnType<PhonePushLog["load"]>;
    try { saved = deps.pushLog.load(); } catch (error) { log(`mobile: could not read what phones were sent (${(error as Error).message})`); return; }
    for (const one of saved.shown) {
      if (!devices.some((device) => device.id === one.deviceId)) continue;
      const threads = shown.get(one.deviceId) ?? new Map<string, ShownThread>();
      shown.set(one.deviceId, threads);
      threads.set(one.threadId, { botId: one.botId, botName: one.botName, ids: one.ids });
    }
    for (const one of saved.held) {
      const device = devices.find((candidate) => candidate.id === one.deviceId);
      if (!device || deps.isRead?.(one.message.id)) { keep("a held push", (pushLog) => pushLog.setHeld(one.deviceId, one.message.id, null)); continue; }
      holds.restore(device, one);
    }
    holds.releaseAfter(DESKTOP_PRESENCE_LEASE_MS);
  }

  const deviceOf = (auth: RequestAuth) => (auth.kind === "session" ? devices.find((device) => device.sessionId === auth.session.id) ?? null : null);
  const adoptable = (auth: RequestAuth) => Boolean(deps.adoptSessions) && auth.kind === "session" && auth.via === "bearer";

  activeNotify = (notification, options) => { void notify(notification, options).catch((error) => log(`mobile: push failed (${(error as Error).message})`)); };
  activeTurnActivity = (threadId, event, context) => activities.event(threadId, event, context);
  activeRead = read;
  activePhones = phones;
  reportPushedTo((adminOnly) => pushTargets(adminOnly)
    .filter((target) => push.configured.includes(target.push.service)).map((target) => pushDigest(target.push)));
  restore();

  return {
    /** POST /api/mobile/redeem, before the auth gate: the grant's secret is the authorization */
    async publicRoute(req: IncomingMessage, res: import("node:http").ServerResponse, path: string, method: string, json: Json, readBody: ReadBody): Promise<boolean> {
      if (path !== "/api/mobile/redeem") return false;
      if (method !== "POST") { json(res, 405, { error: "method not allowed" }); return true; }
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) { json(res, 415, { error: "send JSON" }); return true; }
      const body = await readBody(req, 16_384) as Record<string, unknown> | null;
      const answer = await redeem(req, body && typeof body === "object" ? body : {});
      if (answer.status !== 200) log(`mobile: redeem refused from ${requestSource(req)} (${answer.status})`);
      res.setHeader("cache-control", "no-store");
      json(res, answer.status, answer.body);
      return true;
    },
    /** behind the auth gate */
    async route(ctx: { req: IncomingMessage; res: import("node:http").ServerResponse; path: string; method: string; auth: RequestAuth; json: Json; readBody: ReadBody }): Promise<boolean> {
      const { req, res, path, method, auth, json } = ctx;
      if (!path.startsWith("/api/mobile/")) return false;
      const body = async () => { const value = await ctx.readBody(req, 64_000); return value && typeof value === "object" ? value as Record<string, unknown> : {}; };
      res.setHeader("cache-control", "no-store");
      if (path === "/api/mobile/pairing" && method === "POST") { const answer = await pairing(auth, await body()); json(res, answer.status, answer.body); return true; }
      if (path === "/api/mobile/devices" && method === "GET") {
        if (!ownerOrAdmin(auth)) { json(res, 403, { error: "Only the owner or an admin can see phones." }); return true; }
        prune();
        json(res, 200, { devices: devices.map(publicDevice).filter(Boolean), current: deviceOf(auth)?.id ?? null });
        return true;
      }
      const one = /^\/api\/mobile\/devices\/([\w-]{1,64})$/.exec(path);
      if (one && method === "DELETE") {
        const own = deviceOf(auth)?.id === one[1];
        if (!own && !ownerOrAdmin(auth)) { json(res, 403, { error: "Only the owner or an admin can remove a phone." }); return true; }
        const removed = revoke(one[1]);
        json(res, removed ? 200 : 404, removed ? { ok: true } : { error: "no such phone" });
        return true;
      }
      if (path === "/api/mobile/routes" && method === "GET") {
        const device = deviceOf(auth);
        if (!device && !adoptable(auth)) { json(res, 404, { error: "this session is not a paired phone" }); return true; }
        json(res, 200, await routes());
        return true;
      }
      if (path === "/api/mobile/device" && method === "GET") {
        const device = deviceOf(auth);
        // `delivering`: whether this server has keys to send a push for its registration.
        // `previewKey`: whether its registration holds a key to seal previews to; never the key itself
        json(res, device ? 200 : 404, device ? {
          device: publicDevice(device),
          delivering: device.push ? push.configured.includes(device.push.service) : null,
          previewKey: device.push ? Boolean(device.push.previewKey) : null,
        } : { error: "this session is not a paired phone", code: NOT_PAIRED });
        return true;
      }
      if (path === "/api/mobile/device" && method === "POST") { const answer = adoptSelf(auth, await body()); json(res, answer.status, answer.body); return true; }
      if (path === "/api/mobile/push/test" && method === "POST") {
        const own = deviceOf(auth);
        if (!own && !ownerOrAdmin(auth)) { json(res, 404, { error: "this session is not a paired phone", code: NOT_PAIRED }); return true; }
        prune();
        const asked = (await body()).deviceId;
        const targets = own && !ownerOrAdmin(auth) ? [own] : typeof asked === "string" ? devices.filter((one) => one.id === asked) : own ? [own] : [...devices];
        if (typeof asked === "string" && !targets.length) { json(res, 404, { error: "no such phone" }); return true; }
        json(res, 200, await testPush(targets));
        return true;
      }
      if (path === "/api/mobile/push" && method === "GET") {
        if (!ownerOrAdmin(auth)) { json(res, 403, { error: "Only the owner or an admin can see where pushes go." }); return true; }
        json(res, 200, { own: [...push.configured] });
        return true;
      }
      if (path === "/api/mobile/push" && (method === "PUT" || method === "DELETE")) {
        const device = deviceOf(auth);
        if (!device) { json(res, 403, { error: "only a paired phone registers for push", code: NOT_PAIRED }); return true; }
        if (method === "DELETE") { device.push = null; persist(); json(res, 200, { ok: true }); return true; }
        const value = await body();
        const service = PUSH_SERVICES.find((one) => one === value.service);
        const token = typeof value.token === "string" ? value.token.trim() : "";
        const environment = value.environment === "sandbox" || value.environment === "production" ? value.environment : undefined;
        if (!service || !/^[\w:.-]{8,4096}$/.test(token)) { json(res, 400, { error: "service must be apns or fcm, with its device token" }); return true; }
        if (value.previewKey !== undefined && (typeof value.previewKey !== "string" || !usableX25519(value.previewKey))) { json(res, 400, { error: "previewKey must be an X25519 public key, base64url" }); return true; }
        const previewKey = typeof value.previewKey === "string" ? value.previewKey : undefined;
        const draws = service === "fcm" && value.draws === true;
        device.push = { service, token, ...(environment ? { environment } : {}), ...(previewKey ? { previewKey } : {}), ...(draws ? { draws } : {}), updatedAt: now() };
        iconShows.delete(device.id);
        for (const replaced of devices.filter((one) => one !== device && one.push?.service === service && one.push.token === token)) revoke(replaced.id);
        persist();
        const delivering = push.configured.includes(service);
        if (!delivering) log(`mobile push: a phone registered for ${service}, but this server has no ${service} keys to send pushes with; run duskbot push to see why (docs/phone-push.md)`);
        json(res, 200, { ok: true, delivering });
        return true;
      }
      if ((path === "/api/mobile/activity" || path === "/api/mobile/activity-start") && (method === "PUT" || method === "DELETE")) {
        const device = deviceOf(auth);
        if (!device || device.platform !== "ios") { json(res, 403, { error: "only a paired iPhone shows Live Activities" }); return true; }
        const value = await body();
        const token = typeof value.token === "string" ? value.token.trim() : "";
        const environment = value.environment === "sandbox" || value.environment === "production" ? value.environment : undefined;
        if (path === "/api/mobile/activity-start") {
          if (method === "DELETE") device.activityStart = null;
          else if (/^[0-9a-f]{16,512}$/i.test(token)) device.activityStart = { token, ...(environment ? { environment } : {}), updatedAt: now() };
          else { json(res, 400, { error: "token must be the push-to-start token, hex" }); return true; }
          persist();
          json(res, 200, { ok: true });
          return true;
        }
        const threadId = typeof value.threadId === "string" && /^[\w:.-]{1,128}$/.test(value.threadId) ? value.threadId : null;
        if (!threadId) { json(res, 400, { error: "threadId is required" }); return true; }
        if (method === "DELETE") { activities.unregister(device.id, threadId); json(res, 200, { ok: true }); return true; }
        if (!/^[0-9a-f]{16,512}$/i.test(token)) { json(res, 400, { error: "token must be the activity's push token, hex" }); return true; }
        activities.register(device.id, {
          threadId, token, ...(environment ? { environment } : {}),
          ...(typeof value.key === "string" ? { key: value.key } : {}),
          ...(typeof value.startedAt === "number" ? { startedAt: value.startedAt } : {}),
        });
        json(res, 200, { ok: true, delivering: push.configured.includes("apns") });
        return true;
      }
      if (path === "/api/mobile/presence" && method === "PUT") {
        const device = deviceOf(auth);
        if (!device) { json(res, 403, { error: "only a paired phone reports where it is" }); return true; }
        const value = await body();
        if (typeof value.away !== "boolean") { json(res, 400, { error: "away must be true or false" }); return true; }
        const viewing = value.threadId ?? null;
        if (viewing !== null && (typeof viewing !== "string" || !/^[\w:.-]{1,128}$/.test(viewing))) { json(res, 400, { error: "threadId must be a conversation id or null" }); return true; }
        presence.report(device.id, value.away, viewing);
        // the app open in the foreground on a Cloud home: the same hint as the desktop's focus, never someone using it
        if (!value.away) cloudPowerNow()?.noteFocus?.();
        json(res, 200, { ok: true });
        return true;
      }
      if (path === "/api/mobile/desktop" && method === "PUT") { const answer = desktopReport(auth, await body()); json(res, answer.status, answer.body); return true; }
      return false;
    },
    notify: (notification: NotificationLogEntry, options?: { adminOnly?: boolean; person?: string }) => notify(notification, options),
    /** these notifications were read somewhere: their pushes still waiting out the grace never go */
    read,
    turnActivity: (threadId: string, event: TurnActivityEvent, context?: { attributes?: TurnActivityAttributes; reply?: string }) => activities.event(threadId, event, context),
    /** for tests */
    activities: (threadId: string) => activities.state(threadId),
    /** for tests */
    state: () => ({ devices: devices.map((device) => ({ ...device })) }),
  };
}

function pushMessageOf(notification: NotificationLogEntry): PushMessage {
  return {
    id: notification.id, kind: notification.kind, title: notification.title, botId: notification.botId, botName: notification.botName, threadId: notification.threadId,
    ...(notification.groupId ? { groupId: notification.groupId } : {}), ...(notification.requestId ? { requestId: notification.requestId } : {}),
  };
}

const MESSAGE_KINDS = new Set(["done", "mention", "brief", "wait", "delegation-settled", "notice"]);
const PREVIEW_MAX = 240;

/** The line a phone shows under the bot's name: what the bot said, or for an ask or a problem what it is and its detail. */
export function pushPreview(notification: Pick<NotificationLogEntry, "kind" | "title" | "body">): string {
  const body = notification.body.replace(/\s+/g, " ").trim();
  const line = MESSAGE_KINDS.has(notification.kind) && body ? body : [notification.title.trim(), body].filter(Boolean).join(": ");
  return line.length > PREVIEW_MAX ? `${line.slice(0, PREVIEW_MAX - 1).trimEnd()}\u2026` : line;
}

/** a low-order point (all zeros, say) makes every agreement fail, so a preview could never be sealed to this phone */
function usableX25519(pub: string): boolean {
  if (!B64URL_KEY.test(pub)) return false;
  try {
    const mine = generateKeyPairSync("x25519");
    diffieHellman({ privateKey: mine.privateKey, publicKey: createPublicKey({ key: { kty: "OKP", crv: "X25519", x: pub }, format: "jwk" }) });
    return true;
  } catch {
    return false;
  }
}
