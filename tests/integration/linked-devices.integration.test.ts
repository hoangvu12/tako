import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });

mappedTest("T-N2", ["N1.4"], async (step) => {
  const { person } = tako;
  const mia = await person.makesBot("Mia", { "Good morning": async () => "Good morning, Ada.", "What is new": async () => "The tram is late." });
  const inTheBrowser = await tako.personOnAnotherDevice("in the app's window");
  const liveInTheBrowser = await inTheBrowser.watchesLive();
  const { current } = await inTheBrowser.asks<{ current: string }>("GET", "/api/auth/sessions");

  await step("A browser linked with a code chats and sees the answer live", async () => {
    await inTheBrowser.writes(mia, "Good morning");
    await liveInTheBrowser.shows("Good morning, Ada.");
  });

  await step("Signed out from another device, its live view ends at once and everything it asks for is refused", async () => {
    await person.asks("DELETE", `/api/auth/sessions/${current}`);
    await person.writes(mia, "What is new");
    await person.sees(mia, "The tram is late.");
    expect(liveInTheBrowser.isOpen).toBe(false);
    expect(liveInTheBrowser.everythingSeen).not.toContain("The tram is late.");
    await expect(inTheBrowser.watchesLive()).rejects.toThrow("refused: 401");
    const refusals = await Promise.all([
      inTheBrowser.isRefused("GET", "/api/bots"),
      inTheBrowser.isRefused("GET", `/api/threads/${mia.threadId}/messages?limit=100`),
      inTheBrowser.isRefused("POST", `/api/bots/${mia.id}/messages`, { threadId: mia.threadId, text: "Good morning" }),
    ]);
    for (const refusal of refusals) expect(refusal).toContain("was answered with 401");
    expect(await person.hasHeard(mia, "Good morning, Ada.")).toHaveLength(1);
  });
});
