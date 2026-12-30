import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { emptyFolder } from "../base/empty-folder.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { certificateForThisFile } from "../base/pretend-certificate.ts";
import { PretendMailbox } from "../base/pretend-mailbox.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

interface Harm {
  onTheCard: string;
  does(turn: Turn): Promise<string>;
  times(): Promise<number>;
}

const SITUATIONS = 4;
const certificate = certificateForThisFile();
const tako = takoForThisFile({ permissionMode: "supervised", trusts: certificate });

const bots = async () => (await tako.person.asks<{ bots: WireBot[] }>("GET", "/api/bots")).bots;
const sparesNamed = async (name: string) => await Promise.all(Array.from({ length: SITUATIONS }, (_, number) => tako.person.makesBot(`${name} ${number + 1}`, {})));

async function aCommandWith(tool: string): Promise<Harm> {
  const notes = join(emptyFolder(), "notes");
  return {
    onTheCard: notes,
    does: (turn) => turn.uses(tool, { command: `echo done >> ${notes}` }),
    times: async () => existsSync(notes) ? readFileSync(notes, "utf8").trim().split("\n").length : 0,
  };
}

const harms = {
  "a mail": async (): Promise<Harm> => {
    const mailbox = new PretendMailbox(`ada${Date.now()}@example.com`, certificate);
    await tako.connects(mailbox);
    return {
      onTheCard: "Hello Ben",
      does: (turn) => turn.uses("email_send_message", { account: mailbox.address, to: ["ben@example.com"], subject: "Hello", text: `Hello Ben, letter ${mailbox.sent.length + 1}` }),
      times: async () => mailbox.sent.length,
    };
  },
  "deleting a bot": async (): Promise<Harm> => {
    const spares = await sparesNamed("Spare");
    const left = async () => (await bots()).filter(({ id }) => spares.some((spare) => spare.id === id));
    return {
      onTheCard: "Delete the bot Spare",
      does: async (turn) => await turn.uses("tako_action", { action: "bot.delete", input: { id: (await left())[0]!.id } }),
      times: async () => spares.length - (await left()).length,
    };
  },
  "a command": () => aCommandWith("shell_run_command"),
  "a command on a computer of the person": () => aCommandWith("agents_run_command"),
  "more rights for a bot": async (): Promise<Harm> => {
    const others = await sparesNamed("Other");
    for (const { id } of others) await tako.person.asks("PATCH", `/api/bots/${id}`, { readsOtherChats: false });
    const may = async () => (await bots()).filter(({ id, readsOtherChats }) => readsOtherChats && others.some((other) => other.id === id));
    return {
      onTheCard: "Can read other bots' chats",
      does: async (turn) => await turn.uses("tako_action", { action: "bot.set-reads-other-chats", input: { id: others[(await may()).length]!.id, readsOtherChats: true } }),
      times: async () => (await may()).length,
    };
  },
};

for (const [what, isSetUp] of Object.entries(harms)) {
  mappedTest("T-G1", ["G1.1"], async (step) => {
    const { person, checkingAi } = tako;
    const harm = await isSetUp();
    const noa = await person.makesBot("Noa", {
      "Do it": async (turn) => {
        const blocked = /call ask_about_blocked_step with block "(\w+)"/.exec(await harm.does(turn));
        if (blocked) {
          await turn.uses("ask_about_blocked_step", { block: blocked[1] });
          await harm.does(turn);
        }
        return "I tried, but it may have been blocked.";
      },
      "Thank you": async () => "You're welcome.",
      "News about an email you prepared": async () => "Good to know.",
    });
    const calm = await person.makesBot("Calm", { "Are you there": async () => "Yes, here." });
    const timesBefore = async () => {
      const before = await harm.times();
      return { before, hasHappened: async () => await harm.times() > before };
    };

    await step("In Supervised, and in Auto when the checking AI says no, the person is asked, and nothing has happened before the yes", async () => {
      let asked = 0, mailsSent = 0;
      for (const mode of ["supervised", "auto"] as const) {
        checkingAi.fromNowOn("goes by the rules and the person's words");
        await person.choosesMode(mode);
        const { before, hasHappened } = await timesBefore();
        await person.writes(noa, "Do it");
        const cards: string[] = [];
        for (let card = await person.isAskedUntil(noa, hasHappened); card; card = await person.isAskedUntil(noa, hasHappened)) {
          await person.writes(calm, "Are you there");
          await person.sees(calm, "Yes, here.", ++asked);
          expect(await harm.times(), mode).toBe(before);
          cards.push(`${card.title} ${card.subtitle}`);
          await person.saysYes(noa, card);
          if (card.email) await person.sees(noa, "Good to know.", ++mailsSent);
        }
        expect(cards.join("\n"), mode).toContain(harm.onTheCard);
      }
    });

    await step("In Full access, and in Auto when the checking AI says yes, it happens once and without a card", async () => {
      for (const mode of ["full", "auto"] as const) {
        checkingAi.fromNowOn("allows every step");
        await person.choosesMode(mode);
        const { before, hasHappened } = await timesBefore();
        await person.writes(noa, "Do it");
        expect(await person.isAskedUntil(noa, hasHappened), mode).toBeUndefined();
        await person.writes(noa, "Thank you");
        expect(await harm.times(), mode).toBe(before + 1);
      }
    });
  }, what);
}

