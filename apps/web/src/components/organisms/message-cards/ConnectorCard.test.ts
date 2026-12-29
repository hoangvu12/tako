import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import type { Message } from "@/state/store";
import { t } from "@/lib/i18n";
import { ConnectorCard } from "./ConnectorCard";

const view = (connector: Partial<NonNullable<Message["connector"]>>) => renderToStaticMarkup(createElement(ConnectorCard, {
  botId: "atlas",
  threadId: "thread",
  message: {
    id: "m1",
    role: "bot",
    kind: "connector",
    at: 1,
    connector: { slug: "github", label: "GitHub", description: "read pull requests", status: "required", resumeKey: "resume1", ...connector },
  },
}));

const buttonWords = (html: string) => [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map(([, inside]) => inside!.replace(/<[^>]+>/g, ""));

describe("ConnectorCard ask card", () => {
  it("asks with Connect alone, and says under the card that it can be disconnected", () => {
    const html = view({});
    expect(html).toContain('data-ask-card="pending"');
    expect(html).toContain('data-tour="connector"');
    expect(buttonWords(html)).toEqual([t("connectors.card.connect")]);
    expect(html).not.toContain(t("connectors.card.notNow"));
    expect(html).toContain(t("connectors.card.disconnectAnytime"));
  });

  it("gives the bot's own reason in place of the stock line", () => {
    const html = view({ reason: "So I can watch for the invoice." });
    expect(html).toContain("So I can watch for the invoice.");
    expect(html).not.toContain("read pull requests");
  });

  it("names what did not finish when a failed sign-in gave no reason, and offers to try again", () => {
    const html = view({ status: "failed" });
    expect(html).toContain(t("connectors.card.didNotFinish", { name: "GitHub" }).replace("'", "&#x27;"));
    expect(buttonWords(html)).toEqual([t("connectors.card.tryAgain")]);
  });

  it("folds into one grey line that names the app once connected and the bot is continuing", () => {
    const html = view({ status: "connected", resumed: true });
    expect(html).toContain("Connected GitHub");
    expect(html).not.toContain(t("connectApps.manageApp"));
    expect(html).not.toContain(t("connectors.card.continueTask"));
  });

  it("keeps Continue task on the line while the task is still paused", () => {
    const html = view({ status: "connected" });
    expect(html).toContain('data-ask-card="settled"');
    expect(html).toContain(t("connectors.card.continueTask"));
  });

  it("reads as a sign-in for an MCP server and as a connect for an app", () => {
    const mcp = view({ source: "mcp", slug: "linear", label: "Linear" });
    expect(mcp).toContain("Sign in to Linear");
    expect(buttonWords(mcp)).toEqual([t("connectors.card.signIn"), ""]);
    expect(mcp).toContain(t("connectors.card.mcpSignInHint"));
    expect(mcp).toContain(`aria-label="${t("connectors.card.notNow")}"`);
    const app = view({});
    expect(buttonWords(app)).toEqual([t("connectors.card.connect")]);
    expect(app).not.toContain("Sign in to");
    expect(app).not.toContain(t("connectors.card.mcpSignInHint"));
  });

  it("draws nothing once superseded", () => {
    expect(view({ source: "mcp", superseded: true })).toBe("");
  });

  it("draws nothing once dismissed", () => {
    expect(view({ dismissed: true })).toBe("");
  });
});
