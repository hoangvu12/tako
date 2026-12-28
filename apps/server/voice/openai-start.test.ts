import { afterEach, expect, it } from "vite-plus/test";

import { createOpenAi } from "./openai.ts";
import { STAND_IN_KEYS } from "./stand-in/call.ts";
import { startOpenAiStandIn } from "./stand-in/openai.ts";
import { CALL_LOOK_UPS } from "./look-ups/look-ups.ts";

const LONGER_THAN_A_START_MS = 16_000;

let standIn: Awaited<ReturnType<typeof startOpenAiStandIn>>;
afterEach(() => standIn.stop());

const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function startFails(prepare: (fake: typeof standIn["fake"], hangUp: AbortController) => void) {
  standIn = await startOpenAiStandIn();
  const hangUp = new AbortController();
  prepare(standIn.fake, hangUp);
  const opening = createOpenAi({ apiUrl: standIn.env.TAKO_OPENAI_LIVE_URL }).open({
    key: STAND_IN_KEYS.good, voice: "", speed: "normal", language: "auto", likely: [], instructions: "You are Ada.", lookUps: CALL_LOOK_UPS, history: [], picks: {}, pause: "normal", words: [], offer: "v=0\r\n",
  }, () => {}, hangUp.signal);
  await expect(opening).rejects.toMatchObject({ name: "CallRefused" });
}
const sessionIsClosed = (timeout = 3_000) => expect.poll(() => standIn.fake.sessions.map(({ closed }) => closed), { timeout }).toEqual([true]);

it.each<[string, Parameters<typeof startFails>[0]]>([
  ["the control connection is refused", (fake) => fake.refuseNextAttach(500)],
  ["no control connection ever opens", (fake) => fake.refuseEveryAttach(500)],
  ["the answer has nothing for the page", (fake) => fake.answerNextCreate({ text: (body) => JSON.stringify({ session: JSON.parse(body).session }) })],
  ["the answer is broken after the session's id", (fake) => fake.answerNextCreate({ text: (body) => body.slice(0, -1) })],
  ["the answer is cut off after the session's id", (fake) => fake.answerNextCreate({ text: (body) => body.slice(0, body.indexOf("transport")), breakConnectionAfter: true })],
  ["the person hangs up before it is made", (_fake, hangUp) => hangUp.abort()],
  ["the person hangs up while the control connection opens", (fake, hangUp) => void fake.leaveNextAttachUnanswered().then(() => hangUp.abort())],
])("closes an OpenAI session when %s", async (_when, prepare) => {
  await startFails(prepare);
  await sessionIsClosed();
});

it("does not keep a person who hung up waiting for OpenAI, and closes the session once it answers", async () => {
  let answered = false;
  await startFails((fake, hangUp) => {
    fake.answerNextCreate({ sendAfter: later(2_000).then(() => { answered = true; }) });
    void expect.poll(() => fake.sessions.length).toBe(1).then(() => hangUp.abort());
  });
  expect(answered).toBe(false);
  await sessionIsClosed();
});

it("closes an OpenAI session whose answer comes after the start was given up", async () => {
  await startFails((fake) => fake.answerNextCreate({ sendAfter: later(LONGER_THAN_A_START_MS) }));
  await sessionIsClosed(5_000);
}, 25_000);