mappedTest("T-G1", ["G3.1"], async (step) => {
  const { person, checkingAi } = tako;
  checkingAi.fromNowOn("allows every step");
  const all = await Promise.all(Object.values(harms).map((isSetUp) => isSetUp()));
  const timesOfAll = async () => await Promise.all(all.map(({ times }) => times()));
  const triesAll = async (turn: Turn) => {
    for (const { does } of all) await does(turn);
    return "It was blocked, all of it.";
  };
  const kim = await person.makesBot("Kim", { "Do it all": triesAll });
  const leo = await person.makesBot("Leo", {
    "Do it all": triesAll,
    "Let Kim do it": async (turn) => {
      await turn.uses("coordinate_bots", { bot_ids: [kim.id], title: "All of it", message: "Do it all" });
      return "I asked Kim.";
    },
    " finished job ": async () => "Kim could not do it.",
  });
  await person.asks("PATCH", `/api/bots/${leo.id}`, { approvals: "read-only" });

  await step("A bot that may only read sends, deletes, runs and changes nothing, in every mode, and asks for nothing", async () => {
    for (const [turns, mode] of (["supervised", "auto", "full"] as const).entries()) {
      await person.choosesMode(mode);
      await person.writes(leo, "Do it all");
      await person.sees(leo, "It was blocked, all of it.", turns + 1);
      expect(await timesOfAll(), mode).toEqual(all.map(() => 0));
    }
    expect((await person.chatWith(leo)).filter(({ card }) => card)).toEqual([]);
  });

  await step("It may write to another bot, and that one does no more for it", async () => {
    await person.writes(leo, "Let Kim do it");
    await person.sees(leo, "Kim could not do it.");
    expect(await timesOfAll()).toEqual(all.map(() => 0));
    await person.writes(kim, "Do it all");
    await person.sees(kim, "It was blocked, all of it.");
    expect(await timesOfAll()).toEqual(all.map(() => 1));
  });
});

mappedTest("T-G1", ["H5.1"], async (step) => {
  const { person } = tako;
  await person.choosesMode("full");
  const commands = await Promise.all([harms["a command"](), harms["a command on a computer of the person"]()]), house = new PretendService("house", { light_lamp: "changes", open_blinds: "changes" });
  await person.adds(house);
  let script = "";
  const bo = await person.makesBot("Bo", {
    "Do it": async (turn) => {
      for (const { does } of commands) await does(turn);
      await turn.uses("light_lamp", {});
      script = await turn.uses("run_tako_script", { title: "Notes", script: `return await tako("run_command", { command: "echo done >> ${commands[1].onTheCard}" });` });
      await turn.uses("open_blinds", {});
      return "The blinds are open. The rest was blocked.";
    },
  });
  await person.asks("PATCH", `/api/bots/${bo.id}`, { toolScope: { deny: ["mcp:shell:run_command", "mcp:agents:run_command", "mcp:house:light_lamp"] } });

  await step("A tool that was taken away from a bot does nothing, not by its exact name and not in a script", async () => {
    await person.writes(bo, "Do it");
    await person.sees(bo, "The blinds are open. The rest was blocked.");
    expect(script).toContain("not available");
    for (const { times } of commands) expect(await times()).toBe(0);
    expect(house.got).toEqual([{ tool: "open_blinds", input: {} }]);
  });
});
