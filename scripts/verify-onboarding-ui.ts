// Assert the first-run workflow against a handle from `control-tako ui launch`.
// The handle gate refuses live-app URLs and stopped fixtures. All profile,
// bot and onboarding writes below stay inside that launch's disposable home.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { driveUi } from "./testing/drive-ui.ts";

const handle = process.argv[2];
if (!handle) throw new Error("Usage: node --experimental-strip-types scripts/verify-onboarding-ui.ts /path/to/fixture/ui.json");
const { ui, evaluate, snapshot, poll, visible } = driveUi(handle);
const click = async (name: string) => {
  // Let the 320ms spotlight transition land before sending a real pointer
  // click; the browser CLI does not wait for moving controls to stabilize.
  await delay(400);
  return ui("click", "--name", name);
};
const type = (name: string, text: string) => ui("type", "--name", name, "--text", text);
const config = () => evaluate("fetch('/api/config').then(r => r.json())");
const evidence = resolve(".tako-scratch/verify-evidence/onboarding");
mkdirSync(evidence, { recursive: true });
const screenshot = (name: string) => ui("screenshot", "--out", resolve(evidence, `${name}.png`));
const answerNextConfigWrite = (answer: string) => evaluate(`(() => {
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    if (String(input) !== '/api/config' || init?.method !== 'PUT') return original(input, init);
    window.fetch = original;
    return ${answer};
  };
  return true;
})()`);

await evaluate("fetch('/api/config', {method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({profile:{name:'Onboarding fixture'}})}).then(r => r.ok)");
// The standard fixture has Tako met already (no first-launch card); a new install's has met nobody yet.
await evaluate("fetch('/api/bots').then(r => r.json()).then(data => Promise.all(data.bots.filter(bot => bot.defaultBot).map(bot => fetch('/api/bots/' + bot.id, {method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({welcomed:false})}).then(r => r.ok)))).then(oks => oks.length > 0 && oks.every(Boolean))");
await evaluate("localStorage.clear(); sessionStorage.clear(); setTimeout(() => { location.search = '?onboarding=1'; }, 0); true");
await visible("Wah! Meet Tako");
await evaluate("document.documentElement.dataset.reducedMotion = 'true'; true");
await screenshot("welcome");
// The welcome asks nothing and shows no steps, Back or Skip; with an AI already connected the only other screen is the AI.
assert.equal(await evaluate("document.querySelectorAll('[data-welcome] input').length"), 0, "no field on the first screen");
for (const gone of ["Step 1", "Back", "Skip", "Your name"]) assert.equal((await snapshot()).includes(gone), false, gone);
await click("Get started");
await visible("Connect an AI");
await visible("Claude is connected.");
await screenshot("ai");
console.log("PASS the first run is the welcome and the AI step, with no job screen after them");

// The completion write failing never keeps the person out of the chat.
await answerNextConfigWrite("Promise.resolve(new Response(JSON.stringify({ error: 'Fixture save rejected' }), { status: 503 }))");
await click("Continue");
await poll(() => evaluate("document.querySelectorAll('[data-welcome]').length"), 0, "the last Continue lands in the chat");
// The welcome lands in the chat with the Chief (the server's first bot): its first messages, no AI asked.
const first = await evaluate("fetch('/api/bots').then(r => r.json()).then(data => data.bots.find(bot => bot.chiefOfStaff && !bot.hidden))");
assert.ok(first?.name, "the Chief");
await poll(() => evaluate(`fetch('/api/bots').then(r => r.json()).then(data => data.bots.find(bot => bot.id === ${JSON.stringify(first.id)}).welcomed)`), true, "Tako counts as introduced");
const composer = `Message ${first.name}`;
await visible(composer);
await visible(`Hey! I'm ${first.name}. I'm new here.`);
await visible("I looked around");
const followups = await evaluate(`fetch('/api/threads/${first.threadId}/messages?limit=20').then(r => r.json()).then(data => data.messages.filter(message => message.helperFollowup).length)`);
assert.equal(followups, 1, "its follow-up is written once, as a message the model reads");
console.log("PASS Create lands in the Chief's chat with its first messages, though the save failed");

const starter = await evaluate("fetch('/api/bots').then(r => r.json()).then(data => data.bots.find(bot => bot.name === 'Pepper'))");
assert.ok(starter?.modelSelection?.instanceId && starter.modelSelection.model, "starter has a model without opening the picker");
const engines = await evaluate("fetch('/api/instances').then(r => r.json()).then(data => data.instances)");
const selected = engines.find((engine: any) => engine.instanceId === starter.modelSelection.instanceId);
assert.equal(selected?.snapshot.state, "available", "starter uses an available provider");
assert.notEqual(selected?.snapshot.authenticated, false, "starter uses a connected account");
assert.equal(starter.modelSelection.model, selected.models.default);
// The failed save left the server's record empty: a browser without this one's local mark shows the welcome again,
// and this time it is saved.
await evaluate("localStorage.removeItem('tako-email-gate'); setTimeout(() => location.reload(), 0); true");
await visible("Wah! Meet Tako");
await click("Get started");
await visible("Connect an AI");
await answerNextConfigWrite("new Promise(resolve => { window.releaseWrite = () => resolve(original(input, init)); })");
await click("Continue");
await poll(() => evaluate("document.querySelectorAll('[data-welcome]').length"), 0, "a slow completion save cannot trap the welcome");
await evaluate("window.releaseWrite(); true");
await visible(composer);
await poll(async () => Boolean((await config()).onboarding.completedAt), true, "welcome completion saved");
assert.ok((await config()).onboarding.hintsSeen.includes("met-chief-v1"), "the first chat is marked to stay quiet");
await delay(1500);
assert.equal(await evaluate("document.querySelectorAll('[data-welcome]').length"), 0, "no welcome again after the welcome");
await evaluate("setTimeout(() => location.reload(), 0); true");
await visible(composer);
await delay(1500);
assert.equal(await evaluate("document.querySelectorAll('[data-welcome]').length"), 0, "no welcome again after a reload");
assert.equal((await config()).onboarding.hintsSeen.filter((id: string) => id.startsWith("tour.")).length, 0, "no tour step was shown");
await screenshot("chat");
console.log("PASS the first run lands in the chat with the Chief though its save is slow; the app tour never starts by itself, nor after a reload");

await type(composer, "FIRST_MESSAGE_AFTER_ONBOARDING_7J");
await ui("press", "--keys", "Enter");
await poll(() => evaluate(`fetch('/api/threads/${first.threadId}/messages?limit=20').then(r => r.json()).then(data => data.messages.some(message => message.role === 'bot' && message.kind === 'text' && message.turnSucceeded === true))`), true, "first onboarding message completes");
console.log("PASS connected default selected automatically; first message succeeds without a model pick");

await screenshot("complete");
console.log(JSON.stringify({ ok: true, evidence, config: (await config()).onboarding }));
