import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answers } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });
const text = (day: string) => ({ id: "day", component: "Text", text: `A table on ${day}` });
const FORM = [
  text("Friday"),
  { id: "note", component: "TextField", label: "Note" },
  { id: "guests", component: "NumberStepper", label: "Guests", min: 1, max: 9 },
  { id: "book", component: "Button", text: "Book it", variant: "primary", action: { event: { name: "book" } } },
];
const showsTheForm: Answers = {
  "Find me a table": async (turn) => {
    await turn.uses("show_ui", { components: FORM });
    return "The form is there.";
  },
  "Thank you": async () => "You're welcome.",
};

mappedTest("T-G10", ["G8.2"], async (step) => {
  const { person } = tako;
  let formId = "";
  const noa = await person.makesBot("Noa", {
    ...showsTheForm,
    "Make it Saturday": async (turn) => {
      await turn.uses("show_ui", { card_id: formId, components: [text("Saturday")] });
      return "It is Saturday now.";
    },
    "Book it": async () => "The table is booked.",
  });
  await person.writes(noa, "Find me a table");
  const onFriday = await person.isShownAForm(noa);
  formId = onFriday.messageId;

  await step("The form's content changed meanwhile: the press on the old one is refused, and the bot hears nothing of it", async () => {
    await person.writes(noa, "Make it Saturday");
    await person.sees(noa, "It is Saturday now.");
    await expect(person.presses(noa, onFriday, "book")).rejects.toThrow("This card changed");
    await person.writes(noa, "Thank you");
    await person.sees(noa, "You're welcome.");
    expect(await person.hasHeard(noa, "The table is booked.")).toEqual([]);
  });

  await step("Once answered, it takes no second answer", async () => {
    const onSaturday = await person.isShownAForm(noa, 2);
    await person.presses(noa, onSaturday, "book");
    await person.sees(noa, "The table is booked.");
    await expect(person.presses(noa, onSaturday, "book")).rejects.toThrow("already answered");
    await expect(person.fillsIn(noa, onSaturday, "note", "Late")).rejects.toThrow("already answered");
    await person.writes(noa, "Thank you");
    await person.sees(noa, "You're welcome.", 2);
    expect(await person.hasHeard(noa, "The table is booked.")).toHaveLength(1);
  });
});

mappedTest("T-G10", ["L3.1"], async (step) => {
  const { person } = tako;
  const ivo = await person.makesBot("Ivo", {
    ...showsTheForm,
    "Book it\nNote: By the window\nGuests: 3": async () => "Booked for three by the window.",
  });
  await person.writes(ivo, "Find me a table");
  const form = await person.isShownAForm(ivo);
  await person.fillsIn(ivo, form, "note", "By the window");
  await person.fillsIn(ivo, form, "guests", 3);

  await step("What was filled in is still in the form when the app is opened again, also after Tako was off", async () => {
    await tako.isSwitchedOffAndOn();
    expect(JSON.stringify((await person.isShownAForm(ivo)).holds)).toMatch(/By the window.*3|3.*By the window/);
  });

  await step("Sent once more because the answer to the first press got lost, the bot gets every field, once", async () => {
    await person.presses(ivo, form, "book", "the-one-press-of-the-person");
    await person.presses(ivo, form, "book", "the-one-press-of-the-person");
    await person.sees(ivo, "Booked for three by the window.");
    await person.writes(ivo, "Thank you");
    await person.sees(ivo, "You're welcome.");
    expect(await person.hasHeard(ivo, "Booked for three by the window.")).toHaveLength(1);
  });
});
