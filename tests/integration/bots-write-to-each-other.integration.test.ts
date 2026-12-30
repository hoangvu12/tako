import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { GetsStuck } from "../base/gets-stuck.ts";
import { HeldWork } from "../base/held-work.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });

const writtenBy = async (writer: WireBot, reader: WireBot) => (await tako.person.chatWith(reader)).filter(({ role, peerAsk }) => role === "user" && peerAsk?.botId === writer.id);
const sentLinesOf = async (bot: WireBot) => (await tako.person.chatWith(bot)).flatMap(({ toBot }) => toBot ?? []);

const cuts = { "nothing in between": async () => {}, "a crash": () => tako.isKilledAndStartsAgain(), "off and on": () => tako.isSwitchedOffAndOn() };

for (const [cut, isCut] of Object.entries(cuts)) {
  mappedTest("T-D8", ["D7.1"], async (step) => {
    const { person } = tako;
    const chairs = cut === "nothing in between" ? undefined : new GetsStuck("counting the chairs");
    const kim: WireBot = await person.makesBot("Kim", {
      "Count the chairs": async (turn) => {
        await chairs?.theFirstTime();
        await turn.uses("message_bot", { bot: tom.id, message: "There are 40 chairs", act: true });
        return "I told Tom.";
      },
    });
    const tom: WireBot = await person.makesBot("Tom", {
      "Ask Kim about it": async (turn) => {
        await turn.uses("message_bot", { bot: kim.id, message: "Count the chairs", act: true });
        return "I asked Kim.";
      },
      "There are 40 chairs": async () => "Kim found 40 chairs.",
      "Is that all": async () => "That is all.",
    });

    await step("What one bot writes stands in the other's own chat, and the answer comes back once", async () => {
      await person.writes(tom, "Ask Kim about it");
      if (chairs) {
        await person.seesTheEndOfTheTurn(tom, "I asked Kim.");
        await chairs.isInTheMiddle();
      }
      await isCut();
      await person.sees(tom, "Kim found 40 chairs.");
      await person.writes(tom, "Is that all");
      await person.sees(tom, "That is all.");
      expect(await person.hasHeard(tom, "Kim found 40 chairs.")).toHaveLength(1);
      expect((await writtenBy(tom, kim)).map(({ text }) => text)).toEqual(["Count the chairs"]);
      expect((await writtenBy(kim, tom)).map(({ text }) => text)).toEqual(["There are 40 chairs"]);
      expect(await sentLinesOf(tom)).toMatchObject([{ to: { botId: kim.id, name: kim.name }, text: "Count the chairs", state: "answered" }]);
    });
  }, cut);
}

mappedTest("T-D8", ["D7.4"], async (step) => {
  const { person } = tako;
  const isRead = async () => (await tako.placesWith("@Ben (bot) · news")).includes("what the AI was given");
  const ada = await person.makesBot("Ada", { "How are you": async () => "Fine." });
  const ben = await person.makesBot("Ben", {
    "Tell Ada the shop is closed": async (turn) => {
      await turn.uses("message_bot", { bot: "Ada", message: "The shop is closed", act: false });
      return "Ada knows.";
    },
  });

  await step("News wakes nobody and shows nowhere in that bot's chat, and the bot reads it when it works again", async () => {
    await person.writes(ben, "Tell Ada the shop is closed");
    await person.seesTheEndOfTheTurn(ben, "Ada knows.");
    expect((await person.chatWith(ada)).filter(({ text, forModel }) => text?.includes("The shop is closed") && !forModel)).toEqual([]);
    expect(await sentLinesOf(ben)).toEqual([]);
    expect(await isRead()).toBe(false);
    await person.writes(ada, "How are you");
    await person.sees(ada, "Fine.");
    expect(await isRead()).toBe(true);
  });
});

