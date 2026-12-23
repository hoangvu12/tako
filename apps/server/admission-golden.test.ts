// Golden freeze of every admission surface's policy: the recorded behaviour, not the wished-for one. A failing row means a
// surface's policy changed; pair an intentional change with an update here so the diff says so.
import { describe, expect, it } from "vite-plus/test";

import { admit } from "./admission.ts";

describe("admission golden tables", () => {
  it("direct-busy: steers plain text into a capable engine, parks everything else", () => {
    const plain = { carriesImages: false, pendingComputerSelection: false, engineCanSteer: true };
    expect(admit("direct-busy", plain)).toEqual({ action: "steer" });
    expect(admit("direct-busy", { ...plain, carriesImages: true })).toEqual({ action: "queue", blockedBy: "images" });
    expect(admit("direct-busy", { ...plain, pendingComputerSelection: true })).toEqual({ action: "queue" });
    expect(admit("direct-busy", { ...plain, engineCanSteer: false })).toEqual({ action: "queue" });
    expect(admit("direct-busy", {})).toEqual({ action: "queue" });
    expect(admit("direct-busy", { ...plain, followUp: "steer" })).toEqual({ action: "steer" });
    expect(admit("direct-busy", { ...plain, followUp: "queue" })).toEqual({ action: "queue", chose: "queue" });
    expect(admit("direct-busy", { ...plain, followUp: "restart" })).toEqual({ action: "queue", chose: "restart" });
    // A turn that cannot be steered queues a steer unchosen (it shows at once and runs next); a chosen queue stays chosen.
    expect(admit("direct-busy", { ...plain, engineCanSteer: false, followUp: "steer" })).toEqual({ action: "queue" });
    expect(admit("direct-busy", { ...plain, engineCanSteer: false, followUp: "queue" })).toEqual({ action: "queue", chose: "queue" });
    expect(admit("direct-busy", { ...plain, engineCanSteer: false, followUp: "restart" })).toEqual({ action: "queue", chose: "restart" });
  });

  it("direct-busy: nothing steers into a routine's or an outside event's turn; it runs next, and a chosen restart still restarts", () => {
    const automation = { carriesImages: false, pendingComputerSelection: false, engineCanSteer: true, automationTurn: true };
    expect(admit("direct-busy", automation)).toEqual({ action: "queue" });
    expect(admit("direct-busy", { ...automation, followUp: "steer" })).toEqual({ action: "queue" });
    expect(admit("direct-busy", { ...automation, carriesImages: true, engineCanSteerImages: true })).toEqual({ action: "queue" });
    expect(admit("direct-busy", { ...automation, followUp: "queue" })).toEqual({ action: "queue", chose: "queue" });
    expect(admit("direct-busy", { ...automation, followUp: "restart" })).toEqual({ action: "queue", chose: "restart" });
  });

  it("direct-busy: attachments steer into an engine that takes images mid-turn", () => {
    const images = { carriesImages: true, engineCanSteerImages: true, pendingComputerSelection: false, engineCanSteer: true };
    expect(admit("direct-busy", images)).toEqual({ action: "steer" });
    expect(admit("direct-busy", { ...images, engineCanSteer: false })).toEqual({ action: "queue" });
    expect(admit("direct-busy", { ...images, pendingComputerSelection: true })).toEqual({ action: "queue" });
    expect(admit("direct-busy", { ...images, carriesImages: false, engineCanSteerImages: false })).toEqual({ action: "steer" });
  });

  it("direct: starts on a free bot, parks behind slots and coordination", () => {
    expect(admit("direct", {}, {})).toEqual({ action: "start" });
    expect(admit("direct", {}, { atCapacity: true })).toEqual({ action: "queue", reason: "capacity" });
    expect(admit("direct", {}, { threadBusy: true })).toEqual({ action: "queue" });
    expect(admit("direct", {}, { parksBehindCoordination: true })).toEqual({ action: "queue" });
    expect(admit("direct", {}, { botBusy: true })).toEqual({ action: "start" });
  });

  it("guarded: any busy shape refuses guarded_busy; it never queues or steers", () => {
    expect(admit("guarded", {}, {})).toEqual({ action: "start" });
    for (const state of [
      { botBusy: true },
      { threadBusy: true },
      { atCapacity: true },
      { parksBehindCoordination: true },
    ]) {
      expect(admit("guarded", {}, state)).toEqual({ action: "refuse", code: "guarded_busy" });
    }
    expect(admit("guarded", {}, { botBusy: true })).toEqual({ action: "refuse", code: "guarded_busy" });
  });

  it("unattended: shares startTurn admission; busy means a missed run, never a queue", () => {
    expect(admit("unattended", {}, { botPresent: true })).toEqual({ action: "start" });
    expect(admit("unattended", {}, { botPresent: true, atCapacity: true })).toEqual({ action: "refuse", code: "busy" });
    expect(admit("unattended", {}, { botPresent: false })).toEqual({ action: "refuse", code: "missing" });
    expect(admit("unattended", {}, { botPresent: false, atCapacity: true })).toEqual({ action: "refuse", code: "missing" });
    expect(admit("unattended", {}, { botPresent: true, threadBusy: true, botBusy: true })).toEqual({ action: "start" });
  });

  it("peer: admits on the landing thread, and a slot, never whole-bot idleness", () => {
    expect(admit("peer", {}, {})).toEqual({ action: "start" });
    expect(admit("peer", {}, { threadBusy: true })).toEqual({ action: "refuse", code: "busy" });
    expect(admit("peer", {}, { atCapacity: true })).toEqual({ action: "refuse", code: "busy" });
    expect(admit("peer", {}, { botBusy: true })).toEqual({ action: "start" });
    expect(admit("peer", {}, { parksBehindCoordination: true })).toEqual({ action: "start" });
  });

  it("bot-opened-thread: a thread a bot opened queues behind a slot or its own running turn", () => {
    expect(admit("bot-opened-thread", {}, {})).toEqual({ action: "start" });
    expect(admit("bot-opened-thread", {}, { atCapacity: true })).toEqual({ action: "queue", reason: "capacity" });
    expect(admit("bot-opened-thread", {}, { threadBusy: true })).toEqual({ action: "queue", reason: undefined });
  });

  it("incident: a report to the Chief's reused incidents thread queues behind anything and is never refused", () => {
    expect(admit("incident", {}, {})).toEqual({ action: "start" });
    expect(admit("incident", {}, { threadBusy: true })).toEqual({ action: "queue" });
    expect(admit("incident", {}, { atCapacity: true })).toEqual({ action: "queue", reason: "capacity" });
    expect(admit("incident", {}, { parksBehindCoordination: true })).toEqual({ action: "start" });
    expect(admit("incident", {}, { botBusy: true })).toEqual({ action: "start" });
  });
});
