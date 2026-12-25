import { describe, expect, it } from "vite-plus/test";
import { cleanBotVoice, VOICE_RULES } from "./bot-voice.ts";
import { buildSystemPrompt } from "./system-prompt.ts";
import { TALKING_STYLES } from "../../packages/shared/talking-style.ts";

const EM = String.fromCharCode(0x2014);
const clean = (text: string, name = "Basil") => cleanBotVoice(text, name);

describe("the voice rules", () => {
  it("rides with the talking style in every turn's prompt, for every style", () => {
    for (const style of TALKING_STYLES) {
      const built = buildSystemPrompt("You are Kiwi.", "", [], undefined, { talkingStyle: style });
      const section = built.sections.find((part) => part.id === "talking-style")!;
      expect(section.text).toContain(VOICE_RULES);
      expect(built.stable).toContain(VOICE_RULES);
    }
    expect(VOICE_RULES).toContain("Never use em dashes");
    expect(VOICE_RULES).toContain("Never start with your own name");
    expect(VOICE_RULES).toContain('Never "@you"');
    expect(VOICE_RULES).toContain("never quote it back or sound impatient");
    expect(VOICE_RULES).toContain("A choice that sends, spends, deletes or books something goes ahead only on a reply that clearly picks it; otherwise ask once");
    expect(VOICE_RULES).not.toContain(EM);
  });
});

describe("the voice safety net on what a bot wrote", () => {
  it("rewrites the screenshot's lines", () => {
    expect(clean(`Basil: No new meal-planning work completed. Next up is dinners, waiting on @you’s preferences.`))
      .toBe("No new meal-planning work completed. Next up is dinners, waiting on your preferences.");
    expect(clean(`My vote's still #1, "Frost, Ember, Pine: the gift glazes are here" @you.`, "Quill"))
      .toBe(`My vote's still #1, "Frost, Ember, Pine: the gift glazes are here".`);
    expect(clean(`the free-shipping test plan is next on my list ${EM} not started yet.\n\nStill the same three things waiting on @you to unblock the team.`, "Nova"))
      .toBe("the free-shipping test plan is next on my list, not started yet.\n\nStill the same three things waiting on you to unblock the team.");
    expect(clean("@you same ask as before: try checkout on your phone.", "Rivet")).toBe("Same ask as before: try checkout on your phone.");
    expect(clean("@you, can you pick one?", "Rivet")).toBe("Can you pick one?");
    expect(clean("Same three things open for @you: the phone test.", "Nova")).toBe("Same three things open for you: the phone test.");
    expect(clean("Want it @you?")).toBe("Want it?");
    expect(clean("Still waiting on @you.")).toBe("Still waiting on you.");
    expect(clean("Thanks @you!")).toBe("Thanks!");
    expect(clean("Thank @you!")).toBe("Thank you!");
  });

  it("strips only the bot's own name prefix and sign-off", () => {
    expect(clean("**Basil:** dinner plan is ready.")).toBe("Dinner plan is ready.");
    expect(clean("Quill: that's Quill's line, not mine.")).toBe("Quill: that's Quill's line, not mine.");
    expect(clean("Done, the plan is in.\n- Basil")).toBe("Done, the plan is in.");
    expect(clean("Basil:")).toBe("Basil:");
  });

  it("turns em dashes into commas, and a dash bullet into a list marker", () => {
    expect(clean(`fix${EM}not started`)).toBe("fix, not started");
    expect(clean(`Hey ${EM}\nnext line`)).toBe("Hey\nnext line");
    expect(clean(`${EM} first\n${EM} second`)).toBe("- first\n- second");
    expect(clean("pages 1–3 and a – b")).toBe("pages 1–3 and a, b");
    expect(clean(`Done. ${EM} next`)).toBe("Done. next");
  });

  it("keeps a range written with a spaced en dash, and a dash that is a table cell", () => {
    for (const kept of ["Open 9 am – 5 pm.", "10 – 20 people", "It costs $5 – $10.", `| Plan | Price |\n| --- | --- |\n| Free | ${EM} |`]) expect(clean(kept)).toBe(kept);
  });

  it("never touches code, links, emails or teammates' tags", () => {
    const code = "Run this:\n```\necho a — b @you\n```\nand `x — y`.";
    expect(clean(code)).toBe(code);
    expect(clean("See https://example.com/a—b for it.")).toBe("See https://example.com/a—b for it.");
    expect(clean("mail sam@you.com, then ask @Quill and @your-bot.")).toBe("mail sam@you.com, then ask @Quill and @your-bot.");
    expect(clean("Plain words only.")).toBe("Plain words only.");
  });
});
