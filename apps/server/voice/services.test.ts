import { describe, expect, it, vi } from "vite-plus/test";

import { VOICE_LANGUAGE_CODES } from "../../../packages/shared/voice-chat.ts";
import { VOICE_SERVICE_IDS, type VoiceServiceId } from "../../../packages/shared/voice-services.ts";
import type { OpenCall } from "./contract.ts";
import { landedOf, NEWS } from "./job-tools.ts";
import { baseLanguage } from "./languages.ts";
import { NEWS_TOLD, STAND_IN_KEYS, type Message } from "./stand-in/call.ts";
import { startDeepgramStandIn } from "./stand-in/deepgram.ts";
import { addOwnAgent, startElevenLabsStandIn } from "./stand-in/elevenlabs.ts";
import { startGeminiStandIn } from "./stand-in/gemini.ts";
import { startOpenAiStandIn } from "./stand-in/openai.ts";
import { SETTINGS_SENT } from "./stand-in/settings-sent.ts";
import { LANGUAGE_SENT, asked, call, elevenLabsWithItsAgent, kits, pause, serviceAt, timesIn, typed, using } from "./testing/service-calls.ts";

describe("the language of a call", () => {
  it.each(VOICE_SERVICE_IDS)("goes to %s as its own list writes it, or is refused where it has no voice, for every language Tako offers", async (id) => {
    const { standIn, service } = await kits[id](), { published, refused, in: sentIn } = LANGUAGE_SENT[id];
    const wrong: string[] = [];
    for (const language of VOICE_LANGUAGE_CODES.filter((one) => !refused.includes(one))) {
      const { remote, line } = await call({ standIn, service }, { language });
      const sent = sentIn(remote.received[0]!), base = baseLanguage(language);
      const listed = published.some((code) => baseLanguage(code) === base);
      if (language === "auto" || !listed ? sent !== undefined : !sent || !published.includes(sent) || baseLanguage(sent) !== base) wrong.push(`${language} went as ${sent}`);
      line.close();
    }
    expect(wrong).toEqual([]);
    const held = standIn.calls.length;
    for (const language of refused) await expect(service.open(asked(service, { language }), () => {}, AbortSignal.timeout(5_000))).rejects.toMatchObject({ name: "CallRefused", language });
    expect(standIn.calls.length).toBe(held);
  }, 30_000);

  it.each([["gemini", "pt-PT", "pt-PT"], ["gemini", "zh-CN", "zh-Hans"], ["deepgram", "zh-CN", "zh-CN"], ["xai", "zh-CN", "zh"], ["xai", "es-MX", "es-MX"], ["xai", "ca", undefined], ["elevenlabs", "pt-BR", "pt"]] as const)("reaches %s chosen as %s in the form %s", async (id, language, form) => {
    const { remote } = await call(await kits[id](), { language });
    expect(LANGUAGE_SENT[id].in(remote.received[0]!)).toBe(form);
  });

  it("has Deepgram speak Chinese with a Chinese voice", async () => {
    const standIn = await using(startDeepgramStandIn());
    const { remote } = await call({ standIn, service: serviceAt("deepgram", standIn) }, { language: "zh-CN" });
    expect(remote.settings!.agent.speak.provider.model).toMatch(/^flux-\w+-zh$/);
  });

  it.each(["ca", "de"])("has Tako's ElevenLabs agent hold a call in %s, asked in words to speak faster", async (language) => {
    const { standIn, service } = await elevenLabsWithItsAgent();
    expect(service.speeds({ language, voice: "" })).toEqual({ kind: "words" });
    const { remote, of, sees, talk } = await call({ standIn, service }, { language, speed: "faster" });
    remote.person("hello", { say: "Hello there." });
    await sees(talk).toEqual(["person: hello", "voice: Hello there."]);
    expect(of("closed")).toEqual([]);
    expect(remote.openingInstructions).toContain("Speak fast.");
  });

  it("brings the job tool of Tako's ElevenLabs agent up to date at the start of a call, and leaves an own agent's alone", async () => {
    const { standIn, service } = await elevenLabsWithItsAgent();
    const own = addOwnAgent(standIn.account, "Reception");
    const tools = () => [...standIn.account.tools].filter(([, tool]) => tool.tool_config.name === "delegate").map(([id, tool]) => [id, tool.tool_config.description]);
    const ownTool = [...standIn.account.tools.keys()].at(-1)!, { [ownTool]: _none, ...asMade } = Object.fromEntries(tools());
    for (const [id] of tools()) standIn.account.tools.get(id)!.tool_config.description = "as it was";
    await call({ standIn, service });
    await call({ standIn, service: serviceAt("elevenlabs", standIn, { whose: "own", id: own, setsSpeed: true, madeTools: [] }) });
    expect(Object.fromEntries(tools())).toEqual({ ...asMade, [ownTool]: "as it was" });
  });

  it("gives a Tako agent made before the voice could look things up that tool, and takes it away with the agent", async () => {
    const { standIn, service, agents } = await elevenLabsWithItsAgent(), [agent] = [...standIn.account.agents.values()] as [Message];
    const lookUp = [...standIn.account.tools].find(([, tool]) => tool.tool_config.name === "check_on_work")![0];
    standIn.account.tools.delete(lookUp);
    agent.conversation_config.agent.prompt.tool_ids = agent.conversation_config.agent.prompt.tool_ids.filter((id: string) => id !== lookUp);
    await call({ standIn, service });
    const now = [...standIn.account.agents.values()][0]!.conversation_config.agent.prompt.tool_ids.map((id: string) => standIn.account.tools.get(id)?.tool_config.name);
    expect(now.sort()).toEqual(["check_on_work", "delegate", "end_call", "keep_wishes", "look_at_commands", "look_at_edits", "look_in_history", "read_chat"]);
    await agents.removeTako();
    expect([standIn.account.agents.size, standIn.account.tools.size]).toEqual([0, 0]);
  });

  it("leaves a tool its owner put on Tako's ElevenLabs agent as it is, also when the agent goes", async () => {
    const { standIn, service, agents } = await elevenLabsWithItsAgent(), [agent] = [...standIn.account.agents.values()] as [Message];
    const theirs = { tool_config: { type: "client", name: "check_on_work", description: "mine", expects_response: true } }, { prompt } = agent.conversation_config.agent;
    const ours = prompt.tool_ids.find((id: string) => standIn.account.tools.get(id)!.tool_config.name === "check_on_work");
    standIn.account.tools.set("theirs", theirs);
    prompt.tool_ids = [...prompt.tool_ids.filter((id: string) => id !== ours), "theirs"];
    await call({ standIn, service });
    await agents.removeTako();
    expect([...standIn.account.tools]).toEqual([["theirs", theirs]]);
  });

  it("tells an own ElevenLabs agent to skip its turn only when its owner turned that on", async () => {
    const standIn = await using(startElevenLabsStandIn()), id = addOwnAgent(standIn.account, "Reception");
    const service = serviceAt("elevenlabs", standIn, { whose: "own", id, setsSpeed: true, madeTools: [] });
    expect((await call({ standIn, service })).remote.openingInstructions).not.toContain("skip_turn");
    standIn.account.agents.get(id)!.conversation_config.agent.prompt.built_in_tools = { skip_turn: { type: "system", name: "skip_turn" } };
    expect((await call({ standIn, service })).remote.openingInstructions).toContain("skip_turn");
  });

  it("tells an own ElevenLabs agent of looking things up only when its owner gave it the tool", async () => {
    const standIn = await using(startElevenLabsStandIn()), id = addOwnAgent(standIn.account, "Reception");
    const service = serviceAt("elevenlabs", standIn, { whose: "own", id, setsSpeed: true, madeTools: [] });
    expect((await call({ standIn, service })).remote.openingInstructions).not.toContain("check_on_work");
    standIn.account.tools.set("own_look", { tool_config: { type: "client", name: "check_on_work", expects_response: true } });
    standIn.account.agents.get(id)!.conversation_config.agent.prompt.tool_ids.push("own_look");
    expect((await call({ standIn, service })).remote.openingInstructions).toContain("check_on_work");
  });

  it.each([["pt-PT", "pt-br"], ["de", "de"], ["en", "en"]])("goes to an own ElevenLabs agent as its owner set it up: %s as %s", async (language, form) => {
    const standIn = await using(startElevenLabsStandIn());
    const service = serviceAt("elevenlabs", standIn, { whose: "own", id: addOwnAgent(standIn.account, "Reception"), setsSpeed: true, madeTools: [] });
    const { remote } = await call({ standIn, service }, { language });
    expect(remote.opening!.conversation_config_override.agent.language).toBe(form);
  });

  it.each([["the agent lacks it", "ca", undefined], ["calls may not switch to it", "de", "language"]] as const)("is named as the reason when an own ElevenLabs agent can't take the call: %s", async (_why, language, closed) => {
    const standIn = await using(startElevenLabsStandIn());
    const service = serviceAt("elevenlabs", standIn, { whose: "own", id: addOwnAgent(standIn.account, "Reception", closed), setsSpeed: true, madeTools: [] });
    await expect(service.open(asked(service, { language }), () => {}, AbortSignal.timeout(20_000))).rejects.toMatchObject({ name: "CallRefused", language });
    expect(standIn.calls).toEqual([]);
  });
});

