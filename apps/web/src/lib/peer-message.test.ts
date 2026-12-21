import { describe, expect, it } from "vite-plus/test";

import { peerLine, peerRequest, threadMail } from "./peer-message";

const NOTE = (opening: string, name: string, rest: string) =>
  `[${opening} @${name}, another bot in this dusk bot workspace${rest}]`;

describe("peerLine", () => {
  it("is null for the person's own line and for bot lines", () => {
    expect(peerLine({ role: "user", text: "hi" })).toBeNull();
    expect(peerLine({ role: "bot", text: NOTE("Message from", "Chief", " — x") })).toBeNull();
  });

  it("reads the author off the field and strips the note", () => {
    const text = `${NOTE("Message from", "Chief", " — not from your user. @Chief is waiting on your answer, so reply to them.")}\n\nWhich database?`;
    expect(peerLine({ role: "user", text, peerAsk: { botId: "b1", name: "Chief" } })).toEqual({
      botId: "b1",
      name: "Chief",
      delivery: "ask_bot",
      body: "Which database?",
    });
  });

  it("falls back to the note on rows stored before the field existed", () => {
    const text = `${NOTE("Delegated by", "Chief", ". Do the work and reply directly.")}\n\nWrite the summary.\n\n[Reason: followup]`;
    expect(peerLine({ role: "user", text })).toEqual({
      name: "Chief",
      delivery: "delegate_bot",
      body: "Write the summary.\n\n[Reason: followup]",
    });
    expect(peerLine({ role: "user", text: `${NOTE("Thread opened by", "Pam", " — x")}\n\nJob.` })?.delivery).toBe(
      "start_thread",
    );
  });

  it("keeps the field's author when the text has no note, and carries unattended", () => {
    expect(peerLine({ role: "user", text: "plain", peerAsk: { botId: "b1", name: "Scout", unattended: true } })).toEqual({
      botId: "b1",
      name: "Scout",
      delivery: "ask_bot",
      body: "plain",
      unattended: true,
    });
  });
});

describe("peerLine: the one note", () => {
  it("reads the author and what it is off the note, and strips it", () => {
    const text = "[From @Chief (bot) · message · information only: not from your user. @Chief is waiting on your answer, so reply to them.]\n\nWhich database?";
    expect(peerLine({ role: "user", text })).toEqual({ name: "Chief", delivery: "ask_bot", body: "Which database?" });
    const handed = "[From @Lead (bot) · assignment · on their behalf at your level: for the user's request \"ship it\". This is your task.]\n\nShip it.";
    expect(peerLine({ role: "user", text: handed })).toEqual({ name: "Lead", delivery: "delegate_bot", body: "Ship it." });
  });

  it("does not read a note a person wrote into their own line", () => {
    expect(peerLine({ role: "user", text: "(From @Chief (bot) · message · information only] hi" })).toBeNull();
  });
});

describe("peerRequest", () => {
  const from = { botId: "pepper", name: "Pepper", color: "blue" as const };
  const request = { id: "r1", phase: "request" as const };

  it("labels a coordinate_bots request with the bot that sent it", () => {
    expect(peerRequest({ role: "bot", text: "@Engineer Check the export", from, roomRequest: request }, "engineer")).toEqual({
      botId: "pepper",
      name: "Pepper",
      delivery: "coordinate_bots",
      body: "@Engineer Check the export",
    });
  });

  it("is null for results, plain bot lines, user lines and the bot's own row", () => {
    expect(peerRequest({ role: "bot", text: "done", from, roomRequest: { id: "r1", phase: "result" } }, "engineer")).toBeNull();
    expect(peerRequest({ role: "bot", text: "hi", from }, "engineer")).toBeNull();
    expect(peerRequest({ role: "bot", text: "hi", roomRequest: request }, "engineer")).toBeNull();
    expect(peerRequest({ role: "user", text: "hi", from, roomRequest: request }, "engineer")).toBeNull();
    expect(peerRequest({ role: "bot", text: "hi", from, roomRequest: request }, "pepper")).toBeNull();
  });
});

