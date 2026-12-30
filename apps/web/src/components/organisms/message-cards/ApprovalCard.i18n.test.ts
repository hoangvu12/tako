import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { StoreProvider, type Bot, type Message } from "@/state/store";
import type { OptionCardData } from "../../../../../../packages/shared/wire";
import { ApprovalCard, approvalCardOutcome } from "./ApprovalCard";
import {
  PendingApprovalActions,
  PendingApprovalPanel,
  type Pending,
} from "./PendingApproval";

function commandApproval(answered?: "allow" | "deny"): { message: Message; pending: Pending } {
  const message: Message = {
    id: "approval-card",
    role: "bot",
    kind: "options",
    at: 1,
    card: {
      title: "Approval needed",
      subtitle: "pnpm test",
      options: ["Allow", "Deny"],
      answered,
      requestId: "approval-request",
      tool: "Bash",
    },
  };
  return {
    message,
    pending: {
      message,
      requestId: "approval-request",
      tool: "Bash",
      detail: "pnpm test",
    },
  };
}

afterEach(() => {
  setLocale("en");
});

describe("German approval cards", () => {
  it("renders a pending command approval in German", () => {
    setLocale("de");
    const { message } = commandApproval();

    const markup = renderToStaticMarkup(createElement(ApprovalCard, {
      bot: { name: "Mochi" } as Bot,
      message,
    }));

    expect(markup).toContain("Mochi möchte einen Befehl ausführen");
    expect(markup).toContain('class="sr-only"');
    expect(markup).toContain("Wartet unten auf deine Antwort");
  });

  it("renders a denied command approval in German", () => {
    setLocale("de");
    const { message } = commandApproval("deny");

    const markup = renderToStaticMarkup(createElement(ApprovalCard, { message }));

    expect(markup).toContain("Abgelehnt");
  });

  it("renders the pending approval strip in German", () => {
    setLocale("de");
    const { pending } = commandApproval();

    const markup = renderToStaticMarkup(createElement(PendingApprovalPanel, { pending }));

    expect(markup).toContain('aria-label="Ausstehende Freigabe"');
    expect(markup).toContain("Ausstehende Freigabe");
    expect(markup).toContain("Befehlsfreigabe angefordert");
    expect(markup).toContain('aria-label="Details zur Freigabe prüfen"');
  });

  it("renders command approval actions in German", () => {
    setLocale("de");
    const { pending } = commandApproval();

    const markup = renderToStaticMarkup(createElement(
      StoreProvider,
      null,
      createElement(PendingApprovalActions, {
        pending,
        threadId: "thread-1",
        bot: { id: "bot-1", name: "Mochi" } as Bot,
              }),
    ));

    expect(markup).toContain("Ablehnen");
    expect(markup).toContain("Einmal erlauben");
  });
});

it("says in the person's language what an allowed team setup came to", () => {
  setLocale("de");
  const { message } = commandApproval("allow");
  const outcome = (teamSetupRequest: object) => approvalCardOutcome({ ...message.card!, teamSetupRequest } as OptionCardData);
  expect([outcome({}), outcome({ deletion: {} })]).toEqual(["Team eingerichtet", "Bot gelöscht"]);
});
