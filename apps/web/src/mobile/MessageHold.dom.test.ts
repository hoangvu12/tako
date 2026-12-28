// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vite-plus/test";
import { t } from "@/lib/i18n";
import { heldBubble } from "./MessageHold";

afterEach(() => { document.body.innerHTML = ""; });

describe("a held message", () => {
  function message() {
    document.body.innerHTML = `
      <div data-mobile-chat>
        <div data-message-row>
          <div data-chat-bubble="simple"><span id="text">hello</span><button id="link">open</button></div>
          <div data-testid="message-actions">
            <button aria-label="${t("chat.replyToMessage")}"><svg></svg></button>
          </div>
        </div>
      </div>`;
    return { text: document.getElementById("text")!, link: document.getElementById("link")!, row: document.querySelector<HTMLElement>("[data-message-row]")! };
  }

  it("is held from the bubble's text, not from a control inside it", () => {
    const { text, link, row } = message();
    expect(heldBubble(text)?.row).toBe(row);
    expect(heldBubble(link)).toBeNull();
  });

});
