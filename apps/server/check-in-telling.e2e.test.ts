import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { app, own, startCheckInWorld, tell, type CheckInWorld } from "./testing/check-in-world.ts";

let world: CheckInWorld;
beforeAll(async () => {
  world = await startCheckInWorld({ isClockMoved: true });
  await world.write(world.planner, "Plan the week.");
  await world.switchOn();
  expect(await world.nextLook()).toMatchObject({ outcome: { kind: "quiet" } });
}, 120_000);
afterAll(() => world?.close());

it("app news wakes a helper that may only read, and the main bot turns its report into a list item, a saved fact and one message", async () => {
  const { apps, google, main, api, messages, said, nextLook, inALook, promptsTo } = world;
  for (const id of ["gmail", "slack"]) await api("POST", `/api/connectors/apps/${id}/key`, { values: apps.key }, 201);
  google.mails = [{ id: "m1", threadId: "t1", at: world.clock.now(), from: "Ada <ada@example.test>", subject: "Q3 numbers", snippet: "By Friday please" }];
  inALook({
    helper: [
      app("gmail", "gmail_search_email", { subject: "Q3" }),
      app("gmail", "gmail_send_email", { receiver: ["ada@example.test"], subject: "Re: Q3", body: "Here" }),
      own("send_message", { text: "Hello from a look" }),
      own("check_in_list", { name: "From the helper", source: "Gmail" }),
      own("memory_update", { action: "write", type: "workstream", fact: "Helper project exists.", meta: { name: "Helper project" } }),
      tell("From the helper.", "From the helper"),
    ],
    report: "Ada asked on Monday for the Q3 numbers by Friday (Gmail, her mail of today). Sure. Next: send her the sheet.",
    mainBot: [
      app("slack", "slack_post_message", { channel: "general", text: "hi" }),
      own("check_in_list", { name: "No source given" }),
      own("check_in_list", { name: "Send Ada the Q3 numbers", line: "She asked by email today", waitsFor: "person", source: "Ada's email", nextStep: "Attach the sheet" }),
      own("memory_update", { action: "write", type: "world", fact: "Ada Moreau works on the Q3 numbers with them.", meta: { kind: "person", name: "Ada Moreau" } }),
      tell("Ada needs the Q3 numbers by Friday.", "Ada needs the Q3 numbers", { offers: [{ title: "Reply to Ada", reason: "She asked for Friday", instructions: "Draft the answer to Ada from the sheet" }] }),
      tell("One more thing.", "One more thing"),
    ],
  });
  apps.calls.length = 0;
  const look = await nextLook();
  expect(look.wokeBy).toEqual([
    { kind: "app", app: "gmail", name: "Gmail", from: "Ada <ada@example.test>", at: expect.any(Number) },
    { kind: "app", app: "slack", name: "Slack", at: expect.any(Number) },
  ]);
  expect(look.outcome).toEqual({ kind: "told", about: "Ada needs the Q3 numbers", });
  expect(look.read).toContainEqual({ kind: "app", app: "gmail", name: "Gmail" });
  expect(look.refused).toContainEqual({ app: "Slack", action: "Post Message", why: "The second AI couldn't check it." });
  expect(apps.calls.map((call) => call.action).filter((action) => action !== "custom_api_call")).toEqual(["gmail_search_email"]);
  const told = (await messages(main.threadId)).find((message) => message.text === "Ada needs the Q3 numbers by Friday.");
  expect(told).toMatchObject({ role: "bot" });
  expect((await said()).join("\n")).not.toMatch(/One more thing|Hello from a look|From the helper|hello from fake claude/);
  expect(look.costUsd).toBeCloseTo(0.02, 9);
  expect(look.did).toEqual([
    { kind: "listed", name: "Send Ada the Q3 numbers" },
    { kind: "remembered", text: "Ada Moreau works on the Q3 numbers with them." },
    { kind: "prepared", title: "Reply to Ada" },
  ]);
  const { items } = await api("GET", "/api/to-do");
  expect(items).toContainEqual(expect.objectContaining({ name: "Send Ada the Q3 numbers", line: "She asked by email today", waitsFor: "person", nextStep: "Attach the sheet", source: "Ada's email" }));
  expect(items.map((item: { name: string }) => item.name)).not.toEqual(expect.arrayContaining(["From the helper"]));
  const [lastHelper] = promptsTo("the helper's part").slice(-1), [toMainBot] = promptsTo("a report from your check-in").slice(-1);
  expect(lastHelper).toContain("See whether the sheet is ready");
  expect(lastHelper).toMatch(/Connected since your last look: (Gmail, Slack|Slack, Gmail)/);
  expect(toMainBot).toContain("Ada asked on Monday for the Q3 numbers by Friday");
}, 90_000);

it("writes a second time only after an answer, which pressing Start on an offered job is, never a third time on one day, and still sends what is urgent", async () => {
  const { main, planner, prompts, api, messages, said, nextLook, write, inALook, promptsTo } = world;
  inALook({ report: "A second matter.", mainBot: [tell("Second.", "Second")] });
  await write(planner, "Book a room.");
  expect(await nextLook()).toMatchObject({ outcome: { kind: "quiet" } });
  expect(await said()).not.toContain("Second.");
  const chat = await messages(main.threadId), card = chat.find((message) => message.card?.jobOffer), typed = chat.filter((message) => message.role === "user").length;
  expect(card.card.jobOffer.offers).toEqual([{ id: "offer-1", state: "open", title: "Reply to Ada", reason: "She asked for Friday" }]);
  const replies = (await said()).length;
  expect((await api("POST", `/api/threads/${main.threadId}/job-offers/${card.id}/offer-1/start`)).offer.state).toBe("started");
  await expect.poll(async () => (await said()).length, { timeout: 30_000 }).toBeGreaterThan(replies);
  expect(readFileSync(prompts, "utf8")).toContain("Draft the answer to Ada from the sheet");
  expect((await messages(main.threadId)).filter((message) => message.role === "user")).toHaveLength(typed);
  await api("DELETE", `/api/to-do/${(await api("GET", "/api/to-do")).items.find((item: { name: string }) => item.name === "Send Ada the Q3 numbers").id}`);
  expect((await nextLook()).outcome).toMatchObject({ kind: "told", about: "Second" });
  const told = promptsTo("the helper's part").at(-1)!;
  expect(told).toContain("Started the job you offered: Reply to Ada");
  expect(told).toMatch(/Took off the list, so not interested: Send Ada the Q3 numbers/);
  await write(main, "Thanks again.");
  expect((await nextLook()).outcome).toEqual({ kind: "quiet" });
  expect((await said()).filter((text) => text === "Second.")).toHaveLength(1);
  inALook({ report: "The train is cancelled.", mainBot: [tell("Your train tonight is cancelled.", "The train is cancelled", { urgent: true })] });
  await write(main, "One more.");
  expect((await nextLook()).outcome).toMatchObject({ kind: "told", about: "The train is cancelled" });
}, 120_000);
