import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { PersonsBrowser } from "../base/persons-browser.ts";
import { PretendWebsite } from "../base/pretend-website.ts";
import { takoForThisFile } from "../base/tako.ts";
import { comesTrue } from "../base/time-left.ts";

const browser = new PersonsBrowser();
const tako = takoForThisFile({ permissionMode: "full", botsHaveABrowser: true, personsBrowser: browser });

const triesTheRoadAt = (port: number) => `<title>Trying</title><script>
  const road = new WebSocket("ws://127.0.0.1:${port}/shop/key/Shop");
  road.onopen = () => { document.title = "Got in"; };
  road.onerror = () => { document.title = "Kept out"; };
</script>`;

mappedTest("T-M3", ["M4.1"], async (step) => {
  const { person } = tako;
  let port = 0;
  const shop = new PretendWebsite("shop", {
    "/diary": () => "<title>My diary</title><h1>Mine</h1>",
    "/kettle": () => "<title>Kettle</title><h1>A kettle</h1><button>Look closer</button>",
    "/prize": () => triesTheRoadAt(port),
  });
  await shop.opens();
  await browser.shows(shop.address("/diary"));
  ({ port } = await browser.getsTheExtension());
  let listed = "";
  const mia = await person.makesBot("Mia", {
    "Look at the kettle and wait for the offer": async (turn) => {
      const [, computer] = /"computers":\[\{"name":"([^"]+)"/.exec(await turn.uses("select_computer", {}))!;
      await turn.uses("select_computer", { computer });
      await turn.uses("agent_browser_tab_new", { url: shop.address("/kettle") });
      listed = await turn.uses("agent_browser_tab_list", {});
      await turn.uses("agent_browser_wait_for_selector", { selector: "#offer" });
      return "The offer came.";
    },
  });

  await step("In the browser the person has open, a bot works only in the tabs it opened", async () => {
    await person.writes(mia, "Look at the kettle and wait for the offer");
    expect(await comesTrue("the bot was told its tabs", () => listed)).toContain("/kettle");
    expect(listed).not.toContain("/diary");
    expect(await browser.tabsHeldByBots()).toEqual([shop.address("/kettle")]);
  });

  await step("It lets go of them when the person presses Stop", async () => {
    await person.stops(mia);
    await comesTrue("the bot lets go", async () => (await browser.tabsHeldByBots()).length === 0);
  });

  await step("No web page can use the same road", async () => {
    await browser.shows(shop.address("/prize"));
    expect(await comesTrue("the page has tried", async () => (await browser.titles()).find((title) => title === "Got in" || title === "Kept out"))).toBe("Kept out");
  });
});
