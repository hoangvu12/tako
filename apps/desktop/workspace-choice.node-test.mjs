import assert from "node:assert/strict";
import test from "node:test";

import environments from "./environments.cjs";
import { CHOSEN, JOINED, settledActive } from "./workspace-choice.mjs";

const VPS = { id: "vps", kind: "remote", name: "Garage server", origin: "https://garage.example.test" };
const OTHER = { id: "other", kind: "remote", name: "Office", origin: "https://office.example.test" };
const saved = (activeId) => ({ environments: [VPS, OTHER], activeId });

test("only the person's choice, a confirmed join, or the chosen entry leaving moves the chosen workspace", () => {
  const onVps = saved("vps");
  for (const why of [null, undefined, "failure", "restart"]) {
    assert.equal(settledActive(onVps, environments.withActive(onVps, environments.LOCAL_ID), why).activeId, "vps", `${why}: a failure never moves it to This computer`);
    assert.equal(settledActive(onVps, environments.withActive(onVps, "other"), why).activeId, "vps", `${why}: nor to another server`);
  }
  const onLocal = saved(environments.LOCAL_ID);
  assert.equal(settledActive(onLocal, environments.withActive(onLocal, "vps")).activeId, environments.LOCAL_ID, "This computer stays too");
  for (const why of [CHOSEN, JOINED]) assert.equal(settledActive(onVps, environments.withActive(onVps, environments.LOCAL_ID), why).activeId, environments.LOCAL_ID, why);
  const forgotten = environments.withoutEnvironment(onVps, "vps");
  assert.equal(settledActive(onVps, forgotten), forgotten, "the chosen entry gone: This computer, with no reason needed");
  const same = { ...onVps, environments: [{ ...VPS, color: "blue" }, OTHER] };
  assert.equal(settledActive(onVps, same), same, "a write that keeps the choice is untouched");
});

test("the sender guard: this app's own screens count while a server is chosen, nothing else of this computer's page", () => {
  const contents = { mainFrame: { url: "" } };
  const at = (url) => { contents.mainFrame.url = url; return { sender: contents, senderFrame: contents.mainFrame }; };
  const onVps = saved("vps"), local = "http://127.0.0.1:8799", screens = ["/reconnect"];
  assert.equal(environments.workspaceSenderAllowed(at(`${VPS.origin}/`), contents, onVps, local, screens), true);
  assert.equal(environments.workspaceSenderAllowed(at(`${local}/reconnect`), contents, onVps, local, screens), true);
  assert.equal(environments.workspaceSenderAllowed(at(`${local}/home`), contents, onVps, local, screens), false);
  assert.equal(environments.workspaceSenderAllowed(at(`${local}/`), contents, onVps, local, screens), false, "this computer's app page isn't the chosen workspace");
  assert.equal(environments.workspaceSenderAllowed(at(`${local}/reconnect`), contents, onVps, local), false, "only where main says so");
  assert.equal(environments.workspaceSenderAllowed(at(`${VPS.origin}/reconnect`), contents, saved("other"), local, screens), false, "never another origin's page by its path");
  assert.equal(environments.workspaceSenderAllowed({ sender: contents, senderFrame: { url: `${local}/reconnect` } }, contents, onVps, local, screens), false, "a subframe never");
});