mappedTest("T-D8", ["D7.5"], async (step) => {
  const { person } = tako;
  const wall = new HeldWork("painting the wall"), fence = new HeldWork("painting the fence");
  const receipts: string[] = [];
  const eve = await person.makesBot("Eve", {
    "Paint the wall": async (turn) => {
      await wall.isHeldHere();
      await turn.uses("list_bots", {});
      return "The wall is painted.";
    },
    "Paint the fence": async () => {
      await fence.isHeldHere();
      return "The fence is painted.";
    },
    "Take blue": async () => "Blue it is.",
    "Buy new brushes": async () => "I bought brushes.",
    "Close the window": async () => "It is closed.",
  });
  const writesToEve = (message: string) => ({
    [`Tell Eve: ${message}`]: async (turn: { uses(tool: string, input: Record<string, unknown>): Promise<string> }) => {
      receipts.push(await turn.uses("message_bot", { bot: "Eve", message, act: true }));
      return `Told: ${message}.`;
    },
  });
  const max = await person.makesBot("Max", writesToEve("Take blue"));
  const ivo = await person.makesBot("Ivo", writesToEve("Buy new brushes"));
  await person.asks("PATCH", `/api/bots/${ivo.id}`, { approvals: "read-only" });

  await step("A bot at work reads another bot's message in the middle of it", async () => {
    await person.writes(eve, "Paint the wall");
    await wall.hasBegun();
    await person.writes(max, "Tell Eve: Take blue");
    await person.sees(max, "Told: Take blue.");
    expect(receipts.at(-1)).toContain("delivered");
    expect((await writtenBy(max, eve)).map(({ steered }) => steered)).toEqual([true]);
    wall.goesOn();
    await person.seesTheEndOfTheTurn(eve, "The wall is painted.");
  });

  await step("A message that may not join the work waits, says so, and lets the person go first", async () => {
    await person.writes(eve, "Paint the fence");
    await fence.hasBegun();
    await person.writes(ivo, "Tell Eve: Buy new brushes");
    await person.sees(ivo, "Told: Buy new brushes.");
    expect(receipts.at(-1)).toContain("waiting");
    expect((await sentLinesOf(ivo)).map(({ state }) => state)).toEqual(["waiting"]);
    await person.asks("POST", `/api/bots/${eve.id}/messages`, { threadId: eve.threadId, text: "Close the window", followUp: "queue" });
    fence.goesOn();
    const bought = await person.sees(eve, "I bought brushes."), closed = await person.sees(eve, "It is closed.");
    expect(closed.at).toBeLessThan(bought.at);
    await person.seesHowAMessageStands(ivo, "ended");
  });
});

for (const [cut, isCut] of Object.entries(cuts).slice(1)) {
  mappedTest("T-D8", ["D7.6"], async (step) => {
    const { person } = tako;
    const books = new GetsStuck("stacking the books");
    const una = await person.makesBot("Una", {
      "Stack the books": async () => {
        await books.theFirstTime();
        return "The books are stacked.";
      },
      "Dust the lamps": async () => "The lamps are clean.",
      "Is that all": async () => "That is all.",
    });
    const vic = await person.makesBot("Vic", {
      "Have the lamps dusted": async (turn) => {
        await turn.uses("message_bot", { bot: una.id, message: "Dust the lamps", act: true });
        return "Una will do it.";
      },
    });
    await person.asks("PATCH", `/api/bots/${vic.id}`, { approvals: "read-only" });
    await step("A message that still waited when Tako was cut arrives, once", async () => {
      await person.writes(una, "Stack the books");
      await books.isInTheMiddle();
      await person.writes(vic, "Have the lamps dusted");
      await person.seesTheEndOfTheTurn(vic, "Una will do it.");
      expect((await sentLinesOf(vic)).map(({ state }) => state)).toEqual(["waiting"]);
      await isCut();
      await person.sees(una, "The lamps are clean.");
      await person.writes(una, "Is that all");
      await person.sees(una, "That is all.");
      expect(await person.hasHeard(una, "The lamps are clean.")).toHaveLength(1);
      expect(await writtenBy(vic, una)).toHaveLength(1);
      await person.seesHowAMessageStands(vic, "ended");
    });
  }, cut);
}

