import { afterEach, describe, expect, it } from "vite-plus/test";
import { chatAppRig, until } from "../testing/chat-app-rig.ts";
import { startFakeDiscord } from "../testing/fake-discord.ts";

const TOKEN = `${"M".repeat(26)}.Gabcde.${"z".repeat(38)}`;
const OWNER = { id: "111111111111111111", username: "sid" };
const STRANGER = { id: "222222222222222222", username: "mallory" };
const cleanups: Array<() => unknown> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });

async function fixture() {
  const fake = await startFakeDiscord({ token: TOKEN });
  cleanups.push(() => fake.close());
  const rig = chatAppRig({ env: { DUSK_DISCORD_API_URL: fake.origin } });
  cleanups.push(() => rig.close());
  const said = (words: string | RegExp) => until(() => fake.posted().find((call) => typeof words === "string" ? call.body.content === words : words.test(String(call.body.content))));
  return Object.assign(rig, { fake, said });
}

async function claimed() {
  const f = await fixture();
  const status = await f.host.connect(f.bot.id, "discord", TOKEN);
  await until(() => f.status("discord").state === "online");
  f.fake.message({ author: STRANGER, channelId: "300", content: "hi" });
  await f.said(/only its owner can write/);
  f.fake.message({ author: OWNER, channelId: "301", content: status.pairCode! });
  await f.said(/^Connected\./);
  return Object.assign(f, { connection: status });
}

describe("Discord chat channel", () => {
  it("connects over the gateway without the privileged content intent, pairs by DM code and answers in the main chat with files", async () => {
    const f = await claimed();
    expect(f.connection.pairCode).toMatch(/^[A-Z2-9]{8}$/);
    expect(f.connection.openUrl).toContain("client_id=900000000000000001");
    expect(f.fake.identifies[0]).toMatchObject({ intents: 1 | (1 << 9) | (1 << 10) | (1 << 12) | (1 << 13) });

    f.fake.message({ author: OWNER, channelId: "301", content: "look at this", attachments: [{ filename: "shot.png", content_type: "image/png", size: 3 }] });
    const line = await until(() => f.accepted[0]);
    expect(line).toMatchObject({ threadId: f.main, via: "discord", trigger: { kind: "owner" } });
    expect(line.text).toContain('<attached-image path="/attachments/shot.png"');
    f.reply("Here is the report.", { attachments: [{ kind: "file", path: "/attachments/report.pdf", mime: "application/pdf", name: "report.pdf" }] } as never);
    expect((await f.said("Here is the report.")).path).toBe("/channels/301/messages");
    expect((await until(() => f.fake.posted().find((call) => call.file))).file).toEqual({ name: "report.pdf", bytes: 6 });
    expect(f.accepted).toHaveLength(1);
  });

  it("starts the shared chat over on a second /new", async () => {
    const f = await claimed();
    f.fake.message({ author: OWNER, channelId: "301", content: "/new" });
    await f.said(/^Reset\? This is the same chat as in the Takodachi app/);
    expect(f.cleared).toEqual([]);
    f.fake.message({ author: OWNER, channelId: "301", content: "/new" });
    await f.said("Done: this conversation starts over.");
    expect(f.cleared).toEqual([f.main]);
    expect(f.accepted).toEqual([]);
  });

  it("answers in a server channel only once it is let in and mentioned, replying to that message", async () => {
    const f = await claimed();
    const mention = (author: typeof OWNER, content: string) => f.fake.message({ author, channelId: "400", guildId: "500", content: `<@900000000000000001> ${content}`, mentionsBot: true });
    mention(STRANGER, "do it");
    await f.said(/once its owner lets this group in/);
    expect(f.status("discord")).toMatchObject({ groups: [], waiting: [{ id: "400", name: "#general" }] });
    expect(f.accepted).toEqual([]);
    f.host.allow(f.bot.id, "discord", "400");
    f.fake.message({ author: STRANGER, channelId: "400", guildId: "500", content: "no mention here" });
    const asked = mention(STRANGER, "plan the week");
    const line = await until(() => f.accepted[0]);
    expect(line).toMatchObject({ text: "plan the week", via: "discord", sender: { name: "mallory" }, relayed: true });
    expect(f.store.taskByThread(f.bot.id, line.threadId)).toMatchObject({ title: "#general", chatGroup: { app: "discord", chatId: "400" } });
    f.reply("Planned.", {}, line.threadId);
    const answer = await f.said("Planned.");
    expect(answer.path).toBe("/channels/400/messages");
    expect(answer.body.message_reference).toEqual({ message_id: asked.id, fail_if_not_exists: false });
    expect(answer.body.allowed_mentions).toEqual({ parse: [] });
    mention(OWNER, "/listen");
    await f.said(/only see messages that mention me/);
  });

  it("refuses a token Discord does not accept", async () => {
    const f = await fixture();
    await expect(f.host.connect(f.bot.id, "discord", `${"A".repeat(26)}.Gabcde.${"z".repeat(38)}`)).rejects.toThrow(/didn't accept/);
    expect(f.status("discord").state).toBe("not_connected");
  });

  it("puts an approval in the owner's DM as buttons, defers each press and lets only the owner answer", async () => {
    const f = await claimed();
    f.fake.message({ author: OWNER, channelId: "301", content: "deploy it" });
    await until(() => f.accepted[0]);
    f.card({ requestId: "req-1", title: "Run a command", subtitle: "deploy.sh", tool: "Bash" });
    const offer = await until(() => f.fake.posted().find((call) => call.body.components));
    const buttons = (offer.body.components as Array<{ components: Array<{ label: string; custom_id: string }> }>).flatMap((row) => row.components);
    expect(buttons.map((button) => button.label)).toEqual(["Allow", "Deny"]);

    f.fake.press({ user: STRANGER, channelId: "301", messageId: "1", customId: buttons[0]!.custom_id });
    await until(() => f.fake.calls.find((call) => call.path.startsWith("/webhooks/") && /Only the bot's owner/.test(String(call.body.content))));
    expect(f.answers).toEqual([]);

    f.fake.press({ user: OWNER, channelId: "301", messageId: "1", customId: buttons[1]!.custom_id });
    const edit = await until(() => f.fake.calls.find((call) => call.method === "PATCH" && /You chose: Deny/.test(String(call.body.content))));
    expect(edit.body.components).toEqual([]);
    expect(f.answers).toEqual([expect.objectContaining({ requestId: "req-1", behavior: "deny" })]);
    expect(f.fake.calls.filter((call) => call.path.endsWith("/callback")).map((call) => call.body)).toEqual([{ type: 6 }, { type: 6 }]);
  });
});
