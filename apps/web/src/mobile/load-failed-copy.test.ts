import { expect, it } from "vite-plus/test";
import { t } from "@/lib/i18n";
import { loadFailedCard } from "./load-failed-copy";

it("asks for a phone update instead of 'Your chats didn't load' when the place needs a newer app", () => {
  const card = loadFailedCard("phone_old", false);
  expect([t(card.title), card.action]).toEqual(["Update Takodachi to keep chatting", "update"]);
});

it("says the place needs an update, and keeps trying, when it is the older one", () => {
  const card = loadFailedCard("place_old", false);
  expect(t(card.body)).toMatch(/Update Takodachi on your computer/);
  expect(card.action).toBe("retry");
});

it("is the plain load failure when the versions fit, and says when it is the phone that is offline", () => {
  const card = loadFailedCard("ok", false);
  expect([t(card.title), card.action]).toEqual(["Your chats didn't load", "retry"]);
  expect(t(card.body)).toMatch(/^Your computer didn't answer/);
  expect(t(loadFailedCard("ok", true).body)).toMatch(/offline/);
});