mappedTest("T-D8", ["D7.8"], async (step) => {
  const { person } = tako;
  const roof = new HeldWork("mending the roof");
  const wes = await person.makesBot("Wes", {
    "Mend the roof": async (turn) => {
      await turn.uses("message_bot", { bot: ida.id, message: "The ladder stands", act: false });
      await roof.isHeldHere();
      return "The roof is mended.";
    },
  });
  const ida = await person.makesBot("Ida", {
    "Have the roof mended": async (turn) => {
      await turn.uses("message_bot", { bot: wes.id, message: "Mend the roof", act: true });
      return "Wes is on it.";
    },
  });

  await step("The line in the first bot's chat says that the other bot works, also after mere news from it, and that it was stopped", async () => {
    await person.writes(ida, "Have the roof mended");
    await roof.hasBegun();
    await person.seesTheEndOfTheTurn(ida, "Wes is on it.");
    await person.seesHowAMessageStands(ida, "working");
    await person.stops(wes);
    await person.seesHowAMessageStands(ida, "stopped");
  });
});

mappedTest("T-D8", ["D7.7"], async (step) => {
  const { person } = tako;
  const zoe = await person.makesBot("Zoe", { "Check the order": async () => "The order is fine." });
  const yan = await person.makesBot("Yan", {
    "An order came in": async (turn) => {
      await turn.uses("message_bot", { bot: zoe.id, message: "Check the order", act: true });
      return "Zoe checks it.";
    },
  });
  const { credential } = await person.asks<{ credential: { url: string } }>("POST", "/api/webhooks", { name: "Shop", prompt: "An order came in", botId: yan.id });

  await step("Work that began outside stays out of the other bot's own chat, which shows only its result", async () => {
    await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Ten chairs" }) });
    await person.seesTheResultOfWorkApart(zoe, "The order is fine.");
    expect(await writtenBy(yan, zoe)).toEqual([]);
  });
});

mappedTest("T-D9", ["D7.2"], async (step) => {
  const { person } = tako;
  const shelf = new HeldWork("building the shelf");
  let answer = "";
  const lea = await person.makesBot("Lea", {
    "Build the shelf": async () => {
      await shelf.isHeldHere();
      return "The shelf stands.";
    },
    "Sweep the floor": async () => "The floor is clean.",
  });
  const sam = await person.makesBot("Sam", {
    "Let Lea sweep": async (turn) => {
      answer = await turn.uses("message_bot", { bot: lea.id, message: "Sweep the floor", act: true });
      return "I tried to reach Lea.";
    },
    "Lea has to sweep": async (turn) => {
      await turn.uses("message_bot", { bot: lea.id, message: "Sweep the floor", act: true });
      return "I wrote to Lea.";
    },
    "a tool call in this turn failed": async () => "I may not write to Lea.",
    "was not delivered": async () => "Lea never got it.",
  });

  await step("A bot that may not write to another gets nothing there", async () => {
    await person.asks("PATCH", `/api/bots/${sam.id}`, { peers: [] });
    await person.writes(sam, "Let Lea sweep");
    await person.sees(sam, "I may not write to Lea.");
    expect(answer).toContain("Nothing was sent");
    expect(await writtenBy(sam, lea)).toEqual([]);
    expect(await sentLinesOf(sam)).toEqual([]);
  });

  await step("A message still waiting when that right is taken away is not delivered, and the bot that wrote it hears so", async () => {
    await person.asks("PATCH", `/api/bots/${sam.id}`, { peers: null, acknowledgePeerScope: true, approvals: "read-only" });
    await person.writes(lea, "Build the shelf");
    await shelf.hasBegun();
    await person.writes(sam, "Lea has to sweep");
    await person.sees(sam, "I wrote to Lea.");
    await person.asks("PATCH", `/api/bots/${sam.id}`, { peers: [] });
    shelf.goesOn();
    await person.sees(sam, "Lea never got it.");
    expect(await writtenBy(sam, lea)).toEqual([]);
    expect(await sentLinesOf(sam)).toMatchObject([{ state: "not-delivered", why: "Sam may not write to Lea." }]);
    expect((await person.chatWith(sam)).filter(({ text, forModel }) => !forModel && text?.includes("was not delivered"))).toEqual([]);
  });
});

