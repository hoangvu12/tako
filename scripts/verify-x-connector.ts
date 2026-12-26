import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launchVerificationServer, type VerificationServer } from "./control-tako.ts";
import { launchPlaywright, openPairedPage } from "./testing/paired-page.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./testing/preview-fixture.ts";

const OWN_KEY = "treg_verify_fixture_key";

async function serveStub(): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    req.resume();
    const send = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.headers["x-treg-token"] === OWN_KEY && req.url === "/auth/me") return send(200, { org_id: "org-verify" });
    if (req.headers["x-treg-token"] === OWN_KEY && req.url === "/orgs/org-verify/balance?limit=1") return send(200, { balance_micro: 4_250_000 });
    send(404, { error: "not_found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no stub port");
  return { server, url: `http://127.0.0.1:${address.port}` };
}

const stub = await serveStub();
const output = process.env.TAKO_UI_EVIDENCE_DIR || "/tmp/tako-x-connector-evidence";
mkdirSync(output, { recursive: true });
const browser = await launchPlaywright();
let fixture: VerificationServer | undefined;
let ui: MountedPreview | undefined;

async function showX(page: any, card: any) {
  await page.getByRole("combobox", { name: "Search across apps and skills", exact: true }).fill("twitter");
  await page.getByRole("option", { name: "X (Twitter)", exact: true }).waitFor();
  assert.equal(await page.getByRole("option", { name: "Twitter", exact: true }).count(), 0, "X is listed once");
  await page.getByRole("option", { name: "X (Twitter)", exact: true }).click();
  await card.waitFor();
}

const shot = async (page: any, card: any, name: string) => {
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(output, `${name}.png`) });
  await card.screenshot({ path: join(output, `${name}-card.png`) });
};
const state = (card: any, value: string) => card.locator(`xpath=self::*[@data-x-state="${value}"]`).waitFor();

try {
  fixture = await launchVerificationServer({ ...process.env, TAKO_TREG_URL: stub.url });
  ui = await mountPreview(fixture, { entry: "/scripts/testing/whop-preview.tsx", route: "/__x.html", title: "Isolated X card" });
  const { page, errors } = await openPairedPage(browser, fixtureApi(fixture.info.url), ui.previewUrl, { height: 900, label: "X card fixture" });
  const card = page.locator('[data-app-tile="x"]');
  await showX(page, card);
  await state(card, "none");
  await card.getByText("Add your treg key", { exact: true }).waitFor();
  assert.equal(await card.locator('a[href="https://treg.to"]').count(), 1);
  await shot(page, card, "1-no-key");
  await card.getByRole("textbox", { name: "treg key" }).fill(OWN_KEY);
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await card.getByText("Treg is working ✓ Balance: $4.25.", { exact: true }).waitFor();
  await state(card, "own");
  await card.getByText("Using your treg key", { exact: true }).waitFor();
  await shot(page, card, "2-own-key");
  await card.getByRole("button", { name: "Remove key", exact: true }).click();
  await state(card, "none");
  await page.setViewportSize({ width: 390, height: 844 });
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(output, "3-narrow.png") });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, evidence: output, liveTregTested: false }));
} finally {
  await browser.close();
  await ui?.close();
  await fixture?.close();
  stub.server.close();
}
