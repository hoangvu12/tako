import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { sealsValues, type SealKey } from "../base/seals.ts";
import { takoForThisFile } from "../base/tako.ts";

interface ConnectedAi { instanceId: string; displayName: string; snapshot: { authenticated?: boolean } }
const tako = takoForThisFile({ permissionMode: "full" });
const connectedAis = async () => (await tako.person.asks<{ instances: ConnectedAi[] }>("GET", "/api/instances")).instances;

mappedTest("T-J1", ["J1.1-key"], async (step) => {
  const { person, webAi } = tako, provider = "custom-openai";
  const names = async () => (await connectedAis()).map(({ displayName }) => displayName);
  const toConnectWith = async (key: string) => {
    const { sealKey } = await person.asks<{ sealKey: SealKey }>("GET", "/api/seal-key");
    return { provider, displayName: "Her own AI", sealed: await sealsValues(sealKey, "model-provider", [provider], { key }), fields: { baseUrl: webAi.address } };
  };

  await step("A wrong key is refused, the person hears that it is the key, and nothing is half connected", async () => {
    webAi.doesNotKnowTheKey("a-wrong-key");
    expect(await person.isRefused("POST", "/api/model-providers/connect", await toConnectWith("a-wrong-key"))).toContain("did not accept this key");
    expect(await names()).not.toContain("Her own AI");
  });
  await step("With the right key a bot answers", async () => {
    const { instanceId } = await person.asks<{ instanceId: string }>("POST", "/api/model-providers/connect", await toConnectWith("the-right-key"));
    const mia = await person.makesBot("Mia", { "Good morning": async () => "Good morning, Ada." }, { id: instanceId });
    await person.writes(mia, "Good morning");
    await person.sees(mia, "Good morning, Ada.");
    expect(webAi.keysUsed.at(-1)).toBe("the-right-key");
  });
});

mappedTest("T-J1", ["J1.1-sign-in"], async (step) => {
  const { person, claudeAccounts } = tako, work = await tako.hasAClaudeAccountNotSignedInYet("work");
  const does = async <Answer>(what: "start" | "cancel" | "complete", words: object = {}) => await person.asks<Answer>("POST", `/api/instances/${work.id}/auth/${what}`, words);
  const starts = async () => (await does<{ auth: { flowId: string } }>("start")).auth;
  const isSignedIn = async () => (await connectedAis()).find(({ instanceId }) => instanceId === work.id)!.snapshot.authenticated;

  await step("A sign-in that is cancelled, and one with a wrong code, leave the account signed out", async () => {
    await does("cancel", await starts());
    expect(await isSignedIn()).toBe(false);
    const { flowId } = await starts();
    expect(await person.isRefused("POST", `/api/instances/${work.id}/auth/complete`, { flowId, code: "a-wrong-code" })).toContain("did not accept that code");
    expect(await isSignedIn()).toBe(false);
  });
  await step("With the right code it is signed in, and a bot answers with that account", async () => {
    await does("complete", { ...await starts(), code: claudeAccounts.codeFor("work") });
    expect(await isSignedIn()).toBe(true);
    const ben = await person.makesBot("Ben", { "Good morning": async ({ signedInAs }) => `Good morning from ${signedInAs}.` }, work);
    await person.writes(ben, "Good morning");
    await person.sees(ben, "Good morning from work.");
  });
});