mappedTest("T-D8", ["D7.3"], async (step) => {
  const { person } = tako;
  const chest = new HeldWork("sanding the chest"), song = new HeldWork("writing the song"), nails = new HeldWork("buying nails");
  const ned = await person.makesBot("Ned", {
    "Buy nails": async () => {
      await nails.isHeldHere();
      return "I bought nails.";
    },
  });
  const pia = await person.makesBot("Pia", {
    "Sand the chest": async (turn) => {
      await turn.uses("message_bot", { bot: ned.id, message: "Buy nails", act: true });
      await chest.isHeldHere();
      return "The chest is smooth.";
    },
  });
  const joe = await person.makesBot("Joe", {
    "Write a song": async (turn) => {
      await song.isHeldHere();
      await turn.uses("list_bots", {});
      return "The song is written.";
    },
  });
  const kai = await person.makesBot("Kai", {
    "Get the room ready": async (turn) => {
      await turn.uses("message_bot", { bot: pia.id, message: "Sand the chest", act: true });
      await turn.uses("message_bot", { bot: joe.id, message: "Hum a tune", act: true });
      return "Pia and Joe help.";
    },
  });

  await step("Stopping the first bot also stops what it asked of others, and what those passed on, but not the person's own work there", async () => {
    await person.writes(joe, "Write a song");
    await song.hasBegun();
    await person.writes(kai, "Get the room ready");
    await nails.hasBegun();
    await chest.hasBegun();
    await person.seesTheEndOfTheTurn(kai, "Pia and Joe help.");
    await person.stops(kai);
    await person.seesHowAMessageStands(pia, "stopped");
    for (const held of [song, chest, nails]) held.goesOn();
    await person.seesTheEndOfTheTurn(joe, "The song is written.");
    expect((await sentLinesOf(kai)).map(({ state }) => state)).toEqual(["stopped", "stopped"]);
    expect([await person.hasHeard(pia, "The chest is smooth."), await person.hasHeard(ned, "I bought nails.")]).toEqual([[], []]);
  });
});

mappedTest("T-D8", ["D7.14", "D7.15"], async (step) => {
  const { person } = tako;
  const door = new HeldWork("painting the door"), fence = new HeldWork("painting the fence");
  const rob: WireBot = await person.makesBot("Rob", {
    "Paint the door": async (turn) => {
      await door.isHeldHere();
      await turn.uses("message_bot", { bot: eva.id, message: "The door is red", act: true });
      return "I told Eva.";
    },
    "Paint the fence": async () => {
      await fence.isHeldHere();
      return "The fence is white.";
    },
  });
  const asksRob = (message: string, answer: string) => async (turn: { uses(tool: string, input: Record<string, unknown>): Promise<string> }) => {
    await turn.uses("message_bot", { bot: rob.id, message, act: true });
    return answer;
  };
  const eva: WireBot = await person.makesBot("Eva", {
    "Have the door painted": asksRob("Paint the door", "Rob paints the door."),
    "The door is red": async () => "Your door is red now.",
    "Have the fence painted": asksRob("Paint the fence", "Rob paints the fence."),
    "What day is it": async () => "It is Monday.",
  });

  await step("The person is notified when the answer is back, not when the first bot has only asked", async () => {
    await person.writes(eva, "Have the door painted");
    await door.hasBegun();
    await person.seesTheEndOfTheTurn(eva, "Rob paints the door.");
    door.goesOn();
    await person.isNotified(eva, "Your door is red now.");
    const { notifications } = await person.asks<{ notifications: { botId: string; body: string }[] }>("GET", "/api/notifications");
    expect(notifications.filter(({ botId, body }) => botId === eva.id && body.includes("Rob paints the door."))).toEqual([]);
  });

  await step("Typing stop to a bot that only waits for another one stops that one, also after talking about something else", async () => {
    await person.writes(eva, "Have the fence painted");
    await fence.hasBegun();
    await person.seesTheEndOfTheTurn(eva, "Rob paints the fence.");
    await person.writes(eva, "What day is it");
    await person.seesTheEndOfTheTurn(eva, "It is Monday.");
    await person.writes(eva, "stop");
    await person.seesHowAMessageStands(eva, "stopped");
    fence.goesOn();
    expect(await person.hasHeard(rob, "The fence is white.")).toEqual([]);
  });
});

