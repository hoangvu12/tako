import { describe, expect, it } from "vite-plus/test";
import { messengerSpeaker } from "./messenger-speaker";

describe("who wrote a line that came in from a chat app", () => {
  it("names the sender of a chat app's line", () => {
    expect(messengerSpeaker({ role: "user", via: "telegram", sender: { name: "Robin" } })).toBe("Robin");
  });
  it("names nobody for a line written here, a bot's line or an unsigned one", () => {
    expect(messengerSpeaker({ role: "user", sender: { name: "Robin" } })).toBeNull();
    expect(messengerSpeaker({ role: "bot", via: "telegram", sender: { name: "Robin" } })).toBeNull();
    expect(messengerSpeaker({ role: "user", via: "telegram" })).toBeNull();
  });
});