describe("a call on Automatic", () => {
  const VOICE_OF = (message: Message) => message.speak.provider.model as string;

  async function onDeepgram(likely: readonly string[]) {
    const standIn = await using(startDeepgramStandIn());
    const { remote, sees, talk } = await call({ standIn, service: serviceAt("deepgram", standIn) }, { likely });
    const hears = async (language: string, words: string) => {
      remote.hearsLanguage = language;
      remote.person(words, { say: "Mm." });
      await sees(() => talk().slice(-2)).toEqual([`person: ${words}`, "voice: Mm."]);
    };
    return { settings: remote.settings!.agent as Message, hears, voices: () => remote.said("UpdateSpeak").map(VOICE_OF), listens: () => remote.said("UpdateListen").map(({ listen }) => listen.provider) };
  }

  it("has Deepgram listen for the likely languages it knows and start with a voice of the likeliest", async () => {
    const { settings } = await onDeepgram(["vi", "en-US", "is", "zh-TW"]);
    expect(settings.listen.provider).toMatchObject({ model: "flux-general-multi-v1.5", language_hints: ["vi", "en", "zh-CN"] });
    expect(VOICE_OF(settings)).toMatch(/^flux-\w+-vi$/);
  });

  it("keeps Deepgram's voice through short words heard in a language that is not likely, and changes at once between the likely ones", async () => {
    const { hears, voices, listens } = await onDeepgram(["vi", "en-US"]);
    await hears("gu", "હેલો");
    await hears("gu", "હેલો");
    expect(voices()).toEqual([]);
    await hears("en", "hello");
    expect(voices()).toEqual([expect.stringMatching(/-en$/)]);
    expect(listens()).toEqual([]);
  });

  it.each([["one whole sentence", ["Bonjour, est-ce que tu peux m'aider ?"]], ["short turns in a row", ["Oui, bonjour", "Tu vas bien ?"]]])("follows a person on Deepgram who changes to a language that was not likely: %s", async (_how, turns) => {
    const { hears, voices, listens } = await onDeepgram(["vi", "en-US"]);
    for (const words of turns) await hears("fr", words);
    expect(voices()).toEqual([expect.stringMatching(/-fr$/)]);
    expect(listens()).toEqual([{ type: "deepgram", version: "v2", model: "flux-general-multi-v1.5", language_hints: ["fr", "vi", "en"] }]);
  });

  it.each(VOICE_SERVICE_IDS)("tells the voice of %s which languages are likely, and nothing of them once a language is chosen", async (id) => {
    const kit = await kits[id](), told = async (language: string) => (await call(kit, { language, likely: ["vi", "en-US"] })).remote.openingInstructions;
    expect(await told("auto")).toContain("the likeliest first: Vietnamese, English.");
    expect(await told("de")).not.toContain("Vietnamese");
  });

  it("starts Tako's ElevenLabs agent in the likeliest language it speaks, and an own agent as its owner set it up", async () => {
    const { standIn, service } = await elevenLabsWithItsAgent(), likely = ["is", "vi", "en"];
    expect(LANGUAGE_SENT.elevenlabs.in((await call({ standIn, service }, { likely })).remote.received[0]!)).toBe("vi");
    const own = serviceAt("elevenlabs", standIn, { whose: "own", id: addOwnAgent(standIn.account, "Reception"), setsSpeed: true, madeTools: [] });
    expect(LANGUAGE_SENT.elevenlabs.in((await call({ standIn, service: own }, { likely: ["de"] })).remote.received[0]!)).toBeUndefined();
  });
});

