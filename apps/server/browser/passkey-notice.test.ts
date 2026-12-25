import { describe, expect, it, vi } from "vite-plus/test";
import { gatedAgentRpc } from "./gated-calls.ts";
import { passkeyAnnotation, passkeyNotice, withPasskeyNotice } from "./passkey-notice.ts";

const page = (text: string) => ({ content: [{ type: "text", text }] });
const PASSKEY_PAGE = 'heading "Google"\nheading "Verifying it’s you"\ntext "Complete sign-in using your passkey"\nbutton "Try another way"';
const texts = (result: unknown) => (result as { content: Array<{ text: string }> }).content.map((part) => part.text);

describe("the passkey notice a bot gets", () => {
  it("orders what works: connected apps, another way with a code, then the lent PC on My Cloud only", () => {
    const cloud = passkeyNotice("google", "cloud");
    const works = cloud.slice(cloud.indexOf("What works, best first"));
    expect(works.indexOf("connected apps")).toBeLessThan(works.indexOf("Try another way"));
    expect(cloud).toContain("connect_apps");
    expect(cloud).toContain("request_sign_in");
    expect(cloud).toContain("do not retry, wait, or press Continue or Try again");
    expect(cloud).toContain("this Google account wants a passkey");
    expect(cloud.indexOf("Choose \"Try another way\" on this page")).toBeLessThan(cloud.indexOf("connected apps"));
    expect(cloud).toContain("take a snapshot to see them), or use the person's own computer's browser");
    expect(cloud).not.toContain("list_shared_computers");
    expect(passkeyNotice("google", "server")).not.toContain("My Cloud");
    expect(passkeyNotice("microsoft", "cloud")).toContain("\"Other ways to sign in\"");
  });

  it("asks for the person in their own browser, where their passkeys work", () => {
    const own = passkeyNotice("google", "device");
    expect(own).toContain("only they can confirm one");
    expect(own).not.toContain("This browser has none");
  });

  it("is added to an answer that shows a passkey step, and nowhere else", () => {
    expect(texts(withPasskeyNotice(page(PASSKEY_PAGE), "cloud"))).toEqual([PASSKEY_PAGE, passkeyNotice("google", "cloud")]);
    const password = page('heading "Google"\nheading "Welcome"\ntextbox "Enter your password"');
    expect(withPasskeyNotice(password, "cloud")).toBe(password);
    expect(withPasskeyNotice({ isError: true }, "cloud")).toEqual({ isError: true });
  });
});

describe("a browser call's answer gains the notice", () => {
  const agentRpc = gatedAgentRpc({ agentRpc: vi.fn(async () => page(PASSKEY_PAGE)) }, { annotate: passkeyAnnotation("cloud") });
  const spec = { command: "agent-browser", args: [], env: {} };
  const call = { name: "agent_browser_snapshot", arguments: {} };

  it("for calls but not the tool list", async () => {
    expect(texts(await agentRpc("s1", spec, "tools/call", call)).at(-1)).toBe(passkeyNotice("google", "cloud"));
    expect(texts(await agentRpc("s1", spec, "tools/list", {}))).toEqual([PASSKEY_PAGE]);
  });

  it("not in a browser it is only attached to, where the person's passkey works", async () => {
    expect(texts(await agentRpc("s3", { ...spec, env: { AGENT_BROWSER_CDP: "http://127.0.0.1:9333" } }, "tools/call", call))).toEqual([PASSKEY_PAGE]);
  });
});
