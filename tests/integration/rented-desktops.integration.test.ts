import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendRentedDesktops } from "../base/pretend-rented-desktops.ts";
import { takoForThisFile } from "../base/tako.ts";

const MINUTE = 60_000, UNUSED_FOR_MS = 17 * MINUTE;
const service = new PretendRentedDesktops();
const tako = takoForThisFile({ permissionMode: "full", hasSsh: true, reaches: [service] });

mappedTest("T-M5", ["M6.1", "M6.2"], async (step) => {
  const { person, clock } = tako;
  const answers = { "Good morning": async () => "Good morning, Ada." };
  const ann = await person.makesBot("Ann", answers), ben = await person.makesBot("Ben", answers);
  const rented = await person.rentsDesktops(service.key, [ann, ben]);

  await step("Each bot gets a desktop of its own, and only once it uses it", async () => {
    await person.writes(ann, "Good morning");
    await person.sees(ann, "Good morning, Ada.");
    expect(service.all).toEqual([]);
    await person.usesTheDesktopOf(ann);
    service.all[0]!.files.set("letter.txt", "Ann's letter");
    await person.usesTheDesktopOf(ben);
    expect(service.all.map(({ files }) => files.get("letter.txt"))).toEqual(["Ann's letter", undefined]);
  });
  await step("A desktop that nobody uses goes to sleep, and a plain message does not wake it", async () => {
    await clock.goesOnTo(clock.now() + UNUSED_FOR_MS);
    await person.findsOut("both desktops sleep", async () => expect(service.all.map(({ state }) => state)).toEqual(["paused", "paused"]));
    await person.writes(ann, "Good morning");
    await person.sees(ann, "Good morning, Ada.", 2);
    expect(service.all.map(({ state }) => state)).toEqual(["paused", "paused"]);
    expect(service.all.map(({ sleepsByItself }) => sleepsByItself), "they sleep when Tako is off too").toEqual([true, true]);
  });
  await step("Used again, a bot wakes its own desktop with its files, and no other bot's", async () => {
    await person.usesTheDesktopOf(ann);
    expect(service.all.map(({ state, files }) => [state, files.get("letter.txt")])).toEqual([["running", "Ann's letter"], ["paused", undefined]]);
  });
  await step("After Remove every desktop is really gone at the service", async () => {
    await person.givesUpTheDesktops(rented);
    expect(service.all).toEqual([]);
  });
});