const WORDS = ["Nguyễn", "Tako"];

describe("the settings of a call", () => {
  it.each<[VoiceServiceId, Record<"asBefore" | "patient" | "eager", Record<string, unknown>>, string, string]>([
    ["deepgram", { asBefore: { model: "claude-haiku-5-5" }, patient: { pause: [0.9, 8_000], words: WORDS }, eager: { pause: [0.65, 3_000] } }, "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3.5-lightning-30b-a3b"],
    ["gemini", { asBefore: { model: "models/gemini-live-1" }, patient: { pause: ["END_SENSITIVITY_LOW", 1_200], words: WORDS }, eager: { pause: ["END_SENSITIVITY_HIGH", 500] } }, "gemini-4-live", "models/gemini-4-live"],
    ["elevenlabs", { asBefore: { model: "glm-52", voiceModel: "eleven_v4_turbo", pause: "normal", words: [] }, patient: { voiceModel: "eleven_v4_turbo", pause: "patient", words: WORDS }, eager: { pause: "eager" } }, "claude-sonnet-5-5", "claude-sonnet-5-5"],
    ["openai", { asBefore: { model: "gpt-live-1.2" }, patient: { pause: "low" }, eager: { pause: "high" } }, "gpt-live-1.1", "gpt-live-1.1"],
    ["xai", { asBefore: { model: "grok-voice-latest" }, patient: { words: WORDS }, eager: {} }, "grok-voice-3.0", "grok-voice-3.0"],
  ])("reach %s as its own, and change nothing while none is chosen", async (id, { asBefore, patient, eager }, model, modelSent) => {
    const { standIn, service } = await kits[id](), sent = async (more: Partial<OpenCall>) => SETTINGS_SENT[id]((await call({ standIn, service }, more)).remote, standIn);
    expect(await sent({})).toEqual({ pause: undefined, words: undefined, ...asBefore });
    expect(await sent({ pause: "patient", words: WORDS, picks: { answering: model } })).toEqual({ pause: undefined, words: undefined, ...patient, model: modelSent });
    expect(await sent({ pause: "eager" })).toMatchObject({ ...eager, model: asBefore.model });
    expect(service.acts({})).toEqual({ pause: patient.pause !== undefined, words: patient.words !== undefined });
  });

  it.each(VOICE_SERVICE_IDS)("start %s with the recommended model once the picked one is no longer in its list", async (id) => {
    const { standIn, service } = await kits[id](), answering = service.models.answering!;
    await answering.read(STAND_IN_KEYS.good, AbortSignal.timeout(5_000));
    const { remote } = await call({ standIn, service }, { picks: { answering: "a-model-of-last-year" } });
    expect(String(SETTINGS_SENT[id](remote, standIn).model)).toContain(answering.recommended.id);
  });

  it.each([["deepgram", "gpt-6-luna"], ["gemini", "gemini-4-live"], ["elevenlabs", "claude-sonnet-5-5"]] as const)("start %s with the picked model while its list of models never comes", async (id, model) => {
    const { standIn, service } = await kits[id]();
    standIn.neverAnswersPath = /\/(models|list)$/;
    const { remote } = await call({ standIn, service }, { picks: { answering: model } });
    expect(String(SETTINGS_SENT[id](remote, standIn).model)).toContain(model);
  });

  it("go by the list that was read beside the call before", async () => {
    const { standIn, service } = await kits.deepgram(), start = () => call({ standIn, service }, { picks: { answering: "a-model-of-last-year" } });
    await expect(start()).rejects.toMatchObject({ model: { id: "a-model-of-last-year" } });
    await vi.waitFor(async () => expect(SETTINGS_SENT.deepgram((await start()).remote, standIn).model).toBe("claude-haiku-5-5"), 5_000);
  });

  it("never start a model that failed Tako's own calls, also before any list was read", async () => {
    const { standIn, service } = await kits.deepgram();
    const { remote } = await call({ standIn, service }, { picks: { answering: "gpt-5.4" } });
    expect(SETTINGS_SENT.deepgram(remote, standIn).model).toBe("claude-haiku-5-5");
  });

  it.each([
    ["deepgram", "gpt-6-luna", "GPT-6 Luna"], ["gemini", "gemini-4-live", "Gemini 4 Live"], ["elevenlabs", "claude-sonnet-5-5", "Claude Sonnet 5.5"],
    ["openai", "gpt-live-1.1", "GPT-Live 1.1"], ["xai", "grok-voice-3.0", "Grok Voice 3.0"],
  ] as const)("name the model when %s lists it and still refuses it", async (id, model, name) => {
    const { standIn, service } = await kits[id]();
    standIn.listedButRefused.add(model);
    await service.models.answering!.read(STAND_IN_KEYS.good, AbortSignal.timeout(5_000));
    await expect(service.open(asked(service, { picks: { answering: model } }), () => {}, AbortSignal.timeout(20_000))).rejects.toMatchObject({ why: "service", model: { service: id, use: "answering", id: model, name } });
  });

  it("let every model Deepgram offers hand work to the bot, also one that reasons unless told not to", async () => {
    const { standIn, service } = await kits.deepgram(), offered = await service.models.answering!.read(STAND_IN_KEYS.good, AbortSignal.timeout(5_000));
    expect(offered.map(({ id }) => id)).toContain("gpt-6-luna");
    for (const { id } of offered) {
      const { remote, of, sees } = await call({ standIn, service }, { picks: { answering: id } });
      remote.person("compare the three laptops", { delegate: "Compare three laptops" });
      await sees(() => [id, ...of("job"), ...of("closed")]).toEqual([id, { type: "job", jobId: "fc_1", writtenTask: "Compare three laptops" }]);
    }
  });

  it("name the voice model when ElevenLabs closes the call for it, just after it began", async () => {
    const { standIn, service } = await elevenLabsWithItsAgent();
    standIn.listedButRefused.add("eleven_v3_conversational");
    const { of, sees } = await call({ standIn, service }, { picks: { voice: "eleven_v3_conversational" } });
    await sees(() => of("closed")).toEqual([expect.objectContaining({ why: "service", refusedModel: { service: "elevenlabs", use: "voice", id: "eleven_v3_conversational", name: "Eleven v3 Conversational" } })]);
  });

  it("keep all else about Tako's ElevenLabs agent, and never touch an agent of the person's own", async () => {
    const { standIn, service } = await elevenLabsWithItsAgent(), made = structuredClone([...standIn.account.agents.values()][0]!);
    await call({ standIn, service }, { picks: { voice: "eleven_v3_conversational" } });
    made.conversation_config.tts.model_id = "eleven_v3_conversational";
    expect([...standIn.account.agents.values()]).toEqual([made]);

    const own = addOwnAgent(standIn.account, "Reception"), before = structuredClone(standIn.account), theirs = serviceAt("elevenlabs", standIn, { whose: "own", id: own, setsSpeed: true, madeTools: [] });
    await call({ standIn, service: theirs }, { picks: { answering: "gpt-5.5" }, pause: "eager", words: WORDS });
    expect(standIn.account).toEqual(before);
    expect(theirs.acts({})).toEqual({ pause: false, words: false });
  });

  it("ask a Gemini model that is not known to take words for none", async () => {
    const { standIn, service } = await kits.gemini(), picks = { answering: "gemini-9-live-new" };
    const { remote } = await call({ standIn, service }, { picks, words: WORDS });
    const [{ setup }] = remote.received as [Message];
    expect([setup.model, setup.inputAudioTranscription]).toEqual(["models/gemini-9-live-new", {}]);
    expect(service.acts(picks)).toEqual({ pause: true, words: false });
  });

  it("send Grok no more words than it takes", async () => {
    const { standIn, service } = await kits.xai(), words = Array.from({ length: 120 }, (_, at) => `word ${at}`);
    const { remote } = await call({ standIn, service }, { words });
    expect(SETTINGS_SENT.xai(remote, standIn).words).toEqual(words.slice(0, 100));
  });
});

