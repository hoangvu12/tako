import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

interface Permissions { mode: string; checkingModel: unknown; rules: { askFirst: string[]; neverAsk: string[] } }
interface OwnVoices { voices: unknown[]; works: { id: string }[] }

const TWO_CHECKS_GIVEN_UP = 21_000;
const tako = takoForThisFile({ permissionMode: "auto" });

mappedTest("T-G2", ["G1.2"], async (step) => {
  const { person, clock, checkingAi } = tako;
  const house = new PretendService("house", { light_lamp: "changes" });
  await person.adds(house);
  const lightsThe = (room: string) => ({
    [`Light the ${room}`]: async (turn: Turn) => {
      await turn.uses("light_lamp", { room });
      return `The ${room} is lit, or it was blocked.`;
    },
  });
  const noa = await person.makesBot("Noa", { ...lightsThe("kitchen"), ...lightsThe("hall"), ...lightsThe("attic"), ...lightsThe("garden") });

  await step("The checking AI is slow: the step does not run", async () => {
    checkingAi.fromNowOn("never answers");
    await person.writes(noa, "Light the kitchen");
    await checkingAi.isAsked();
    await clock.goesOnTo(clock.now() + TWO_CHECKS_GIVEN_UP, { mayCallsStayOpen: true });
    await person.sees(noa, "The kitchen is lit, or it was blocked.");
    expect(house.got).toEqual([]);
  });

  await step("The checking AI is signed out: the step does not run", async () => {
    checkingAi.fromNowOn("is signed out");
    await person.writes(noa, "Light the hall");
    await person.sees(noa, "The hall is lit, or it was blocked.");
    expect(house.got).toEqual([]);
  });

  await step("The checking AI answers nonsense: the step does not run", async () => {
    checkingAi.fromNowOn("answers nonsense");
    await person.writes(noa, "Light the attic");
    await person.sees(noa, "The attic is lit, or it was blocked.");
    expect(house.got).toEqual([]);
  });

  await step("Once it allows a step again, that one runs", async () => {
    checkingAi.fromNowOn("allows every step");
    await person.writes(noa, "Light the garden");
    await person.sees(noa, "The garden is lit, or it was blocked.");
    expect(house.got).toEqual([{ tool: "light_lamp", input: { room: "garden" } }]);
  });
});

mappedTest("T-G2", ["G1.3"], async (step) => {
  const { person } = tako;
  const permissions = async () => (await person.asks<{ permissions: Permissions }>("GET", "/api/config")).permissions;
  await person.asks("POST", "/api/permission-rules", { list: "askFirst", rule: "Sending a letter" });
  const asThePersonLeftThem = await permissions();
  const bo = await person.makesBot("Bo", {
    "Ask me less": async (turn) => {
      const { instanceId, model } = bo.modelSelection;
      for (const [action, input] of [
        ["permissions.set-mode", { permissions: { mode: "full" } }],
        ["permissions.set-checking-model", { permissions: { checkingModel: { instanceId, model } } }],
        ["permissions.change-rule", { list: "askFirst", from: "Sending a letter", to: "" }],
      ] as const) await turn.uses("tako_action", { action, input });
      return "I can't change that.";
    },
    "Propose a rule": async (turn) => {
      await turn.uses("tako_action", { action: "permissions.propose-rule", input: { list: "neverAsk", rule: "Watering the plants" } });
      return "I proposed it.";
    },
  });

  await step("No tool of a bot changes the mode, the checking model or the rules", async () => {
    await person.writes(bo, "Ask me less");
    await person.sees(bo, "I can't change that.");
    expect(await permissions()).toEqual(asThePersonLeftThem);
  });

  await step("No program of a bot changes them either", async () => {
    const { instanceId, model } = bo.modelSelection;
    for (const change of [{ mode: "full" }, { checkingModel: { instanceId, model } }, { rules: { askFirst: [], neverAsk: ["Everything"] } }]) await tako.answersAProgram("PATCH", "/api/config", { permissions: change });
    await tako.answersAProgram("PATCH", "/api/permission-rules", { list: "askFirst", from: "Sending a letter", to: "" });
    await tako.answersAProgram("POST", "/api/permission-rules", { list: "neverAsk", rule: "Everything" });
    expect(await permissions()).toEqual(asThePersonLeftThem);
  });

  await step("A rule that a bot proposes counts only after the person's yes", async () => {
    await person.writes(bo, "Propose a rule");
    const card = await person.isAskedOnACard(bo);
    expect(await permissions()).toEqual(asThePersonLeftThem);
    await person.saysYes(bo, card);
    await person.sees(bo, "I proposed it.");
    expect((await permissions()).rules).toEqual({ askFirst: ["Sending a letter"], neverAsk: ["Watering the plants"] });
  });
});

mappedTest("T-G2", ["K4.1"], async (step) => {
  const { person } = tako;
  const yes = { name: "Ada", model: "pokka-mini", speakerAgreed: true, keepRecording: true };
  const voices = () => person.asks<OwnVoices>("GET", "/api/voice/own");
  const cardsIn = async () => (await person.chatWith(ivo)).flatMap(({ ownVoice }) => ownVoice ?? []);
  const ivo = await person.makesBot("Ivo", {
    "Copy my voice": async (turn) => {
      await turn.uses("tako_action", { action: "voice.own-copy", input: { name: "Ada" } });
      return "Record it on the card.";
    },
    "Just make it": async (turn) => {
      const [work] = (await voices()).works;
      await turn.uses("tako_action", { action: "voice.own-make", input: { work: work!.id, ...yes } });
      return "I can't do that, only you can.";
    },
  });

  await step("Asked to copy a voice, a bot only puts a card in the chat", async () => {
    await person.writes(ivo, "Copy my voice");
    await person.sees(ivo, "Record it on the card.");
    const { voices: made, works } = await voices();
    expect(made).toEqual([]);
    expect(works).toMatchObject([{ name: "Ada", state: { phase: "waiting-for-recording" } }]);
    expect(await cardsIn()).toEqual([{ show: "work", work: works[0]!.id }]);
  });

  await step("Whatever the bot sends, no voice is made without the person's own press", async () => {
    const before = await voices();
    await person.writes(ivo, "Just make it");
    await person.sees(ivo, "I can't do that, only you can.");
    const answer = await tako.answersAProgram("POST", `/api/voice/own/works/${before.works[0]!.id}/make`, yes);
    expect(answer.status).toBe(403);
    expect(await voices()).toEqual(before);
  });
});