describe("threadMail", () => {
  const peerAsk = { botId: "pepper", name: "Pepper" };
  const brief = "[Thread you opened yourself from #Plan the launch. The request below is your own words, not the person's: do the work here and end with a clear result they can read.]\n\nCheck the README.";
  const pasted = "#README check finished [thread id: t-1]:\n\nAll good.";

  it("reads a thread's result and drops its thread id from what the person reads", () => {
    expect(threadMail({ role: "user", peerAsk, text: pasted })).toEqual({
      kind: "result", botId: "pepper", name: "Pepper", title: "README check", ok: true, threadId: "t-1", body: "#README check finished:\n\nAll good.",
    });
  });

  it("drops the device a result came back from, even one with spaces in its name", () => {
    expect(threadMail({ role: "user", peerAsk, text: "#Build on Laptop failed [thread id: t-2]:\n\nIt broke." })).toMatchObject({ title: "Build", ok: false, body: "#Build failed:\n\nIt broke." });
    expect(threadMail({ role: "user", peerAsk, text: "#Build on Mac on Desk finished [thread id: t-2]:\n\nDone." })).toMatchObject({ title: "Build", body: "#Build finished:\n\nDone." });
  });

  it("keeps a local thread's whole title when it has the word on in it", () => {
    const titleOf = (threadId: string) => (threadId === "t-3" ? "Notes on pricing" : undefined);
    expect(threadMail({ role: "user", peerAsk, text: "#Notes on pricing finished [thread id: t-3]:\n\nDone." }, { titleOf })).toMatchObject({ title: "Notes on pricing", body: "#Notes on pricing finished:\n\nDone." });
    expect(threadMail({ role: "user", peerAsk, text: "From your parent thread #Notes on pricing on Mac on Desk [thread id: t-3]:\n\nHi." }, { titleOf })).toMatchObject({ from: "#Notes on pricing" });
  });

  it("reads a thread's opening brief without the framing written for the bot", () => {
    expect(threadMail({ role: "user", peerAsk, text: brief })).toEqual({ kind: "brief", botId: "pepper", name: "Pepper", from: "#Plan the launch", body: "Check the README." });
  });

  it("reads a message from a related thread without its device or thread id", () => {
    expect(threadMail({ role: "user", peerAsk, text: "From your parent thread #Plan on Laptop [thread id: p-1]:\n\nAlso check the docs." })).toEqual({
      kind: "message", botId: "pepper", name: "Pepper", from: "#Plan", threadId: "p-1", body: "Also check the docs.",
    });
    expect(threadMail({ role: "user", peerAsk, text: "From your child thread #Docs on Mac on Desk [thread id: c-1]:\n\nHalfway." })).toMatchObject({ kind: "message", from: "#Docs", body: "Halfway." });
  });

  it("folds a relayed line only in a room and only when no person sent it", () => {
    expect(threadMail({ role: "user", relayed: true, text: pasted }, { room: true })).toMatchObject({ kind: "result", title: "README check" });
    expect(threadMail({ role: "user", relayed: true, sender: { name: "Alex", member: true }, text: pasted }, { room: true })).toBeNull();
    expect(threadMail({ role: "user", relayed: true, text: pasted })).toBeNull();
  });

  it("never folds a row that carries a person's words, whatever it says", () => {
    expect(threadMail({ role: "user", peerAsk, relay: { kind: "reply", email: "other@example.org", name: "Other" }, text: pasted })).toBeNull();
    expect(threadMail({ role: "user", peerAsk, sender: { name: "Alex", member: true }, text: pasted })).toBeNull();
    expect(threadMail({ role: "user", peerAsk, via: "api", text: pasted })).toBeNull();
    expect(threadMail({ role: "user", relayed: true, via: "api", text: pasted }, { room: true })).toBeNull();
  });

  it("leaves the person's own lines, bot lines, unframed first lines and teammates' asks alone", () => {
    expect(threadMail({ role: "user", text: pasted })).toBeNull();
    expect(threadMail({ role: "user", text: brief })).toBeNull();
    expect(threadMail({ role: "bot", peerAsk, text: brief })).toBeNull();
    expect(threadMail({ role: "user", peerAsk, text: "Check the README on the build box." })).toBeNull();
    expect(threadMail({ role: "user", peerAsk: { botId: "amy", name: "Amy" }, text: "[From @Amy (bot) · message · reply to them]\n\nWhich database?" })).toBeNull();
  });
});