describe("what one service does on its own", () => {
  it.each([
    ["Grok", "xai", (remote: { received: Message[] }) => remote.received[0]!.session.voice, "eve"],
    ["ElevenLabs", "elevenlabs", (remote: { received: Message[] }) => remote.received[0]!.conversation_config_override.tts?.voice_id, undefined],
  ] as const)("%s speaks with its usual voice when the picked one is gone, and with a picked one it has", async (_name, id, voiceSent, usual) => {
    const kitted = await kits[id](), [has] = await kitted.service.voices(STAND_IN_KEYS.good, AbortSignal.timeout(20_000));
    expect(voiceSent((await call(kitted, { voice: "deleted1" })).remote)).toBe(usual);
    expect(voiceSent((await call(kitted, { voice: has!.id })).remote)).toBe(has!.id);
  });

  it("Deepgram gets a typed message again that it refused in the middle of its own sentence", async () => {
    const standIn = await using(startDeepgramStandIn());
    const { line, remote, of, sees } = await call({ standIn, service: serviceAt("deepgram", standIn) });
    remote.refusesLate = true;
    remote.say("Once there was a sea. It was deep.", 6);
    await sees(() => of("voice-words").length).toBeGreaterThan(0);
    line.typedInChat(typed("and a ship"));
    await remote.asksToSay("and a ship");
  });

  it.each(["deepgram", "gemini", "xai", "elevenlabs", "separate parts"] as const)("%s does not ask a question that was settled while it waited for a quiet moment", async (way) => {
    const { line, remote, of, sees } = await call(await kits[way]());
    remote.say("Once there was a sea.", 1);
    await sees(() => of("sound").length).toBeGreaterThan(0);
    let isOpen = true;
    line.say({ kind: "approval", full: "May I run it?", gist: "May I run it?", when: "at-a-pause", isStillOpen: () => isOpen });
    line.say({ kind: "question", full: "Which account?", gist: "Which account?", when: "at-a-pause", isStillOpen: () => true });
    isOpen = false;
    await remote.asksToSay("Which account?");
    expect(remote.askedToSay.join(" ")).not.toContain("May I run it?");
  }, 20_000);

  it("Deepgram tells a result once that lands while it still owes the person an answer", async () => {
    const standIn = await using(startDeepgramStandIn());
    const { line, remote, of, sees } = await call({ standIn, service: serviceAt("deepgram", standIn) });
    remote.repeatsWhatItToldWhenAskedAgain = false;
    remote.person("which one is it");
    await sees(() => of("person-words").length).toBe(1);
    line.note(landedOf("The Falcon is the lightest."), "result");
    line.say({ resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "The Falcon is the lightest.", when: "at-a-pause" });
    await pause(800);
    remote.say("The Falcon is the lightest.");
    await sees(() => of("voice-stopped").length).toBeGreaterThanOrEqual(1);
    await pause(3_000);
    expect(remote.saidAloud.join(" ").split("The Falcon is the lightest.")).toHaveLength(2);
    expect(remote.askedToSay).toEqual([NEWS]);
  }, 15_000);

  it.each([
    ["once", 1, "both waited already"], ["twice", 2, "both waited already"], ["once", 1, "the second lands as they speak"],
  ] as const)("Deepgram says two results once each when the person speaks %s before the first sound (%#)", async (_often, times, second) => {
    const { line, remote, asksAgainLikeTheCall, toldAsSaid } = await call(await kits.deepgram());
    const results = ["The Falcon is the lightest.", "The Heron is sold out."].map((full, nth) => ({ resultId: `r${nth + 1}`, kind: "result", full, gist: full, when: "at-a-pause" }) as const);
    const lands = (result: (typeof results)[number]) => {
      line.note(landedOf(result.full), "result");
      line.say(result);
    };
    asksAgainLikeTheCall(...results);
    remote.thinksForMs = 1_000;
    lands(results[0]!);
    if (second === "both waited already") lands(results[1]!);
    for (let nth = 1; nth <= times; nth += 1) {
      await remote.until(() => remote.askedToSay.length === nth);
      await pause(300);
      remote.startTalking();
      await pause(300);
      if (second !== "both waited already") lands(results[1]!);
      remote.finishTalking("hm");
    }
    await pause(12_000);
    expect(results.map(({ full }) => timesIn(remote.saidAloud, full))).toEqual([1, 1]);
    expect(toldAsSaid().map(([resultId]) => resultId).toSorted()).toEqual(["r1", "r2"]);
  }, 30_000);

  it("Deepgram knows twenty results of one long call", async () => {
    const standIn = await using(startDeepgramStandIn());
    const { line, remote } = await call({ standIn, service: serviceAt("deepgram", standIn) });
    for (let nth = 0; nth < 400; nth += 1) line.note("The user heard only the first few words of what you were saying to them just then.");
    for (let nth = 1; nth <= 20; nth += 1) line.note(landedOf(`Result ${nth}: the lightest of the three laptops is the Falcon, at 980 grams, and it costs 1,400 in silver. The table is in the chat.`), "result");
    await remote.learns("Result 20:");
    expect(remote.toldQuietly.filter((text) => text.includes("Result ")).length).toBe(20);
  });

  it("Gemini's end of a turn that was cut is not taken for the person's", async () => {
    const standIn = await using(startGeminiStandIn());
    const { remote, events, of, sees } = await call({ standIn, service: serviceAt("gemini", standIn) });
    remote.say("Once upon a time there was a sea.", 20);
    await sees(() => of("sound").length).toBeGreaterThan(0);
    remote.person("stop");
    await sees(() => of("person-stopped").length).toBe(1);
    expect(events.filter(({ type }) => type !== "sound" && type !== "voice-words").map(({ type }) => type)).toEqual(["open", "person-started", "cut-off", "person-words", "person-stopped"]);
  });

  it("Gemini's voice cut by a note of the app is not taken for the person talking, and the result is told", async () => {
    const standIn = await using(startGeminiStandIn());
    const { line, remote, of, sees } = await call({ standIn, service: serviceAt("gemini", standIn) });
    remote.say("Once there was a sea.", 1);
    remote.say("It was deep.", 4);
    await sees(() => of("voice-words").length).toBeGreaterThan(0);
    line.note("The bot is reading the reviews now.");
    line.say({ resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" });
    await expect.poll(() => remote.saidAloud.at(-1), { timeout: 8_000 }).toBe(`${NEWS_TOLD} The Falcon is the lightest.`);
    expect(of("person-started")).toEqual([]);
  }, 20_000);

  it("ElevenLabs answers the person before it is asked to tell a result, also when they spoke into the end of the voice's sound", async () => {
    const { line, remote, sees, talk } = await call(await elevenLabsWithItsAgent());
    remote.say("Once there was a sea.", 3);
    await sees(() => remote.talking).toBe(false);
    remote.startTalking();
    line.say({ kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" });
    await remote.learns("The Falcon is the lightest.");
    remote.finishTalking("and what does it cost");
    await pause(2_800);
    remote.say("It costs nine hundred.");
    await sees(talk).toContain(`voice: ${NEWS_TOLD} The Falcon is the lightest.`);
    expect(talk().slice(-2)).toEqual(["voice: It costs nine hundred.", `voice: ${NEWS_TOLD} The Falcon is the lightest.`]);
  }, 20_000);

  it.each([["says it once when it skips two turns and the person goes on to something new", 2, { asked: 3, said: 1 }], ["is asked five times and no more when it skips every turn", 7, { asked: 5, said: 0 }]] as const)("ElevenLabs, which does not report a skipped turn, %s", async (_what, skips, expected) => {
    const { line, remote, asksAgainLikeTheCall } = await call(await elevenLabsWithItsAgent());
    const result = { resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" } as const;
    asksAgainLikeTheCall(result);
    remote.isQuietWhenNextAskedToSpeak();
    line.say(result);
    await remote.until(() => remote.askedToSay.length === 1);
    for (let nth = 1; nth <= 7; nth += 1) {
      if (nth < skips) remote.isQuietWhenNextAskedToSpeak();
      remote.person("how is the weather", { say: "It is sunny." });
      await pause(4_000);
    }
    expect({ asked: remote.askedToSay.length, said: timesIn(remote.saidAloud, result.full) }).toEqual(expected);
  }, 45_000);

  it("OpenAI's page may only hang up over its own channel, and gets no key", async () => {
    const standIn = await using(startOpenAiStandIn());
    const { line, remote } = await call({ standIn, service: serviceAt("openai", standIn) }, { voice: "cedar" });
    expect(remote.session.body).toMatchObject({ session: { audio: { output: { voice: "cedar" } }, delegation: { type: "client" }, client: { data_channel: { allowed_client_events: ["session.close"] } } } });
    expect(line.answer).not.toContain(STAND_IN_KEYS.good);
  });

  it.each([["as it is said", 0], ["before the voice's own words come", 900]])("OpenAI marks what was heard while the voice spoke, %s, and not what follows", async (_when, aheadMs) => {
    const standIn = await using(startOpenAiStandIn());
    const { remote, of, sees } = await call({ standIn, service: serviceAt("openai", standIn) });
    const marked = () => of("person-words").filter(({ final }) => !final).at(-1);
    remote.person("may it run");
    await sees(marked).toMatchObject({ text: "may it run", overVoice: false });
    remote.say("Yes, it may run now. That is all fine with me.");
    await sees(() => of("voice-words").at(-1)?.text).toContain("may");
    remote.echo("yes", aheadMs);
    await sees(marked).toMatchObject({ text: "yes", overVoice: true });
    await sees(() => remote.talking).toBe(false);
    remote.person("yes");
    await sees(marked).toMatchObject({ text: "yes", overVoice: false });
  });

  it.each([["speed"], ["language"]] as const)("ElevenLabs asks an own agent for nothing its owner keeps closed: %s", async (closed) => {
    const standIn = await using(startElevenLabsStandIn());
    const id = addOwnAgent(standIn.account, "Reception", closed);
    standIn.account.agents.get(id)!.conversation_config.agent.language = "de";
    const service = serviceAt("elevenlabs", standIn, { whose: "own", id, setsSpeed: closed !== "speed", madeTools: [] });
    const { remote, sees, talk } = await call({ standIn, service }, { voice: "rachel", speed: 1.1, language: "de" });
    const { agent, tts } = remote.opening!.conversation_config_override;
    expect([agent.language, tts]).toEqual(closed === "speed" ? ["de", { voice_id: "rachel" }] : [undefined, { voice_id: "rachel", speed: 1.1 }]);
    remote.person("hello", { say: "Hello there." });
    await sees(talk).toEqual(["person: hello", "voice: Hello there."]);
  });

  it.each([
    ["no credits are left", "allowance", { credits: { character_count: 64_469, character_limit: 64_469 } }],
    ["credits remain", "service", { agentsAvailable: false }],
    ["the key may not read the credits", "service", { agentsAvailable: false, credits: "key-may-not-read-them" }],
  ] as const)("when ElevenLabs does not connect the agent and %s, the call is refused with %s", async (_when, why, account) => {
    const { standIn, service } = await elevenLabsWithItsAgent();
    Object.assign(standIn.account, account);
    await expect(service.open(asked(service), () => {}, AbortSignal.timeout(20_000))).rejects.toMatchObject({ name: "CallRefused", why });
  });

  it("ElevenLabs gives each voice the sample it publishes, and a voice without one none", async () => {
    const { service } = await elevenLabsWithItsAgent();
    expect(await service.voices(STAND_IN_KEYS.good, AbortSignal.timeout(5_000))).toEqual([
      { id: "rachel", name: "Rachel", sampleUrl: "https://storage.googleapis.com/eleven-public-prod/rachel.mp3" },
      { id: "adam", name: "Adam" },
    ]);
  });

  it("ElevenLabs starts no call through an own agent that lost the tool for jobs", async () => {
    const standIn = await using(startElevenLabsStandIn());
    const service = serviceAt("elevenlabs", standIn, { whose: "own", id: addOwnAgent(standIn.account, "Reception", "job-tool"), setsSpeed: true, madeTools: [] });
    await expect(service.open(asked(service), () => {}, AbortSignal.timeout(20_000))).rejects.toMatchObject({ why: "service" });
    expect(standIn.calls).toEqual([]);
  });
});