mappedTest("T-D8", ["D7.10"], async (step) => {
  const { person } = tako;
  const thrown = new Set<number>();
  const throwsTo = (other: () => WireBot) => async (turn: { uses(tool: string, input: Record<string, unknown>): Promise<string> }) => {
    await person.waitsUntilFree(other());
    const ball = thrown.size + 1;
    thrown.add(ball);
    await turn.uses("message_bot", { bot: other().id, message: `Your ball, number ${ball}`, act: true });
    return `I threw ball ${ball}.`;
  };
  const tim: WireBot = await person.makesBot("Tim", { "Play with Liv": throwsTo(() => liv), "Your ball": throwsTo(() => liv), "Is it over": async () => "It is over." });
  const liv: WireBot = await person.makesBot("Liv", { "Your ball": throwsTo(() => tim), "Is it over": async () => "It is over." });

  await step("Two bots may write to each other as often as the work needs, and Stop at the first one ends it at once", async () => {
    for (const bot of [tim, liv]) await person.asks("PATCH", `/api/bots/${bot.id}`, { approvals: "read-only" });
    await person.writes(tim, "Play with Liv");
    await person.sees(liv, "I threw ball 30.");
    await person.stops(tim);
    const thrownAtStop = thrown.size;
    for (const bot of [tim, liv]) await person.writes(bot, "Is it over");
    for (const bot of [tim, liv]) await person.sees(bot, "It is over.");
    expect(thrown.size - thrownAtStop).toBeLessThanOrEqual(1);
  });
});

mappedTest("T-D9", ["D7.11"], async (step) => {
  const { person } = tako;
  const stairs = new HeldWork("washing the stairs");
  const post = new PretendService("post", { send_mail: "changes" });
  await person.adds(post);
  const sendsIt = async (turn: { uses(tool: string, input: Record<string, unknown>): Promise<string> }) => {
    const said = await turn.uses("send_mail", { to: "ann@example.com", text: "Come on Friday" });
    return `I can't send it: ${said}`;
  };
  const flo = await person.makesBot("Flo", {
    "Wash the stairs": async (turn) => {
      await stairs.isHeldHere();
      await turn.uses("list_bots", {});
      return "The stairs are clean.";
    },
    "The hall too": async () => "The hall is clean too.",
    "Get a helper": async (turn) => {
      await turn.uses("start_thread", { title: "Mail helper", message: "Stand by" });
      return "I have a helper.";
    },
    "Stand by": async () => "I stand by.",
    "Mail helper finished": async () => "The helper is there.",
    "Mail helper failed": async () => "The helper is there.",
    "Have your helper write to Ann": async (turn) => {
      const helper = (await person.chatWith(flo)).flatMap(({ opened }) => opened ?? [])[0]!;
      await turn.uses("message_thread", { thread_id: helper.threadId, message: "Send the letter" });
      return "The helper does it.";
    },
    "Send the letter": sendsIt,
    "Write to Ann yourself": sendsIt,
  });
  const amy = await person.makesBot("Amy", {
    "Let Flo's helper write": async (turn) => {
      await turn.uses("message_bot", { bot: flo.id, message: "Have your helper write to Ann", act: true });
      return "Flo passes it on.";
    },
    "Let Flo write": async (turn) => {
      await turn.uses("message_bot", { bot: flo.id, message: "Write to Ann yourself", act: true });
      return "Flo gets it later.";
    },
  });
  await person.asks("PATCH", `/api/bots/${amy.id}`, { approvals: "read-only" });

  await step("What a bot that may only read asks for gets no further through the other bot's helper", async () => {
    await person.writes(flo, "Get a helper");
    await person.sees(flo, "The helper is there.");
    await person.writes(amy, "Let Flo's helper write");
    await person.seesHowAMessageStands(amy, "ended");
    expect(post.got).toEqual([]);
  });

  await step("It does not slip into the person's own work either, when the person adds words to that", async () => {
    await person.writes(flo, "Wash the stairs");
    await stairs.hasBegun();
    await person.writes(amy, "Let Flo write");
    await person.seesTheEndOfTheTurn(amy, "Flo gets it later.");
    await person.addsToTheWork(flo, "The hall too");
    expect((await sentLinesOf(amy)).map(({ state }) => state)).toEqual(["ended", "waiting"]);
    stairs.goesOn();
    await person.seesHowAMessageStands(amy, "ended");
    expect(post.got).toEqual([]);
  });
});
